-- | PNG files of any size, written a few rows at a time.
module Amoeba.Print.Png
  ( pngFile
  , filtered
  ) where

import Amoeba.Export.Deflate (zlibParts)
import Amoeba.Export.Png (be32, chunk, filterRows, pngSignature)
import Amoeba.Print.Image (Image (..), bands)
import qualified Data.ByteString as B

-- | One channel is grey, three are RGB, four RGBA. The size in print is written into the file.
pngFile :: Int -> Image -> [B.ByteString]
pngFile dpi image = [pngSignature, header] ++ srgb ++ [size] ++ map (chunk "IDAT") (zlibParts (filtered image)) ++ [chunk "IEND" B.empty]
  where
    header = chunk "IHDR" (B.concat [be32 (imageWidth image), be32 (imageHeight image), B.pack [8, colour, 0, 0, 0]])
    colour = case imageChannels image of
      1 -> 0
      3 -> 2
      _ -> 6
    srgb = [chunk "sRGB" (B.singleton 1) | imageChannels image > 1]
    size = let perMetre = round (fromIntegral dpi / 0.0254 :: Double) in chunk "pHYs" (B.concat [be32 perMetre, be32 perMetre, B.singleton 1])

-- | The image's rows with PNG's filters, which PDF uses too. Each band is filtered with the row above it.
filtered :: Image -> [B.ByteString]
filtered image = map band (bands image)
  where
    row = imageWidth image * imageChannels image
    band (0, n) = filterRows (imageChannels image) row n True (imageRows image 0 n)
    band (y, n) = B.drop (row + 1) (filterRows (imageChannels image) row (n + 1) True (imageRows image (y - 1) (n + 1)))
