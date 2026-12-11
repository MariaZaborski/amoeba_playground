{-# LANGUAGE BangPatterns #-}

-- | PNG and APNG pieces: chunks, the header chunks, scanline filtering and the animation control chunks.
module Amoeba.Export.Png
  ( pngSignature
  , chunk
  , ihdr
  , plte
  , trns
  , actl
  , fctl
  , filterRows
  , be32
  ) where

import Amoeba.Export.Crc (crc32)
import Amoeba.Export.Quantize (Palette (..), alpha, blue, green, red)
import Control.Monad (forM_)
import Data.Bits (shiftR, (.&.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Char8 as BC
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Word (Word8)
import Foreign.Ptr (Ptr, castPtr)
import Foreign.Storable (peekByteOff, pokeByteOff)

be32 :: Int -> B.ByteString
be32 v = B.pack [fromIntegral ((v `shiftR` s) .&. 0xff) | s <- [24, 16, 8, 0]]

be16 :: Int -> B.ByteString
be16 v = B.pack [fromIntegral ((v `shiftR` 8) .&. 0xff), fromIntegral (v .&. 0xff)]

pngSignature :: B.ByteString
pngSignature = B.pack [137, 80, 78, 71, 13, 10, 26, 10]

-- | Length, type, data, CRC of type and data.
chunk :: String -> B.ByteString -> B.ByteString
chunk kind body = B.concat [be32 (B.length body), typed, be32 (fromIntegral (crc32 typed))]
  where
    typed = BC.pack kind <> body

-- | 8 bits per sample; color type 6 (RGBA) or 3 (palette).
ihdr :: Int -> Int -> Int -> B.ByteString
ihdr w h colorType = chunk "IHDR" (B.concat [be32 w, be32 h, B.pack [8, fromIntegral colorType, 0, 0, 0]])

plte :: Palette -> B.ByteString
plte p = chunk "PLTE" (B.pack (concat [[fromIntegral (red c), fromIntegral (green c), fromIntegral (blue c)] | c <- palColors p]))

-- | Alpha per palette entry, up to the last one that is not opaque; Nothing when all are opaque.
trns :: Palette -> Maybe B.ByteString
trns p = case reverse (dropWhile (== 255) (reverse (map alpha (palColors p)))) of
  [] -> Nothing
  as -> Just (chunk "tRNS" (B.pack (map fromIntegral as)))

-- | Animation control: frame count, plays forever.
actl :: Int -> B.ByteString
actl frames = chunk "acTL" (be32 frames <> be32 0)

-- | Frame control: sequence number, region, delay as a fraction of a second, dispose none, blend source.
fctl :: Int -> (Int, Int, Int, Int) -> (Int, Int) -> B.ByteString
fctl sq (x, y, w, h) (num, den) =
  chunk "fcTL" (B.concat [be32 sq, be32 w, be32 h, be32 x, be32 y, be16 num, be16 den, B.pack [0, 0]])

-- | Each row prefixed with its filter type. With `adaptive`, every row takes the filter whose output has the
-- smallest sum of absolute values (the usual heuristic); otherwise no filter, which suits palette images.
filterRows :: Int -> Int -> Int -> Bool -> B.ByteString -> B.ByteString
filterRows bpp rowBytes rows adaptive raw = BI.unsafeCreate (rows * (rowBytes + 1)) $ \dst ->
  BU.unsafeUseAsCString raw $ \srcC -> do
    let src = castPtr srcC :: Ptr Word8
        rd :: Int -> IO Int
        rd i = fromIntegral <$> (peekByteOff src i :: IO Word8)
    forM_ [0 .. rows - 1] $ \y -> do
      let row = y * rowBytes
          up = row - rowBytes
          filtered t x = do
            v <- rd (row + x)
            a <- if x >= bpp then rd (row + x - bpp) else pure 0
            b <- if y > 0 then rd (up + x) else pure 0
            c <- if x >= bpp && y > 0 then rd (up + x - bpp) else pure 0
            pure $ (.&. 0xff) $ case t of
              1 -> v - a
              2 -> v - b
              3 -> v - (a + b) `div` 2
              4 -> v - paeth a b c
              _ -> v
          cost t = go 0 0
            where
              go !x !acc
                | x >= rowBytes = pure acc
                | otherwise = do
                    f <- filtered t x
                    go (x + 1) (acc + min f (256 - f))
      best <-
        if adaptive
          then do
            costs <- mapM cost [0 .. 4 :: Int]
            pure (snd (minimum (zip costs [0 :: Int ..])))
          else pure 0
      let out = y * (rowBytes + 1)
      pokeByteOff dst out (fromIntegral best :: Word8)
      forM_ [0 .. rowBytes - 1] $ \x -> filtered best x >>= \f -> pokeByteOff dst (out + 1 + x) (fromIntegral f :: Word8)

paeth :: Int -> Int -> Int -> Int
paeth a b c
  | pa <= pb && pa <= pc = a
  | pb <= pc = b
  | otherwise = c
  where
    p = a + b - c
    pa = abs (p - a)
    pb = abs (p - b)
    pc = abs (p - c)
