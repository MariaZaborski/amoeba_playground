{-# OPTIONS_GHC -O2 #-}

-- | The layers of a sheet as pictures, for formats made of pixels.
module Amoeba.Print.Raster
  ( layerPicture
  , wholeLayer
  , flattened
  ) where

import Amoeba.Print.Image (Image (..), pixels, pixels2, placed, strokes)
import Amoeba.Print.Sheet
import Data.Word (Word8)
import Foreign.Storable (peekByteOff, pokeByteOff)

-- | A layer's picture with its alpha last, and where its top left pixel lies. Plates and lines come in their ink's
-- colour, as opaque as they are strong.
layerPicture :: InkSpace -> Sheet -> Content -> ((Int, Int), Image)
layerPicture space sheet content = case content of
  Picture at image -> (at, image)
  Tint at ink image -> (at, tinted ink image)
  Lines s paths -> ((0, 0), tinted (strokeInk s) (drawn s (strokeRuns sheet paths)))
  Marks s runs -> ((0, 0), tinted (strokeInk s) (drawn s (map (map (toPixels sheet)) runs)))
  where
    drawn s = strokes (sheetPixels sheet) (max 0.5 (strokeWidth s * fromIntegral (sheetDpi sheet) / 25.4 / 2))
    tinted ink = case space of
      Rgb -> let (r, g, b) = inkRgb ink in tint [r, g, b]
      Cmyk -> let (c, m, y, k) = inkCmyk ink in tint [c, m, y, k]
      Grey -> tint [0]

tint :: [Word8] -> Image -> Image
tint colour = pixels (n + 1) $ \from to -> do
  mapM_ (uncurry (pokeByteOff to)) (zip [0 ..] colour)
  (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to n
  where
    n = length colour

-- | The same, on a clear picture of the whole sheet.
wholeLayer :: InkSpace -> Sheet -> Content -> Image
wholeLayer space sheet content = placed (sheetPixels sheet) (replicate (imageChannels image) 0) at image
  where
    (at, image) = layerPicture space sheet content

-- | All layers on bare paper, without alpha.
flattened :: InkSpace -> Sheet -> [Content] -> Image
flattened space sheet = foldl' over paper
  where
    (w, h) = sheetPixels sheet
    (n, bare) = case space of Rgb -> (3, 255); Cmyk -> (4, 0); Grey -> (1, 255)
    paper = placed (w, h) (replicate n bare) (0, 0) (Image 0 0 n (\_ _ -> mempty))
    over below content = pixels2 n mix below (wholeLayer space sheet content)
    mix under top to = do
      a <- peekByteOff top n :: IO Word8
      let go i
            | i >= n = pure ()
            | otherwise = do
                u <- peekByteOff under i :: IO Word8
                t <- peekByteOff top i :: IO Word8
                pokeByteOff to i (between u t a)
                go (i + 1)
      go 0

between :: Word8 -> Word8 -> Word8 -> Word8
between u t a = fromIntegral ((fromIntegral u * (255 - fromIntegral a) + fromIntegral t * fromIntegral a + 127) `div` 255 :: Int)
{-# INLINE between #-}
