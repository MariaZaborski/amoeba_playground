{-# LANGUAGE OverloadedStrings #-}

-- | An animated GIF or APNG, written one frame at a time so the page never holds every frame at once.
-- The page samples a few frames first (for the palette), then sends each frame's RGBA pixels and how long it
-- lasts, and gets back the bytes to append; `finish` gives the last bytes. Frames after the first only carry the
-- region that changed since the frame before.
module Amoeba.Export.Encoder
  ( Format (..)
  , Options (..)
  , parseOptions
  , Session
  , newSession
  , addSample
  , addFrame
  , finish
  , changedRegion
  , maxSide
  ) where

import Amoeba.Export.Deflate (zlibCompress, zlibCompressSmall)
import Amoeba.Export.Gif (gifFrame, gifHeader, gifTrailer, paletteBits)
import Amoeba.Export.Png (actl, be32, chunk, fctl, filterRows, ihdr, plte, pngSignature, trns)
import Amoeba.Export.Quantize (Mapper, Palette (..), buildPalette, mapFrame, newMapper, samplePixels)
import Data.Aeson (withObject, (.!=), (.:), (.:?))
import qualified Data.Aeson as A
import Data.Aeson.Types (Parser, parseEither)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int64)
import Data.Maybe (isJust)
import Data.Text (Text)
import Data.Word (Word32)

data Format = Gif | Apng
  deriving (Eq, Show)

-- | `optColors` 0 means lossless (APNG only); otherwise the palette size, 2 to 256.
data Options = Options
  { optFormat :: Format
  , optWidth :: Int
  , optHeight :: Int
  , optFrames :: Int
  , optColors :: Int
  , optDither :: Bool
  , optSmall :: Bool -- ^ APNG: take longer over a smaller file
  }
  deriving (Eq, Show)

maxSide :: Int
maxSide = 8192

parseOptions :: BL.ByteString -> Either String Options
parseOptions text = do
  value <- A.eitherDecode text
  opts <- parseEither parser value
  check opts
  where
    parser :: A.Value -> Parser Options
    parser = withObject "options" $ \o -> do
      format <- o .: "format" :: Parser Text
      Options
        <$> (case format of "gif" -> pure Gif; "apng" -> pure Apng; _ -> fail "format must be gif or apng")
        <*> o .: "width"
        <*> o .: "height"
        <*> o .: "frames"
        <*> o .:? "colors" .!= 0
        <*> o .:? "dither" .!= False
        <*> o .:? "small" .!= False
    check o
      | optWidth o < 1 || optWidth o > maxSide || optHeight o < 1 || optHeight o > maxSide = Left "width and height must be 1 to 8192"
      | optFrames o < 1 || optFrames o > 4000 = Left "frames must be 1 to 4000"
      | optFormat o == Gif && (optColors o < 2 || optColors o > 256) = Left "colors must be 2 to 256 for GIF"
      | optColors o /= 0 && (optColors o < 2 || optColors o > 256) = Left "colors must be 0 or 2 to 256"
      | otherwise = Right o

data Session = Session
  { sOptions :: Options
  , sSamples :: [Word32]
  , sPalette :: Maybe (Palette, Mapper)
  , sPrevious :: Maybe B.ByteString
  , sWritten :: Int
  , sSeq :: Int
  , sIdealUs :: Int64
  , sTime :: Int
  }

newSession :: Options -> Session
newSession o = Session o [] Nothing Nothing 0 0 0 0

-- | Pixels to build the palette from; up to 8192 per sampled frame.
addSample :: Session -> B.ByteString -> Session
addSample s rgba = s {sSamples = samplePixels 8192 rgba ++ sSamples s}

-- | The bytes for the next frame (with the file's header before the first one).
addFrame :: Session -> Int64 -> B.ByteString -> IO (Either String (Session, B.ByteString))
addFrame s durationUs rgba
  | B.length rgba /= w * h * 4 = pure (Left "the frame is not width × height RGBA pixels")
  | sWritten s >= optFrames o = pure (Left "more frames than announced")
  | otherwise = do
      (palette, header) <- if first then start else pure (sPalette s, B.empty)
      pixels <- case palette of
        Just (_, mapper) -> mapFrame mapper (optDither o) w h rgba
        Nothing -> pure rgba
      let bpp = if isJust palette then 1 else 4
          clear = palette >>= palTransparent . fst
          -- A GIF with transparent pixels cannot draw "now transparent" over an earlier frame: full frames,
          -- each cleared before the next. Everything else carries only the changed region.
          full = first || (optFormat o == Gif && isJust clear)
          region
            | full = (0, 0, w, h)
            | otherwise = maybe (0, 0, 1, 1) id (sPrevious s >>= \prev -> changedRegion bpp w h prev pixels)
          part = crop bpp w region pixels
          idealEnd = sIdealUs s + max 0 durationUs
          (unitUs, minDelay, maxDelay) = if optFormat o == Gif then (10000, 2, 65535) else (100, 1, 65535)
          endUnits = fromIntegral ((idealEnd + unitUs `div` 2) `div` unitUs)
          delay = max minDelay (min maxDelay (endUnits - sTime s))
          rw = regionW region
          rh = regionH region
          body = case optFormat o of
            Gif -> gifFrame (maybe 8 (paletteBits . fst) palette) (if isJust clear then 2 else 1) clear delay region part
            Apng ->
              let control = fctl (sSeq s) region (delay, 10000)
                  zdata = (if optSmall o then zlibCompressSmall else zlibCompress) (filterRows bpp (rw * bpp) rh (bpp == 4) part)
               in if first
                    then control <> chunk "IDAT" zdata
                    else control <> chunk "fdAT" (be32 (sSeq s + 1) <> zdata)
          s' =
            s
              { sPalette = palette
              , sSamples = []
              , sPrevious = Just pixels
              , sWritten = sWritten s + 1
              , sSeq = sSeq s + if optFormat o == Apng then (if first then 1 else 2) else 0
              , sIdealUs = idealEnd
              , sTime = sTime s + delay
              }
      pure (Right (s', header <> body))
  where
    o = sOptions s
    w = optWidth o
    h = optHeight o
    first = sWritten s == 0
    regionW (_, _, a, _) = a
    regionH (_, _, _, b) = b
    start = do
      let samples = if null (sSamples s) then samplePixels 16384 rgba else sSamples s
          wantPalette = optFormat o == Gif || optColors o > 0
          palette = buildPalette (optFormat o == Gif) (optColors o) samples
      mapper <- if wantPalette then Just <$> newMapper (optFormat o == Gif) palette else pure Nothing
      let withPalette = fmap (\m -> (palette, m)) mapper
          header = case optFormat o of
            Gif -> gifHeader w h palette
            Apng ->
              B.concat $
                [pngSignature, ihdr w h (if wantPalette then 3 else 6)]
                  ++ (if wantPalette then [plte palette] ++ maybe [] pure (trns palette) else [])
                  ++ [actl (optFrames o)]
      pure (withPalette, header)

-- | The file's last bytes; an error when fewer frames came than announced (APNG needs the count up front).
finish :: Session -> Either String B.ByteString
finish s
  | sWritten s /= optFrames (sOptions s) = Left "fewer frames than announced"
  | optFormat (sOptions s) == Gif = Right gifTrailer
  | otherwise = Right (chunk "IEND" B.empty)

-- | The smallest rectangle (x, y, width, height) holding every pixel that differs; Nothing when none does.
changedRegion :: Int -> Int -> Int -> B.ByteString -> B.ByteString -> Maybe (Int, Int, Int, Int)
changedRegion bpp w h a b = case rows of
  [] -> Nothing
  y0 : _ -> Just (x0, y0, x1 - x0 + 1, last rows - y0 + 1)
  where
    stride = w * bpp
    row bs y = B.take stride (B.drop (y * stride) bs)
    rows = [y | y <- [0 .. h - 1], row a y /= row b y]
    differs y x = any (\k -> BU.unsafeIndex a (y * stride + x * bpp + k) /= BU.unsafeIndex b (y * stride + x * bpp + k)) [0 .. bpp - 1]
    x0 = minimum [length (takeWhile (not . differs y) [0 .. w - 1]) | y <- rows]
    x1 = maximum [w - 1 - length (takeWhile (not . differs y) [w - 1, w - 2 .. 0]) | y <- rows]

crop :: Int -> Int -> (Int, Int, Int, Int) -> B.ByteString -> B.ByteString
crop bpp w (x, y, rw, rh) pixels
  | x == 0 && rw == w = B.take (rw * rh * bpp) (B.drop (y * w * bpp) pixels)
  | otherwise = B.concat [B.take (rw * bpp) (B.drop ((r * w + x) * bpp) pixels) | r <- [y .. y + rh - 1]]
