{-# LANGUAGE BangPatterns #-}

-- | Color reduction for GIF and palette APNG: a palette from sampled pixels, and a mapper from RGBA
-- pixels to palette indices, with optional Floyd–Steinberg dithering. Deterministic: ties go to the lower index.
module Amoeba.Export.Quantize
  ( Palette (..)
  , samplePixels
  , buildPalette
  , medianCut
  , leastError
  , Mapper
  , newMapper
  , mapFrame
  , red
  , green
  , blue
  , alpha
  ) where

import Control.Monad (forM_, when)
import Data.Bits (shiftL, shiftR, (.&.), (.|.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32, Int64)
import Data.List (partition, sortOn)
import qualified Data.Map.Strict as M
import qualified Data.Set as S
import Data.Word (Word16, Word32, Word8)
import Foreign.ForeignPtr (ForeignPtr, mallocForeignPtrArray, withForeignPtr)
import Foreign.Marshal.Array (allocaArray)
import Foreign.Marshal.Utils (fillBytes)
import Foreign.Ptr (Ptr, castPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)

-- | Colors as RGBA packed into a word, red in the top byte. `palTransparent` is the index GIF draws as
-- transparent, when the art has transparent pixels.
data Palette = Palette
  { palColors :: [Word32]
  , palTransparent :: Maybe Int
  }
  deriving (Eq, Show)

red, green, blue, alpha :: Word32 -> Int
red c = fromIntegral (c `shiftR` 24)
green c = fromIntegral ((c `shiftR` 16) .&. 0xff)
blue c = fromIntegral ((c `shiftR` 8) .&. 0xff)
alpha c = fromIntegral (c .&. 0xff)

pack4 :: Int -> Int -> Int -> Int -> Word32
pack4 r g b a = (fromIntegral r `shiftL` 24) .|. (fromIntegral g `shiftL` 16) .|. (fromIntegral b `shiftL` 8) .|. fromIntegral a

-- | At most about `limit` pixels of an RGBA image, evenly spread over it.
samplePixels :: Int -> B.ByteString -> [Word32]
samplePixels limit rgba = [pixel (4 * i) | i <- [0, step .. count - 1]]
  where
    count = B.length rgba `div` 4
    step = max 1 (count `div` max 1 limit)
    byte = fromIntegral . BU.unsafeIndex rgba
    pixel o = pack4 (byte o) (byte (o + 1)) (byte (o + 2)) (byte (o + 3))

-- | A palette of at most n colors. With binary alpha (GIF), pixels under half opacity are transparent and take
-- one index of their own; the other colors are opaque.
buildPalette :: Bool -> Int -> [Word32] -> Palette
buildPalette binaryAlpha n samples
  | binaryAlpha =
      let opaque = [c .|. 0xff | c <- samples, alpha c >= 128]
          clear = any ((< 128) . alpha) samples
          colors = medianCut (if clear then n - 1 else n) opaque
       in Palette (colors ++ [0 | clear]) (if clear then Just (length colors) else Nothing)
  | otherwise = Palette (leastError n samples) Nothing

-- | Median cut: the box with the widest channel is split at its median until there are n boxes; each box's
-- color is its mean. With n or fewer distinct colors, those colors exactly.
medianCut :: Int -> [Word32] -> [Word32]
medianCut n samples
  | n <= 0 || null samples = []
  | S.size distinct <= n = S.toAscList distinct
  | otherwise = map mean (go [box samples])
  where
    distinct = S.fromList samples
    channel k c = fromIntegral ((c `shiftR` (24 - 8 * k)) .&. 0xff) :: Int
    box cs = (widest, k, cs)
      where
        ranges = [maximum vs - minimum vs | k' <- [0 .. 3], let vs = map (channel k') cs]
        widest = maximum ranges
        k = length (takeWhile (< widest) ranges)
    go boxes
      | length boxes >= n = boxes
      | otherwise = case [(w, i) | (i, (w, _, _)) <- zip [0 :: Int ..] boxes, w > 0] of
          [] -> boxes
          firstCandidate : others ->
            let (_, pick) = foldl' (\best@(bw, _) (w, i) -> if w > bw then (w, i) else best) firstCandidate others
                (_, k, cs) = boxes !! pick
                sorted = sortOn (\c -> (channel k c, c)) cs
                (lo, hi) = splitAt (length sorted `div` 2) sorted
                (before, after) = splitAt pick boxes
             in go (before ++ [box lo, box hi] ++ drop 1 after)
    mean (_, _, cs) =
      let len = length cs
          avg k = (sum (map (channel k) cs) + len `div` 2) `div` len
       in pack4 (avg 0) (avg 1) (avg 2) (avg 3)

-- | A palette that keeps large areas of color true: the box with the largest sum of squared errors is split at its
-- mean until there are n boxes, and then every color moves to the mean of the samples nearest to it, three times.
-- The soft edges of line art, many colors on few pixels, then no longer crowd out the flat ones. With n or fewer
-- distinct colors, those colors exactly.
leastError :: Int -> [Word32] -> [Word32]
leastError n samples
  | n <= 0 || null samples = []
  | M.size counts <= n = M.keys counts
  | otherwise = S.toAscList (S.fromList (iterate settle (map (mean . snd) (go [box (M.toAscList counts)])) !! 3))
  where
    counts = M.fromListWith (+) [(c, 1 :: Int) | c <- samples]
    channel k c = fromIntegral ((c `shiftR` (24 - 8 * k)) .&. 0xff) :: Int64
    weight cs = sum (map (fromIntegral . snd) cs) :: Int64
    total k cs = sum [channel k c * fromIntegral m | (c, m) <- cs]
    average k cs = (total k cs + weight cs `div` 2) `div` weight cs
    spread k cs = let a = average k cs in sum [(channel k c - a) * (channel k c - a) * fromIntegral m | (c, m) <- cs]
    box cs = ([spread k cs | k <- [0 .. 3]], cs)
    go boxes
      | length boxes >= n = boxes
      | otherwise = case break ((== worst) . sum . fst) boxes of
          (before, (spreads, cs) : after)
            | worst > 0 ->
                let k = length (takeWhile (< maximum spreads) spreads)
                    at = average k cs
                    (low, high) = partition (\(c, _) -> channel k c < at) cs
                    -- An average that rounds down to the lowest color would leave one side empty.
                    (low', high') = if null low then partition (\(c, _) -> channel k c <= at) cs else (low, high)
                 in if null high' then boxes else go (before ++ [box low', box high'] ++ after)
          _ -> boxes
      where
        worst = maximum (map (sum . fst) boxes)
    mean cs = let a k = fromIntegral (average k cs) in pack4 (a 0) (a 1) (a 2) (a 3)
    settle colors =
      let near = M.fromListWith (++) [(closest colors c, [(c, m)]) | (c, m) <- M.toAscList counts]
       in [maybe color mean (M.lookup i near) | (i, color) <- zip [0 :: Int ..] colors]
    closest colors c = pick (0 :: Int) 0 maxBound colors
      where
        pick !i !best !bestD (q : qs) =
          let d = distance c q in if d < bestD then pick (i + 1) i d qs else pick (i + 1) best bestD qs
        pick _ best _ [] = best
    distance a b = sq (red a - red b) + sq (green a - green b) + sq (blue a - blue b) + sq (alpha a - alpha b)
    sq x = x * x :: Int

-- | Maps pixels to palette indices. Nearest colors are looked up per cell of 5 bits per color channel and 3 for
-- alpha, and remembered.
data Mapper = Mapper
  { mColors :: ForeignPtr Int32
  , mCount :: Int
  , mCache :: ForeignPtr Word16
  , mClear :: Int
  , mBinary :: Bool
  }

cacheSize :: Int
cacheSize = 1 `shiftL` 18

newMapper :: Bool -> Palette -> IO Mapper
newMapper binaryAlpha (Palette colors clear) = do
  table <- mallocForeignPtrArray (4 * max 1 (length colors))
  withForeignPtr table $ \p -> forM_ (zip [0 ..] colors) $ \(i, c) ->
    forM_ (zip [0 ..] [red c, green c, blue c, alpha c]) $ \(k, v) -> pokeElemOff p (4 * i + k) (fromIntegral v)
  cache <- mallocForeignPtrArray cacheSize
  withForeignPtr cache $ \p -> fillBytes (p :: Ptr Word16) 0xff (cacheSize * 2)
  pure (Mapper table (length colors) cache (maybe (-1) id clear) binaryAlpha)

-- | Palette indices for an RGBA image of the given width and height.
mapFrame :: Mapper -> Bool -> Int -> Int -> B.ByteString -> IO B.ByteString
mapFrame m dither w h rgba =
  withForeignPtr (mColors m) $ \colors -> withForeignPtr (mCache m) $ \cache ->
    BU.unsafeUseAsCString rgba $ \srcC -> BI.create (w * h) $ \dst ->
      allocaArray (2 * (w + 2) * 3) $ \errs -> do
        let src = castPtr srcC :: Ptr Word8
            rd :: Int -> IO Int
            rd i = fromIntegral <$> (peekByteOff src i :: IO Word8)
            nearest r g b a = loop 0 (-1) maxBound
              where
                loop :: Int -> Int -> Int -> IO Int
                loop i best bestD
                  | i >= mCount m = pure (max 0 best)
                  | i == mClear m = loop (i + 1) best bestD
                  | otherwise = do
                      [pr, pg, pb, pa] <- mapM (fmap fromIntegral . peekElemOff colors) [4 * i .. 4 * i + 3]
                      let d = sq (r - pr) + sq (g - pg) + sq (b - pb) + sq (a - pa)
                      if d < bestD then loop (i + 1) i d else loop (i + 1) best bestD
            sq x = x * x
            lookupIndex r g b a = do
              let key = ((r `shiftR` 3) `shiftL` 13) .|. ((g `shiftR` 3) `shiftL` 8) .|. ((b `shiftR` 3) `shiftL` 3) .|. (a `shiftR` 5)
              hit <- peekElemOff cache key
              if hit /= 0xffff
                then pure (fromIntegral hit)
                else do
                  let centre v bits = (v `shiftR` (8 - bits)) `shiftL` (8 - bits) .|. (1 `shiftL` (7 - bits))
                  i <- nearest (centre r 5) (centre g 5) (centre b 5) (if mBinary m then 255 else centre a 3)
                  pokeElemOff cache key (fromIntegral i)
                  pure i
            paletteChannel i k = fromIntegral <$> peekElemOff colors (4 * i + k) :: IO Int
            clamp = max 0 . min 255
            rowErr row x k = 3 * ((row * (w + 2)) + x) + k
        fillBytes (errs :: Ptr Int32) 0 (2 * (w + 2) * 3 * 4)
        forM_ [0 .. h - 1] $ \y -> do
          let cur = y `mod` 2
              nxt = 1 - cur
          forM_ [0 .. (w + 2) * 3 - 1] $ \k -> pokeElemOff errs (rowErr nxt 0 0 + k) 0
          forM_ [0 .. w - 1] $ \x -> do
            let o = 4 * (y * w + x)
            r0 <- rd o
            g0 <- rd (o + 1)
            b0 <- rd (o + 2)
            a0 <- rd (o + 3)
            if mBinary m && a0 < 128 && mClear m >= 0
              then pokeByteOff dst (y * w + x) (fromIntegral (mClear m) :: Word8)
              else do
                let a = if mBinary m then 255 else a0
                [r, g, b] <-
                  if dither
                    then mapM (\(k, v) -> (\e -> clamp (v + (fromIntegral e + 8) `div` 16)) <$> peekElemOff errs (rowErr cur (x + 1) k)) [(0, r0), (1, g0), (2, b0)]
                    else pure [r0, g0, b0]
                i <- lookupIndex r g b a
                pokeByteOff dst (y * w + x) (fromIntegral i :: Word8)
                when dither $ forM_ [(0, r), (1, g), (2, b)] $ \(k, v) -> do
                  p <- paletteChannel i k
                  let e = fromIntegral (v - p) :: Int32
                      add row xx f = do
                        let j = rowErr row xx k
                        old <- peekElemOff errs j
                        pokeElemOff errs j (old + e * f)
                  add cur (x + 2) 7
                  add nxt x 3
                  add nxt (x + 1) 5
                  add nxt (x + 2) 1
