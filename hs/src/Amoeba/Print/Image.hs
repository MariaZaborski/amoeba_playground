{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | Pictures at print size, made a few rows at a time: a page at 600 dpi has tens of millions of pixels, more than
-- a phone should hold as RGBA. An 'Image' only knows how to give its rows, so every step is computed when a file
-- writer asks for it, and the same rows come out every time.
module Amoeba.Print.Image
  ( Image (..)
  , bandRows
  , bands
  , held
  , fromBytes
  , pixels
  , pixelsAt
  , pixels2
  , plane
  , placed
  , part
  , resample
  , whiteUnder
  , strokes
  , covered
  ) where

import Amoeba.Plate.Distance (shrink)
import Amoeba.Plate.Grid (Mask (..))
import Amoeba.Print.Path (Point)
import Control.Monad (forM_, when)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Word (Word8)
import Foreign.Marshal.Array (allocaArray)
import Foreign.Marshal.Utils (copyBytes, fillBytes)
import Foreign.Ptr (Ptr, castPtr, plusPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)

data Image = Image
  { imageWidth :: !Int
  , imageHeight :: !Int
  , imageChannels :: !Int
  , imageRows :: Int -> Int -> B.ByteString
  -- ^ The bytes of `n` rows from row `y` on, top row first, all within the image.
  }

-- | How many rows are made at a time.
bandRows :: Int
bandRows = 64

-- | The first row and the number of rows of each band.
bands :: Image -> [(Int, Int)]
bands image = [(y, min bandRows (imageHeight image - y)) | y <- [0, bandRows .. imageHeight image - 1]]

fromBytes :: Int -> Int -> Int -> B.ByteString -> Image
fromBytes w h channels bytes = Image w h channels $ \y n -> B.take (n * row) (B.drop (y * row) bytes)
  where
    row = w * channels

-- | The image computed once and kept.
held :: Image -> Image
held image = fromBytes (imageWidth image) (imageHeight image) (imageChannels image) whole
  where
    row = imageWidth image * imageChannels image
    -- Filled in place, so that no band is kept once it is copied.
    whole = BI.unsafeCreate (row * imageHeight image) $ \out -> forM_ (bands image) $ \(y, n) ->
      BU.unsafeUseAsCString (imageRows image y n) $ \c -> copyBytes (out `plusPtr` (y * row)) (castPtr c) (n * row)

-- | An image made pixel by pixel. The step also gets the pixel's column and row, and the image's pixel there.
pixelsAt :: Int -> (Int -> Int -> Ptr Word8 -> Ptr Word8 -> IO ()) -> Image -> Image
pixelsAt channels step (Image w h from rows) = Image w h channels $ \y n ->
  BI.unsafeCreate (n * w * channels) $ \out -> BU.unsafeUseAsCString (rows y n) $ \c ->
    let go !i !j
          | j >= n = pure ()
          | i >= w = go 0 (j + 1)
          | otherwise = step i (y + j) (castPtr c `plusPtr` ((j * w + i) * from)) (out `plusPtr` ((j * w + i) * channels)) >> go (i + 1) j
     in go 0 0
{-# INLINE pixelsAt #-}

-- | An image made pixel by pixel. The step reads one pixel at the first pointer and writes one at the second.
pixels :: Int -> (Ptr Word8 -> Ptr Word8 -> IO ()) -> Image -> Image
pixels channels step (Image w h from rows) = Image w h channels $ \y n ->
  BI.unsafeCreate (n * w * channels) $ \out -> BU.unsafeUseAsCString (rows y n) $ \c ->
    let go !k
          | k >= n * w = pure ()
          | otherwise = step (castPtr c `plusPtr` (k * from)) (out `plusPtr` (k * channels)) >> go (k + 1)
     in go 0
{-# INLINE pixels #-}

-- | The same from two images of one size.
pixels2 :: Int -> (Ptr Word8 -> Ptr Word8 -> Ptr Word8 -> IO ()) -> Image -> Image -> Image
pixels2 channels step (Image w h fromA rowsA) (Image _ _ fromB rowsB) = Image w h channels $ \y n ->
  BI.unsafeCreate (n * w * channels) $ \out ->
    BU.unsafeUseAsCString (rowsA y n) $ \a -> BU.unsafeUseAsCString (rowsB y n) $ \b ->
      let go !k
            | k >= n * w = pure ()
            | otherwise = step (castPtr a `plusPtr` (k * fromA)) (castPtr b `plusPtr` (k * fromB)) (out `plusPtr` (k * channels)) >> go (k + 1)
       in go 0
{-# INLINE pixels2 #-}

-- | One channel of an image.
plane :: Int -> Image -> Image
plane c = pixels 1 $ \from to -> (peekByteOff from c :: IO Word8) >>= pokeByteOff to 0

-- | An image laid on a larger one of one colour, its top left pixel at the given column and row.
placed :: (Int, Int) -> [Word8] -> (Int, Int) -> Image -> Image
placed (w, h) ground (x, y) (Image iw ih channels rows) = Image w h channels $ \y0 n ->
  let bare = B.concat (replicate w (B.pack ground))
      left = B.take (x * channels) bare
      right = B.take ((w - x - iw) * channels) bare
      top = max y0 y
      bottom = min (y0 + n) (y + ih)
      inner = rows (top - y) (bottom - top)
      line j = B.concat [left, B.take (iw * channels) (B.drop (j * iw * channels) inner), right]
   in if bottom <= top
        then B.concat (replicate n bare)
        else B.concat (replicate (top - y0) bare ++ map line [0 .. bottom - top - 1] ++ replicate (y0 + n - bottom) bare)

-- | The part of an image of the given size whose top left pixel is at the given column and row.
part :: (Int, Int) -> (Int, Int) -> Image -> Image
part (x, y) (w, h) (Image iw _ channels rows) = Image w h channels $ \y0 n ->
  let taken = rows (y + y0) n in B.concat [B.take (w * channels) (B.drop ((j * iw + x) * channels) taken) | j <- [0 .. n - 1]]

-- | RGBA at another size, by the Catmull-Rom cubic, widened when it shrinks. The colours of clear pixels do not
-- bleed into the edges. `mirrored` turns it left to right.
resample :: Bool -> (Int, Int) -> Image -> Image
resample mirrored (w, h) (Image sw sh _ rows) = Image w h 4 $ \y n ->
  let spans = [taps sh h j | j <- [y .. y + n - 1]]
      top = minimum (map fst spans)
      bottom = maximum [s + length ws | (s, ws) <- spans]
   in BI.unsafeCreate (n * w * 4) $ \out ->
        -- Each source row at the new width first, premultiplied, and then the new rows from those.
        allocaArray (4 * w * (bottom - top)) $ \across -> do
          BU.unsafeUseAsCString (rows top (bottom - top)) $ \c ->
            withTaps columns $ \starts counts weights most ->
              forM_ [0 .. bottom - top - 1] $ \j -> do
                let line = castPtr c `plusPtr` (4 * sw * j) :: Ptr Word8
                    go !i
                      | i >= w = pure ()
                      | otherwise = do
                          s <- peekElemOff starts i
                          k <- peekElemOff counts i
                          let add !t !r !g !b !a
                                | t >= k = do
                                    let at = 4 * (j * w + i)
                                    pokeElemOff across at r
                                    pokeElemOff across (at + 1) g
                                    pokeElemOff across (at + 2) b
                                    pokeElemOff across (at + 3) a
                                | otherwise = do
                                    v <- peekElemOff weights (i * most + t)
                                    let p = 4 * (s + t)
                                    alpha <- byte line (p + 3)
                                    red <- byte line p
                                    green <- byte line (p + 1)
                                    blue <- byte line (p + 2)
                                    let va = v * alpha
                                    add (t + 1) (r + va * red) (g + va * green) (b + va * blue) (a + va)
                          add 0 0 0 0 0
                          go (i + 1)
                go 0
          forM_ (zip [0 ..] spans) $ \(j, (s, ws)) -> withFloats ws $ \weights k -> do
            let go !i
                  | i >= w = pure ()
                  | otherwise = do
                      let add !t !r !g !b !a
                            | t >= k = do
                                let to = out `plusPtr` (4 * (j * w + i)) :: Ptr Word8
                                if a < 0.5
                                  then pokeByteOff to 0 (0 :: Word8) >> pokeByteOff to 1 (0 :: Word8) >> pokeByteOff to 2 (0 :: Word8) >> pokeByteOff to 3 (0 :: Word8)
                                  else pokeByteOff to 0 (toByte (r / a)) >> pokeByteOff to 1 (toByte (g / a)) >> pokeByteOff to 2 (toByte (b / a)) >> pokeByteOff to 3 (toByte a)
                            | otherwise = do
                                v <- peekElemOff weights t
                                let at = 4 * ((s - top + t) * w + i)
                                r' <- peekElemOff across at
                                g' <- peekElemOff across (at + 1)
                                b' <- peekElemOff across (at + 2)
                                a' <- peekElemOff across (at + 3)
                                add (t + 1) (r + v * r') (g + v * g') (b + v * b') (a + v * a')
                      add 0 0 0 0 (0 :: Float)
                      go (i + 1)
            go 0
  where
    columns = (if mirrored then reverse else id) [taps sw w i | i <- [0 .. w - 1]]
    byte :: Ptr Word8 -> Int -> IO Float
    byte p i = fromIntegral <$> (peekByteOff p i :: IO Word8)
    {-# INLINE byte #-}

toByte :: Float -> Word8
toByte v = fromIntegral (max 0 (min 255 (floor (v + 0.5) :: Int)))
{-# INLINE toByte #-}

-- | Which of `from` samples make up sample `i` of `to`, and how much of each.
taps :: Int -> Int -> Int -> (Int, [Float])
taps from to i = (first, map (realToFrac . (/ sum weights)) weights)
  where
    ratio = fromIntegral from / fromIntegral to :: Double
    wide = max 1 ratio
    centre = (fromIntegral i + 0.5) * ratio - 0.5
    first = max 0 (min (from - 1) (ceiling (centre - 2 * wide)))
    final = max first (min (from - 1) (floor (centre + 2 * wide)))
    weights = let ws = [cubic ((fromIntegral k - centre) / wide) | k <- [first .. final]] in if sum ws < 1e-6 then map (const 1) ws else ws
    cubic d
      | t < 1 = 1.5 * t * t * t - 2.5 * t * t + 1
      | t < 2 = -0.5 * t * t * t + 2.5 * t * t - 4 * t + 2
      | otherwise = 0
      where
        t = abs d

-- | Taps as flat arrays: first samples, counts, and `most` weights for each.
withTaps :: [(Int, [Float])] -> (Ptr Int -> Ptr Int -> Ptr Float -> Int -> IO a) -> IO a
withTaps spans use =
  allocaArray n $ \starts -> allocaArray n $ \counts -> allocaArray (n * most) $ \weights -> do
    forM_ (zip [0 ..] spans) $ \(i, (s, ws)) -> do
      pokeElemOff starts i s
      pokeElemOff counts i (length ws)
      forM_ (zip [0 ..] ws) $ \(t, v) -> pokeElemOff weights (i * most + t) v
    use starts counts weights most
  where
    n = length spans
    most = maximum (1 : map (length . snd) spans)

withFloats :: [Float] -> (Ptr Float -> Int -> IO a) -> IO a
withFloats ws use = allocaArray (max 1 (length ws)) $ \p -> forM_ (zip [0 ..] ws) (uncurry (pokeElemOff p)) >> use p (length ws)

-- | Where white goes under an RGBA image: the pixels of at least the given alpha, drawn in by a distance in pixels
-- from every edge, the image's own included. 255 is white, 0 none.
whiteUnder :: Word8 -> Double -> Image -> Image
whiteUnder least inset image@(Image w h _ _) = Image w h 1 $ \y n ->
  let reach = ceiling inset + 1 :: Int
      top = max 0 (y - reach)
      bottom = min h (y + n + reach)
      side = B.replicate reach 0
      wide = w + 2 * reach
      alpha = imageRows (plane 3 image) top (bottom - top)
      row j = B.concat [side, B.map (\a -> if a >= least then 1 else 0) (B.take w (B.drop (j * w) alpha)), side]
      -- Bare rows stand for what lies past the image's top and bottom.
      above = reach - (y - top)
      below = reach - (bottom - y - n)
      cells = B.concat (B.replicate (above * wide) 0 : map row [0 .. bottom - top - 1] ++ [B.replicate (below * wide) 0])
      Mask _ _ kept = shrink inset (Mask wide (n + 2 * reach) cells)
      line j = B.map (* 255) (B.take w (B.drop ((j + reach) * wide + reach) kept))
   in B.concat (map line [0 .. n - 1])

-- | Lines drawn on a page of the given size, as coverage from 0 to 255: runs of points in pixels, y down, and half
-- the lines' width.
strokes :: (Int, Int) -> Double -> [[Point]] -> Image
strokes (w, h) half runs = Image w h 1 $ \y n ->
  let near = [s | s@((_, ay), (_, by)) <- segments, max ay by + reach >= fromIntegral y, min ay by - reach <= fromIntegral (y + n)]
   in BI.unsafeCreate (n * w) $ \out -> do
        fillBytes out 0 (n * w)
        forM_ near $ \((ax, ay), (bx, by)) -> do
          let (dx, dy) = (bx - ax, by - ay)
              l2 = dx * dx + dy * dy
          forM_ [max y (floor (min ay by - reach)) .. min (y + n - 1) (ceiling (max ay by + reach))] $ \j ->
            forM_ [max 0 (floor (min ax bx - reach)) .. min (w - 1) (ceiling (max ax bx + reach))] $ \i -> do
              let (px, py) = (fromIntegral i + 0.5 - ax, fromIntegral j + 0.5 - ay)
                  t = if l2 > 0 then max 0 (min 1 ((px * dx + py * dy) / l2)) else 0
                  (ex, ey) = (px - t * dx, py - t * dy)
                  v = round (255 * max 0 (min 1 (half + 0.5 - sqrt (ex * ex + ey * ey)))) :: Int
                  at = (j - y) * w + i
              old <- peekElemOff out at
              when (fromIntegral v > old) $ pokeElemOff out at (fromIntegral v)
  where
    reach = half + 1
    segments = concatMap (\ps -> zip ps (drop 1 ps)) runs

-- | Whether any pixel of a one-channel image is above 0.
covered :: Image -> Bool
covered image = or [B.any (/= 0) (imageRows image y n) | (y, n) <- bands image]
