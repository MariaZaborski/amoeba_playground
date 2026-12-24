{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Photoshop files with named layers, which many Japanese shops ask for: 8 bits, RLE compressed, in RGB, CMYK or
-- grey. Lengths come before the data in this format, so the compressed layers are held until they are written.
module Amoeba.Print.Psd
  ( psdFile
  , greyPsd
  , packBits
  ) where

import Amoeba.Export.Png (be32)
import Amoeba.Print.Image (Image (..), bands, pixels, plane)
import Amoeba.Print.Path (Path (..), Point, Segment (..), mapPath)
import Amoeba.Print.Raster (flattened, layerPicture)
import Amoeba.Print.Sheet
import Data.Bits (shiftR)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Data.Word (Word8)
import Foreign.Marshal.Utils (copyBytes)
import Foreign.Ptr (Ptr, castPtr, plusPtr)
import Foreign.Storable (peekByteOff, pokeByteOff)

-- | A sheet's layers, bottom to top, with these named paths saved in the file. The picture of the whole, which
-- programs that ignore layers show, holds the layers whose names pass the test.
psdFile :: InkSpace -> (Text -> Bool) -> [(Text, [Path])] -> Sheet -> [B.ByteString]
psdFile space inWhole paths sheet =
  header n (sheetPixels sheet) (if space == Cmyk then 4 else 3)
    : resources (sheetDpi sheet) [(name, map (mapPath place) ps) | (name, ps) <- paths]
    : be32 (4 + even_ + 4)
    : be32 even_
    : be16 (length layers)
    : concatMap record layers
    ++ concat [bytes | (_, _, _, channels) <- layers, (_, bytes) <- channels]
    ++ [B.replicate (even_ - size) 0, be32 0]
    ++ merged (map plane' [0 .. n - 1])
  where
    n = if space == Cmyk then 4 else 3 :: Int
    (w, h) = sheetPixels sheet
    place p = let (x, y) = toPixels sheet p in (x / fromIntegral w, y / fromIntegral h)
    whole = flattened space sheet [c | Layer name c <- sheetLayers sheet, inWhole name]
    plane' c = inverted (plane c whole)
    -- Photoshop keeps CMYK upside down: 0 is full ink.
    inverted = if space == Cmyk then pixels 1 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 0 . (255 -)) else id
    layers =
      [ (name, at, (imageWidth image, imageHeight image), [(kind, packed (if kind < 0 then plane n image else inverted (plane kind image))) | kind <- -1 : [0 .. n - 1]])
      | Layer name content <- sheetLayers sheet
      , let (at, image) = layerPicture space sheet content
      ]
    packed image = let (counts, rows) = rle image in be16 1 : counts : rows
    lengthOf = sum . map B.length
    records = map record layers
    size = 2 + sum (map lengthOf records) + sum [lengthOf bytes | (_, _, _, channels) <- layers, (_, bytes) <- channels]
    even_ = size + size `mod` 2
    record (name, (x, y), (lw, lh), channels) =
      [ B.concat (map be32 [y, x, y + lh, x + lw])
      , be16 (length channels)
      , B.concat [be16 kind <> be32 (lengthOf bytes) | (kind, bytes) <- channels]
      , "8BIMnorm"
      , B.pack [255, 0, 8, 0]
      , be32 (B.length extra)
      , extra
      ]
      where
        extra = B.concat [be32 0, be32 0, shortName, "8BIMluni", be32 (B.length long), long]
        -- The old field holds plain letters only; programs since 2000 read the Unicode one.
        shortName = padTo 4 (pascal (T.map (\c -> if c < '\x7f' then c else '_') name))
        long = let u = TE.encodeUtf16BE name in padTo 4 (be32 (B.length u `div` 2) <> u)

-- | A picture of one channel, 0 black to 255 white, as a flat grey file.
greyPsd :: Int -> Image -> [B.ByteString]
greyPsd dpi image = header 1 (imageWidth image, imageHeight image) 1 : resources dpi [] : be32 0 : merged [image]

header :: Int -> (Int, Int) -> Int -> B.ByteString
header channels (w, h) mode = B.concat ["8BPS", be16 1, B.replicate 6 0, be16 channels, be32 h, be32 w, be16 8, be16 mode, be32 0]

-- | The picture shown without layers: every channel's row lengths first, then every channel's rows.
merged :: [Image] -> [B.ByteString]
merged images = be16 1 : map fst packed ++ concatMap snd packed
  where
    packed = map rle images

resources :: Int -> [(Text, [Path])] -> B.ByteString
resources dpi paths = be32 (B.length body) <> body
  where
    body = B.concat (resource 1005 "" resolution : [resource (2000 + i) name (pathRecords ps) | (i, (name, ps)) <- zip [0 ..] paths])
    resolution = let one = be32 (dpi * 65536) <> be16 1 <> be16 2 in one <> one
    resource n name bytes = B.concat ["8BIM", be16 n, padTo 2 (pascal name), be32 (B.length bytes), padTo 2 bytes]

-- | Saved paths: 26 bytes per record, points as shares of the picture's height and width, y first.
pathRecords :: [Path] -> B.ByteString
pathRecords paths = B.concat (be16 6 <> B.replicate 24 0 : be16 8 <> B.replicate 24 0 : concatMap one paths)
  where
    one (Path _ []) = []
    one (Path from segments) = (be16 0 <> be16 (length knots) <> B.replicate 22 0) : [be16 2 <> B.concat (map place [a, p, b]) | (a, p, b) <- knots]
      where
        ends = from : map end segments
        -- Every knot sits between the segment that arrives and the one that leaves; the last arrives at the start.
        knots = zipWith3 (\arriving p leaving -> (arrival p arriving, p, departure p leaving)) (last segments : segments) (take (length segments) ends) segments
    end (Line p) = p
    end (Curve _ _ p) = p
    arrival p (Line _) = p
    arrival _ (Curve _ b _) = b
    departure p (Line _) = p
    departure _ (Curve a _ _) = a
    place :: Point -> B.ByteString
    place (x, y) = be32 (round (y * 16777216)) <> be32 (round (x * 16777216))

-- | A one-channel image's row lengths, and its rows packed.
rle :: Image -> (B.ByteString, [B.ByteString])
rle image = (B.concat (map (B.concat . map (be16 . B.length)) packed), map B.concat packed)
  where
    w = imageWidth image
    packed = [let bytes = imageRows image y n in [packBits (B.take w (B.drop (j * w) bytes)) | j <- [0 .. n - 1]] | (y, n) <- bands image]

-- | PackBits: a byte below 128 announces that many bytes and one more, one above 128 a byte repeated 257 less it.
packBits :: B.ByteString -> B.ByteString
packBits input = BI.unsafeCreateUptoN (n + n `div` 128 + 2) $ \out -> BU.unsafeUseAsCString input $ \c -> go (castPtr c) out 0 0 0
  where
    n = B.length input
    -- `from` is where the bytes not written yet start.
    go :: Ptr Word8 -> Ptr Word8 -> Int -> Int -> Int -> IO Int
    go src out !from !i !at
      | i >= n = plain src out from i at
      | otherwise = do
          v <- peekByteOff src i :: IO Word8
          k <- same src v (i + 1) (min n (i + 128))
          if k - i >= 3
            then do
              at' <- plain src out from i at
              pokeByteOff out at' (fromIntegral (257 - (k - i)) :: Word8)
              pokeByteOff out (at' + 1) v
              go src out k k (at' + 2)
            else go src out from k at
    same src v !k most
      | k >= most = pure k
      | otherwise = do
          u <- peekByteOff src k :: IO Word8
          if u == v then same src v (k + 1) most else pure k
    plain src out !from !to !at
      | from >= to = pure at
      | otherwise = do
          let k = min 128 (to - from)
          pokeByteOff out at (fromIntegral (k - 1) :: Word8)
          copyBytes (out `plusPtr` (at + 1)) (src `plusPtr` from) k
          plain src out (from + k) to (at + 1 + k)

pascal :: Text -> B.ByteString
pascal t = let s = B.take 255 (TE.encodeUtf8 t) in B.cons (fromIntegral (B.length s)) s

padTo :: Int -> B.ByteString -> B.ByteString
padTo k s = s <> B.replicate ((-B.length s) `mod` k) 0

be16 :: Int -> B.ByteString
be16 v = B.pack [fromIntegral (v `shiftR` 8), fromIntegral v]
