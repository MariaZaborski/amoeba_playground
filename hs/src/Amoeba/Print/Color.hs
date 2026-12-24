{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | From the screen's colours to printing inks.
module Amoeba.Print.Color
  ( toCmyk
  , rgbToCmyk
  ) where

import Amoeba.Print.Fogra39 (fogra39)
import Amoeba.Print.Image (Image, pixels)
import qualified Data.ByteString.Unsafe as BU
import Data.Word (Word8)
import Foreign.Ptr (Ptr)
import Foreign.Storable (peekByteOff, pokeByteOff)

-- | RGBA to CMYK with its alpha. With `blackOnly`, neutral darks such as line art print in black alone.
toCmyk :: Bool -> Image -> Image
toCmyk blackOnly = pixels 5 $ \from to -> do
  r <- peekByteOff from 0
  g <- peekByteOff from 1
  b <- peekByteOff from 2
  a <- peekByteOff from 3 :: IO Word8
  if a == 0 then mapM_ (\i -> pokeByteOff to i (0 :: Word8)) [0 .. 4 :: Int] else inks blackOnly r g b to >> pokeByteOff to 4 a

rgbToCmyk :: Bool -> (Word8, Word8, Word8) -> (Word8, Word8, Word8, Word8)
rgbToCmyk blackOnly (r, g, b) = (mixed blackOnly r g b 0, mixed blackOnly r g b 1, mixed blackOnly r g b 2, mixed blackOnly r g b 3)

inks :: Bool -> Word8 -> Word8 -> Word8 -> Ptr Word8 -> IO ()
inks blackOnly r g b to = do
  pokeByteOff to 0 (mixed blackOnly r g b 0)
  pokeByteOff to 1 (mixed blackOnly r g b 1)
  pokeByteOff to 2 (mixed blackOnly r g b 2)
  pokeByteOff to 3 (mixed blackOnly r g b 3)
{-# INLINE inks #-}

-- | One ink of a colour. The table is read between its steps in tetrahedra, which keeps greys even.
mixed :: Bool -> Word8 -> Word8 -> Word8 -> Int -> Word8
mixed blackOnly r g b ink
  | black <= 0 = table
  | otherwise = fromIntegral ((fromIntegral table * (255 - black) + alone * black + 127) `div` 255)
  where
    (ri, rf) = step r
    (gi, gf) = step g
    (bi, bf) = step b
    at :: Int -> Int -> Int -> Int
    at i j k = fromIntegral (BU.unsafeIndex fogra39 (4 * (((ri + i) * 17 + gi + j) * 17 + bi + k) + ink))
    !low = at 0 0 0
    !high = if rf + gf + bf == 0 then low else at (up rf) (up gf) (up bf)
    -- The corner between the lowest and the highest follows the order of the fractions.
    sorted
      | rf >= gf && gf >= bf = path rf (at (up rf) 0 0) gf (at (up rf) (up gf) 0) bf
      | rf >= bf && bf >= gf = path rf (at (up rf) 0 0) bf (at (up rf) 0 (up bf)) gf
      | bf >= rf && rf >= gf = path bf (at 0 0 (up bf)) rf (at (up rf) 0 (up bf)) gf
      | gf >= rf && rf >= bf = path gf (at 0 (up gf) 0) rf (at (up rf) (up gf) 0) bf
      | gf >= bf && bf >= rf = path gf (at 0 (up gf) 0) bf (at 0 (up gf) (up bf)) rf
      | otherwise = path bf (at 0 0 (up bf)) gf (at 0 (up gf) (up bf)) rf
    path f1 one f2 two f3 = (low * (255 - f1) + one * (f1 - f2) + two * (f2 - f3) + high * f3 + 127) `div` 255
    table = fromIntegral sorted :: Word8
    -- How surely the colour is a neutral dark, and the black that stands for it.
    brightest = max r (max g b)
    chroma = fromIntegral (brightest - min r (min g b)) :: Int
    black
      | blackOnly = max 0 (min 255 (min ((72 - fromIntegral brightest) * 8) ((28 - chroma) * 16)))
      | otherwise = 0
    alone = if ink == 3 then 255 - (fromIntegral r + fromIntegral g + fromIntegral b) `div` 6 else 0 :: Int
{-# INLINE mixed #-}

-- | A value's place in the table: the step below it, and how far it is past it, of 255.
step :: Word8 -> (Int, Int)
step v = (fromIntegral v * 16) `quotRem` 255
{-# INLINE step #-}

up :: Int -> Int
up f = if f > 0 then 1 else 0
{-# INLINE up #-}
