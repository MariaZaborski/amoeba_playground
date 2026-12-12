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
import Foreign.Marshal.Alloc (allocaBytes)
import Foreign.Marshal.Utils (copyBytes)
import Foreign.Ptr (Ptr, castPtr, plusPtr)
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
  BU.unsafeUseAsCString raw $ \srcC ->
    allocaBytes (5 * rowBytes) $ \scratch -> do
      let src = castPtr srcC :: Ptr Word8
          rd :: Int -> IO Int
          rd i = fromIntegral <$> (peekByteOff src i :: IO Word8)
          cost :: Int -> Int
          cost f = min f (256 - f)
      forM_ [0 .. rows - 1] $ \y -> do
        let row = y * rowBytes
            up = row - rowBytes
            out = y * (rowBytes + 1)
            -- One pass writes all five filtered rows into scratch and sums each row's cost.
            go !x !c0 !c1 !c2 !c3 !c4
              | x >= rowBytes = pure [c0, c1, c2, c3, c4]
              | otherwise = do
                  v <- rd (row + x)
                  a <- if x >= bpp then rd (row + x - bpp) else pure 0
                  b <- if y > 0 then rd (up + x) else pure 0
                  c <- if x >= bpp && y > 0 then rd (up + x - bpp) else pure 0
                  let f1 = (v - a) .&. 0xff
                      f2 = (v - b) .&. 0xff
                      f3 = (v - (a + b) `div` 2) .&. 0xff
                      f4 = (v - paeth a b c) .&. 0xff
                      put k f = pokeByteOff scratch (k * rowBytes + x) (fromIntegral f :: Word8)
                  put 0 v
                  put 1 f1
                  put 2 f2
                  put 3 f3
                  put 4 f4
                  go (x + 1) (c0 + cost v) (c1 + cost f1) (c2 + cost f2) (c3 + cost f3) (c4 + cost f4)
        best <-
          if adaptive
            then do
              costs <- go 0 0 0 0 0 0
              pure (snd (minimum (zip costs [0 :: Int ..])))
            else pure 0
        pokeByteOff dst out (fromIntegral best :: Word8)
        if adaptive
          then copyBytes (dst `plusPtr` (out + 1)) (scratch `plusPtr` (best * rowBytes)) rowBytes
          else copyBytes (dst `plusPtr` (out + 1)) (src `plusPtr` row) rowBytes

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
