{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | Splitting a picture into riso inks for the print files ("Print kits" in contract/README.md). It follows the
-- preview's separate.frag, at print resolution: the coverage of each ink whose overprint on white comes closest to
-- the picture, with line art lifted out and printed solid by one ink. That ink may be one of those the picture is
-- split into, or one more that prints nothing else: the next index after the table's inks.
module Amoeba.Print.Separation
  ( Table
  , inkTable
  , coverageOf
  , Guide
  , guideFor
  , platePixels
  , lineOf
  , screened
  ) where

import Amoeba.Plate.Distance (grow, shrink)
import Amoeba.Plate.Grid (Mask (..), maskFromBytes)
import Amoeba.Print.Image
import Control.Monad (forM_, when)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.List (sort)
import Data.Word (Word8)
import Foreign.Marshal.Array (allocaArray)
import Foreign.Ptr (Ptr, plusPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)

-- | The coverages for every colour of a grid of `n` steps a side: r fastest, then g, then b, three bytes each.
data Table = Table !Int !B.ByteString

-- | Up to three inks, as linear RGB from 0 to 1.
inkTable :: Int -> [(Double, Double, Double)] -> Table
inkTable n inks = Table n $ BI.unsafeCreate (3 * n * n * n) $ \out -> allocaArray 9 $ \ink -> allocaArray (3 * coarse) $ \laid -> do
  forM_ (zip [0 ..] (concat [[r, g, b] | (r, g, b) <- take 3 (inks ++ repeat (1, 1, 1))])) $ \(i, v) -> pokeElemOff ink i (realToFrac v :: Float)
  let -- Inks overprinted on white, as the square roots that errors are measured in.
      overprint :: Float -> Float -> Float -> Int -> IO Float
      overprint x y z c = do
        p <- peekElemOff ink c
        q <- peekElemOff ink (3 + c)
        s <- peekElemOff ink (6 + c)
        pure (sqrt ((1 - x * (1 - p)) * (1 - y * (1 - q)) * (1 - z * (1 - s))))
      {-# INLINE overprint #-}
  forM_ [0 .. coarse - 1] $ \i -> do
    let (x, y, z) = coarseAt i
    forM_ [0 .. 2] $ \c -> overprint x y z c >>= pokeElemOff laid (3 * i + c)
  forM_ [0 .. n * n * n - 1] $ \at -> do
    let level k = (fromIntegral k / fromIntegral (n - 1)) ** 1.1 :: Float
        !tr = level (at `mod` n)
        !tg = level (at `div` n `mod` n)
        !tb = level (at `div` (n * n))
        off r g b x y z = 0.3 * sq (r - tr) + 0.59 * sq (g - tg) + 0.11 * sq (b - tb) + 0.002 * (x + y + z)
        {-# INLINE off #-}
        first !i !best !err
          | i >= coarse = pure (best, err)
          | otherwise = do
              r <- peekElemOff laid (3 * i)
              g <- peekElemOff laid (3 * i + 1)
              b <- peekElemOff laid (3 * i + 2)
              let (x, y, z) = coarseAt i
                  e = off r g b x y z
              if e < err then first (i + 1) i e else first (i + 1) best err
        finer !pass !step !x !y !z !err
          | pass >= (3 :: Int) = pure (x, y, z)
          | otherwise = do
              (x', y', z', err') <- around step x y z 0 (x, y, z, err)
              finer (pass + 1) (step / 2) x' y' z' err'
        around !step !x !y !z !k held'@(!_, !_, !_, !err)
          | k >= (27 :: Int) = pure held'
          | (count < 2 && dy /= 0) || (count < 3 && dz /= 0) = around step x y z (k + 1) held'
          | otherwise = do
              let near v d = max 0 (min 1 (v + fromIntegral d * step))
                  (nx, ny, nz) = (near x dx, near y dy, near z dz)
              r <- overprint nx ny nz 0
              g <- overprint nx ny nz 1
              b <- overprint nx ny nz 2
              let e = off r g b nx ny nz
              around step x y z (k + 1) (if e < err then (nx, ny, nz, e) else held')
          where
            (dx, dy, dz) = (k `div` 9 - 1, k `div` 3 `mod` 3 - 1, k `mod` 3 - 1)
    (i, err) <- first 0 0 1e9
    let (x0, y0, z0) = coarseAt i
    (x, y, z) <- finer 0 (1 / 16) x0 y0 z0 err
    forM_ (zip [0 ..] [x, y, z]) $ \(c, v) -> pokeByteOff out (3 * at + c) (floor (v * 255 + 0.5) :: Word8)
  where
    count = length inks
    levels k = if count > k then 9 else 1 :: Int
    coarse = levels 0 * levels 1 * levels 2
    coarseAt i = (eighth (i `div` (levels 1 * levels 2)), eighth (i `div` levels 2 `mod` levels 1), eighth (i `mod` levels 2)) :: (Float, Float, Float)
    eighth k = fromIntegral k / 8
    sq v = v * v

-- | How much of ink `c` a colour (sRGB on white, 0 to 1) takes, from 0 to 1. Inks past the table's take none.
coverageOf :: Table -> Int -> Float -> Float -> Float -> Float
coverageOf (Table n cells) c r g b = if c > 2 then 0 else mix fb (mix fg (row 0 0) (row 1 0)) (mix fg (row 0 1) (row 1 1)) / 255
  where
    (ir, fr) = cell r
    (ig, fg) = cell g
    (ib, fb) = cell b
    cell v = let p = max 0 (min 1 v) * fromIntegral (n - 1); i = min (n - 2) (truncate p) in (i, p - fromIntegral i)
    row dg db = let at = 3 * (((ib + db) * n + ig + dg) * n + ir) + c in mix fr (value at) (value (at + 3))
    value at = fromIntegral (BU.unsafeIndex cells at) :: Float
    mix f p q = p + (q - p) * f
{-# INLINE coverageOf #-}

-- | How much a colour reads as line art, from 0 to 1: dark and nearly grey.
lineOf :: Float -> Float -> Float -> Float
lineOf r g b = smooth 0.45 0.2 luma * smooth 0.24 0.08 (max r (max g b) - min r (min g b))
  where
    luma = 0.3 * r + 0.59 * g + 0.11 * b
{-# INLINE lineOf #-}

smooth :: Float -> Float -> Float -> Float
smooth from to v = let t = max 0 (min 1 ((v - from) / (to - from))) in t * t * (3 - 2 * t)
{-# INLINE smooth #-}

-- | A pixel of an RGBA picture on white, from 0 to 1.
onWhite :: Ptr Word8 -> IO (Float, Float, Float)
onWhite p = do
  r <- peekByteOff p 0 :: IO Word8
  g <- peekByteOff p 1 :: IO Word8
  b <- peekByteOff p 2 :: IO Word8
  a <- peekByteOff p 3 :: IO Word8
  let alpha = fromIntegral a / 255
      over v = (fromIntegral v / 255) * alpha + 1 - alpha
  pure (over r, over g, over b)
{-# INLINE onWhite #-}

-- | What the plates need to know about the whole picture, from a copy at most 1024 pixels long: the colour that goes
-- on under line art, how close line art is, and, for each ink, where it is solid over a large area.
data Guide = Guide
  { guideSize :: !(Int, Int)
  , guideFill :: !B.ByteString -- ^ RGB
  , guideNear :: !B.ByteString
  , guideSolid :: [B.ByteString]
  }

-- | The guide from the small copy, the inks' densities, which of them prints line art (-1 for none), the tone above
-- which an ink counts as solid, and how many of the copy's pixels make a disc that only large areas hold. With
-- `apart`, line art has an ink of its own, and no other ink is needed under a black area.
guideFor :: Table -> [Double] -> Int -> Bool -> Double -> Double -> Image -> Guide
guideFor table densities linePlate apart limit radius small@(Image w h _ _) = Guide (w, h) fill near solids
  where
    pixelsOf = imageRows small 0 h
    lineMap = imageRows (pixels 1 (\p to -> onWhite p >>= \(r, g, b) -> pokeByteOff to 0 (byte (lineOf r g b))) small) 0 h
    lineAt i j = fromIntegral (BU.unsafeIndex lineMap (j * w + i)) / 255 :: Float
    fill
      | linePlate < 0 = B.empty
      | otherwise = BI.unsafeCreate (3 * w * h) $ \out -> BU.unsafeUseAsCString pixelsOf $ \from ->
          forM_ [0 .. h - 1] $ \j -> forM_ [0 .. w - 1] $ \i -> do
            own@(r0, g0, b0) <- onWhite (from `plusPtr` (4 * (j * w + i)))
            let -- Deep inside a black area there is nothing beside it: it stays black, split like any colour, or goes
                -- bare when the line art's own ink has it all.
                (br, bg, bb) = if apart then (1, 1, 1) else (r0, g0, b0)
                go [] !r !g !b !s = let t = smooth 0.5 6 s; q = max 0.001 s in pure (br + (r / q - br) * t, bg + (g / q - bg) * t, bb + (b / q - bb) * t)
                go ((dx, dy) : rest) r g b s = do
                  let (x, y) = (max 0 (min (w - 1) (i + dx)), max 0 (min (h - 1) (j + dy)))
                      v = 1 - smooth 0.05 0.3 (lineAt x y)
                  (r', g', b') <- onWhite (from `plusPtr` (4 * (y * w + x)))
                  go rest (r + v * r') (g + v * g') (b + v * b') (s + v)
            (r, g, b) <- if BU.unsafeIndex asked (j * w + i) == 0 then pure own else go ring 0 0 0 0
            forM_ (zip [0 ..] [r, g, b]) $ \(c, v) -> pokeByteOff out (3 * (j * w + i) + c) (byte v)
    ring = [(round (cos a * q), round (sin a * q)) | k <- [0 .. 11 :: Int], q <- [2.5, 5, 7.5], let a = fromIntegral k * pi / 6 :: Double]
    near = beside 2
    asked = beside 4 -- a little more, as the plates read between the copy's pixels
    beside reach
      | linePlate < 0 = B.empty
      | otherwise = B.map (* 255) (maskCells (grow reach (maskFromBytes w h (B.map (\v -> if v >= 26 then 1 else 0) lineMap))))
    solids = [solidMap c d | (c, d) <- zip [0 ..] densities]
    solidMap c density
      | limit >= 1 = B.empty
      | otherwise = B.map (* 255) (maskCells (grow 1 (maskFromBytes w h (B.packZipWith min cells (maskCells (grow (1.5 * radius) (shrink radius (maskFromBytes w h cells))))))))
      where
        -- The disc does not reach into corners; growing by more than it shrank does.
        cells = imageRows (pixels 1 (\p to -> tone p >>= \v -> pokeByteOff to 0 (if v > realToFrac limit then 1 else 0 :: Word8)) small) 0 h
        tone p = do
          (r, g, b) <- onWhite p
          pure (if c == linePlate && lineOf r g b > 0.5 then 1 else coverageOf table c r g b * realToFrac density)

-- | One ink's plate from the picture at print size (or a part of it that starts at the given pixel, of a whole so
-- wide and high): 255 where it is solid, 0 where there is none.
platePixels :: Table -> Guide -> Int -> Double -> Double -> Int -> (Int, Int) -> (Int, Int) -> Image -> Image
platePixels table guide linePlate density limit c (x0, y0) (wide, high) = pixelsAt 1 $ \i j p to -> do
  (r, g, b) <- onWhite p
  let !u = (fromIntegral (x0 + i) + 0.5) * fromIntegral w / fromIntegral wide - 0.5 :: Float
      !v = (fromIntegral (y0 + j) + 0.5) * fromIntegral h / fromIntegral high - 0.5 :: Float
      line = if linePlate < 0 then 0 else lineOf r g b
      beside = if linePlate < 0 then 0 else sample (guideNear guide) 1 0 u v
      under k = sample (guideFill guide) 3 k u v
      tone
        | beside <= 0 = coverageOf table c r g b
        | otherwise =
            let (fr, fg, fb) = (under 0, under 1, under 2)
                -- The soft edge of a line is darker than what it lies on; it goes with the line.
                darker = smooth 0 0.06 (0.3 * (fr - r) + 0.59 * (fg - g) + 0.11 * (fb - b))
                lift = max line (beside * darker)
                to' q f = q + (f - q) * lift
             in coverageOf table c (to' r fr) (to' g fg) (to' b fb)
      inked = min 1 (tone * realToFrac density)
      solid = if c == linePlate && line > 0.5 then min 1 (realToFrac density) else 0
      full = max inked solid
      large = if limit >= 1 || full <= realToFrac limit then 0 else sample (guideSolid guide !! c) 1 0 u v
      final = min full (1 - large * (1 - realToFrac limit))
  -- Less than 1.5% is dirt in the white of a photograph or a JPEG.
  pokeByteOff to 0 (if final < 0.015 then 0 else byte final)
  where
    (w, h) = guideSize guide
    sample cells channels k u v =
      let i = max 0 (min (w - 1) (floor u)); j = max 0 (min (h - 1) (floor v))
          i' = min (w - 1) (i + 1); j' = min (h - 1) (j + 1)
          fu = max 0 (min 1 (u - fromIntegral i)); fv = max 0 (min 1 (v - fromIntegral j))
          at x y = fromIntegral (BU.unsafeIndex cells (channels * (y * w + x) + k)) :: Float
          upper = at i j + (at i' j - at i j) * fu
          lower = at i j' + (at i' j' - at i j') * fu
       in (upper + (lower - upper) * fv) / 255
    {-# INLINE sample #-}

byte :: Float -> Word8
byte v = floor (max 0 (min 1 v) * 255 + 0.5)
{-# INLINE byte #-}

-- | A plate as round dots, so many pixels from one to the next, at an angle in degrees: only 0 and 255 are left. The
-- share of ink stays the tone's; solids stay solid.
screened :: Double -> Double -> Image -> Image
screened period degrees = pixelsAt 1 $ \i j p to -> do
  v <- peekByteOff p 0 :: IO Word8
  let turn a b = 2 * pi * (fromIntegral i * a + fromIntegral j * b) / realToFrac period :: Float
      spot = (cos (turn c s) + cos (turn (-s) c)) / 4 + 0.5
      rank = BU.unsafeIndex ranks (min 1023 (floor (spot * 1024)))
  pokeByteOff to 0 (0 :: Word8)
  when (v == 255 || v > rank) $ pokeByteOff to 0 (255 :: Word8)
  where
    c = realToFrac (cos (degrees * pi / 180)) :: Float
    s = realToFrac (sin (degrees * pi / 180)) :: Float
    -- Which share of a cell lies above each height of the dot's shape, so that a tone inks as much as it says.
    ranks = B.pack (spread (reverse (sort [(cos (2 * pi * x) + cos (2 * pi * y)) / 4 + 0.5 | a <- [0 .. 63 :: Int], b <- [0 .. 63 :: Int], let x = (fromIntegral a + 0.5) / 64 :: Double, let y = (fromIntegral b + 0.5) / 64 :: Double])))
    spread heights = reverse (go 0 heights [1023, 1022 .. 0 :: Int])
    go _ _ [] = []
    go !above hs (k : ks) =
      let (more, rest) = span (> (fromIntegral k + 0.5) / 1024) hs
          above' = above + length more
       in fromIntegral (min 254 (above' * 255 `div` 4096)) : go above' rest ks
