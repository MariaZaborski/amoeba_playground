{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Watercolor: the walls the ink stops at, made from the artist's lineart (see
-- docs/superpowers/specs/2026-12-28-watercolor-design.md). The lineart is straight RGBA, top row first. The walls
-- are one byte per simulation cell, in the same row order: 0 lets water through, 255 stops it.
--
-- Four steps:
--
-- 1. Each cell takes the strongest line of the pixels it covers, so a 1 px line survives a smaller grid. Two
--    neighbouring pixels that are too weak alone count when they make a line together ('pairThreshold').
-- 2. That line is measured against the paper around it ('paperTones'), so that a photo's shadows are no lines. Cells
--    with enough line are walls.
-- 3. Gaps of up to two cells between walls are found by a dilation, then an erosion, at 'closeRadius'. Those cells are
--    not all closed, or hair and hatching would be one solid wall: only where two areas would meet through them, a
--    seam one cell wide is ('seams').
-- 4. The leak value (0 to 1) only weakens walls: the seams fade out by 0.5, and line cells fade
--    by how little of the cell the line fills. So more leak never adds a wall.
module Amoeba.Watercolor.Barrier
  ( Reading (..)
  , BarrierRequest (..)
  , Barrier (..)
  , parseBarrierRequest
  , waterBarrier
  , lineStrength
  , cellOf
  , lineThreshold
  , darkestPaper
  , closeRadius
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, safeInt)
import Amoeba.Plate.Distance (grow, shrink)
import Amoeba.Plate.Grid (Mask (..))
import Control.Monad (forM_, unless, void, when, (>=>))
import Data.Aeson (ToJSON (..), object, parseJSON, withObject, (.:), (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32, Int64)
import Data.Text (Text)
import Data.Word (Word8)
import Foreign.Marshal.Alloc (allocaBytes)
import Foreign.Marshal.Utils (fillBytes)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)

-- | Where the line is read from: alpha, for lineart on a transparent background, or darkness, for lineart on an
-- opaque light background (a scan or a JPEG).
data Reading = ByAlpha | ByLuminance
  deriving (Eq, Show)

data BarrierRequest = BarrierRequest
  { brWidth :: Int -- ^ the lineart, in pixels
  , brHeight :: Int
  , brCellsX :: Int -- ^ the simulation grid, in cells
  , brCellsY :: Int
  , brLeak :: Double -- ^ 0 is a full barrier, 1 is realistic
  , brReading :: Reading
  }
  deriving (Eq, Show)

data Barrier = Barrier
  { barrierWalls :: Int -- ^ cells that stop water completely
  , barrierBytes :: B.ByteString -- ^ one byte per cell, 0 to 255
  }
  deriving (Eq, Show)

instance ToJSON Barrier where
  toJSON b = object ["ok" .= True, "version" .= (1 :: Int), "walls" .= barrierWalls b]

maxSide, maxCellSide :: Int
maxSide = 8192
maxCellSide = 2048

-- | The most lineart pixels a request may carry; 4 bytes each still fit in wasm's 32-bit 'Int'.
maxPixels :: Int64
maxPixels = 40000000

-- | A cell is line from this strength, out of 255, on white or transparent paper: light grey sketch lines count, pale
-- tones do not.
lineThreshold :: Int
lineThreshold = 64

-- | The same on paper that is grey itself, as in a photo: pencil is hardly darker than that.
pencilThreshold :: Double
pencilThreshold = 24

-- | Paper is never taken for darker than this strength, so that large black areas stay lines.
darkestPaper :: Int
darkestPaper = 128

-- | A thin line smoothed by a drawing app lies half on one pixel and half on the next. Two pixels under
-- 'lineThreshold', side by side or one above the other, are line when what they add to the paper reaches this together.
-- The paper is read two pixels away on both sides, the darker of the two, so that shadows and pale tones are no lines.
-- It is lower than 'lineThreshold', since a slanted line touches three pixels in places and two of them hold less of
-- it. A pixel beside one that is line on its own is only that line's smoothed edge.
pairThreshold :: Int
pairThreshold = 56

-- | How far, in cells, walls reach across a gap to close it. 1.5 closes gaps of up to two cells.
closeRadius :: Double
closeRadius = 1.5

-- | Reads a request. The numbers' ranges are 'waterBarrier''s to check, in the order of the contract's table.
parseBarrierRequest :: BL.ByteString -> Either ContractError BarrierRequest
parseBarrierRequest bytes = do
  (version, reading, (width, height), (cellsX, cellsY), leak) <- decodeWith parser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  how <- case reading :: Text of
    "alpha" -> pure ByAlpha
    "luminance" -> pure ByLuminance
    _ -> badValue "reading" "reading must be \"alpha\" or \"luminance\""
  pure (BarrierRequest (narrow width) (narrow height) (narrow cellsX) (narrow cellsY) leak how)
  where
    parser = withObject "BarrierRequest" $ \o ->
      (,,,,)
        <$> explicitParseField safeInt o "version"
        <*> o .: "reading"
        <*> ((,) <$> explicitParseField safeInt o "width" <*> explicitParseField safeInt o "height")
        <*> explicitParseField pair o "cells"
        <*> explicitParseField finiteNumber o "leak"
    pair v = parseJSON v >>= \(x, y) -> (,) <$> safeInt x <*> safeInt y
    -- Out of range stays out of range, and fits wasm's 32-bit 'Int'.
    narrow n = fromIntegral (max 0 (min 1000000 n))

waterBarrier :: BarrierRequest -> B.ByteString -> Either ContractError Barrier
waterBarrier r lineart = do
  let side n = n >= 1 && n <= maxSide
      cellSide n = n >= 1 && n <= maxCellSide
  unless (side (brWidth r) && side (brHeight r)) $ badValue "width" "the lineart's sides must be from 1 to 8192"
  unless (pixels <= maxPixels) $ badValue "width" "the lineart must have at most 40 million pixels"
  unless (cellSide (brCellsX r) && cellSide (brCellsY r)) $ badValue "cells" "the grid's sides must be from 1 to 2048"
  unless (brLeak r >= 0 && brLeak r <= 1) $ badValue "leak" "leak must be from 0 to 1"
  unless (fromIntegral (B.length lineart) == 4 * pixels) $
    badValue "lineart" "the lineart must have width × height RGBA pixels"
  pure (build r lineart)
  where
    pixels = fromIntegral (brWidth r) * fromIntegral (brHeight r) :: Int64

-- | How much line a pixel holds, from 0 to 255. @k@ is the pixel's index, row by row.
lineStrength :: Reading -> B.ByteString -> Int -> Int
lineStrength reading lineart k =
  case reading of
    ByAlpha -> alpha
    ByLuminance ->
      let luminance = (299 * byte 0 + 587 * byte 1 + 114 * byte 2 + 500) `div` 1000
       in ((255 - luminance) * alpha + 127) `div` 255
  where
    byte c = fromIntegral (BU.unsafeIndex lineart (4 * k + c)) :: Int
    alpha = byte 3

-- | The cell a pixel falls in, along one side with @n@ pixels and @m@ cells.
cellOf :: Int -> Int -> Int -> Int
cellOf n m x = fromIntegral ((fromIntegral x * fromIntegral m) `div` (fromIntegral n :: Int64))

-- | The pixels a cell covers along one side: the first, and one past the last. Neighbouring cells may share a
-- pixel, so every pixel is covered by the cell 'cellOf' names, and no line is skipped.
pixelSpan :: Int -> Int -> Int -> (Int, Int)
pixelSpan n m c = (fromIntegral ((c' * n') `div` m'), fromIntegral (((c' + 1) * n' + m' - 1) `div` m'))
  where
    n' = fromIntegral n :: Int64
    m' = fromIntegral m
    c' = fromIntegral c

build :: BarrierRequest -> B.ByteString -> Barrier
build r lineart = Barrier (B.count 255 walls) walls
  where
    cw = brCellsX r
    ch = brCellsY r
    (strongest, mean) = cellLines r lineart
    tones = paperTones r lineart
    -- How dark a cell is as a share of the light its paper gives back.
    share :: B.ByteString -> Int -> Double
    share bytes k = 255 * (fromIntegral (BU.unsafeIndex bytes k) - paper) / (255 - paper)
      where paper = paperAt r tones (k `rem` cw) (k `quot` cw)
    enough = max pencilThreshold (fromIntegral lineThreshold - 2 * fromIntegral (middle tones))
    -- 2 for a cell dark enough alone, 1 for one that needs company: grain in the paper makes lone dark cells.
    -- Paper only makes a cell's share smaller, so a cell that is too light without it needs no look at the paper.
    dark = cellBytes $ \k ->
      let s = share strongest k
       in if fromIntegral (BU.unsafeIndex strongest k) < enough || s < enough then 0 else if s >= fromIntegral lineThreshold then 2 else 1
    line = cellBytes (\k -> if BU.unsafeIndex dark k == 2 || isSet dark k && joined k then 1 else 0)
    joined k = or [isSet dark (j * cw + i) | j <- [y - 1 .. y + 1], i <- [x - 1 .. x + 1], (i, j) /= (x, y), i >= 0, j >= 0, i < cw, j < ch]
      where (y, x) = k `divMod` cw
    closed = maskCells (shrink closeRadius (grow closeRadius (Mask cw ch line)))
    seam = seams cw ch line closed
    leak = brLeak r
    walls = cellBytes wall
    wall k
      | isSet line k = level (1 - leak * (1.5 - max 0 (share mean k) / 255))
      | isSet seam k = level (1 - 2 * leak)
      | otherwise = 0
    isSet m k = BU.unsafeIndex m k /= 0
    cellBytes f = BI.unsafeCreate (cw * ch) $ \p -> forM_ [0 .. cw * ch - 1] $ \k -> pokeByteOff p k (f k :: Word8)
    level :: Double -> Word8
    level x = round (255 * max 0 (min 1 x))

-- | The side, in pixels, of the blocks the paper's tone is read in: about 64 along the lineart's shorter side.
blockSide :: BarrierRequest -> Int
blockSide r = max 16 (min (brWidth r) (brHeight r) `div` 64)

-- | How many blocks cover a side of @n@ pixels.
blocksAlong :: BarrierRequest -> Int -> Int
blocksAlong r n = (n + blockSide r - 1) `quot` blockSide r

-- | The strength of the bare paper in each block. Most of a block is paper, so its median is the paper's strength;
-- where a drawing covers a block, the lightest of the blocks around it is.
paperTones :: BarrierRequest -> B.ByteString -> B.ByteString
paperTones r lineart = blocks lightest
  where
    w = brWidth r
    h = brHeight r
    side = blockSide r
    across = blocksAlong r w
    down = blocksAlong r h
    apart = max 1 (side `div` 8)
    medians = blocks (\i j -> middle (bytesOf (samples w i) (samples h j) (sample i j)))
    samples n k = (min side (n - k * side) + apart - 1) `quot` apart
    sample i j x y = fromIntegral (lineStrength (brReading r) lineart ((j * side + y * apart) * w + i * side + x * apart))
    lightest i j =
      minimum (fromIntegral darkestPaper : [B.index medians (b * across + a) | b <- [max 0 (j - 1) .. min (down - 1) (j + 1)], a <- [max 0 (i - 1) .. min (across - 1) (i + 1)]])
    blocks = bytesOf across down
    bytesOf :: Int -> Int -> (Int -> Int -> Word8) -> B.ByteString
    bytesOf m n f = BI.unsafeCreate (m * n) $ \p ->
      forM_ [0 .. n - 1] $ \y -> forM_ [0 .. m - 1] $ \x -> pokeByteOff p (y * m + x) (f x y)
    {-# INLINE bytesOf #-}

-- | The median.
middle :: B.ByteString -> Word8
middle values = B.index (B.sort values) (B.length values `div` 2)

-- | The paper's strength at a cell, blended between the middles of the blocks around it.
paperAt :: BarrierRequest -> B.ByteString -> Int -> Int -> Double
paperAt r tones cx cy = blend fy (blend fx (at i j) (at (i + 1) j)) (blend fx (at i (j + 1)) (at (i + 1) (j + 1)))
  where
    !across = blocksAlong r (brWidth r)
    !down = blocksAlong r (brHeight r)
    !px = place (brWidth r) (brCellsX r) across cx
    !py = place (brHeight r) (brCellsY r) down cy
    !i = truncate px :: Int
    !j = truncate py :: Int
    !fx = px - fromIntegral i
    !fy = py - fromIntegral j
    at a b = fromIntegral (BU.unsafeIndex tones (min (down - 1) b * across + min (across - 1) a)) :: Double
    blend f a b = a + f * (b - a) :: Double
    -- Where a cell's middle lies, counted in blocks from the middle of the first, along a side with @n@ pixels.
    place :: Int -> Int -> Int -> Int -> Double
    place n m count c = max 0 (min (fromIntegral (count - 1)) ((fromIntegral c + 0.5) * fromIntegral n / fromIntegral m / fromIntegral (blockSide r) - 0.5))

-- | Where water would pass between two areas through cells that 'closeRadius' closes: 1 for the cells of a seam that
-- keeps them apart. Each area spreads into those cells, all at the same pace, and a cell where one would touch another
-- is seam. An area is what is joined, side to side, without the closed cells.
seams :: Int -> Int -> B.ByteString -> B.ByteString -> B.ByteString
seams w h line closed = BI.unsafeCreate n $ \seam ->
  allocaBytes (4 * n) $ \areas -> allocaBytes (4 * n) $ \queue -> do
    fillBytes seam 0 n
    fillBytes areas 0 (4 * n)
    let areaOf k = peekElemOff areas k :: IO Int32
        join :: Int32 -> Int -> Int -> IO Int
        join area k end = end + 1 <$ (pokeElemOff areas k area >> pokeElemOff queue end (fromIntegral k :: Int32))
        -- From the queue's place @start@ until it is empty, offers each cell's neighbours, with its area, to @visit@,
        -- which may put them at the queue's end.
        spread :: (Int32 -> Int -> Int -> IO Int) -> Int -> Int -> IO Int
        spread visit = go
          where
            go !start !end
              | start >= end = pure end
              | otherwise = do
                  k <- fromIntegral <$> peekElemOff queue start
                  area <- areaOf k
                  beside k (visit area) end >>= go (start + 1)
        {-# INLINE spread #-}
        flood area k end = do
          known <- areaOf k
          if known /= 0 || isSet closed k then pure end else join area k end
        number :: Int32 -> Int -> Int -> IO Int
        number !area !end !k
          | k >= n = pure end
          | otherwise = do
              next <- flood area k end
              if next == end then number area end (k + 1) else spread flood end next >>= \after -> number (area + 1) after (k + 1)
        meet area k end
          | isSet line k = pure end
          | otherwise = do
              known <- areaOf k
              shut <- peekByteOff seam k :: IO Word8
              if known /= 0 || shut /= 0
                then pure end
                else do
                  others <- beside k (\m found -> (\a -> if a /= 0 && a /= area then found + 1 else found) <$> areaOf m) 0
                  if others > 0 then end <$ pokeByteOff seam k (1 :: Word8) else join area k end
    void (number 1 0 0 >>= spread meet 0)
  where
    n = w * h
    isSet m k = BU.unsafeIndex m k /= 0
    -- Passes a count through the cells above, left, right and below.
    beside :: Int -> (Int -> Int -> IO Int) -> Int -> IO Int
    beside k f = given (k >= w) (k - w) >=> given (x > 0) (k - 1) >=> given (x < w - 1) (k + 1) >=> given (k < n - w) (k + w)
      where
        x = k `rem` w
        given inside m count = if inside then f m count else pure count
    {-# INLINE beside #-}

-- | For every cell, the strongest and the mean line of the pixels it covers, one byte per cell each.
cellLines :: BarrierRequest -> B.ByteString -> (B.ByteString, B.ByteString)
cellLines r lineart = (B.take n both, B.drop n both)
  where
    w = brWidth r
    h = brHeight r
    cw = brCellsX r
    ch = brCellsY r
    n = cw * ch
    strength x y = lineStrength (brReading r) lineart (y * w + x)
    -- Whether a pixel under the threshold is half of a line, the stronger half. The paper right behind it comes first,
    -- since on plain paper that one reading settles it. Outside the picture is no line and no paper.
    shared :: Int -> Int -> Int -> Bool
    shared x y s = 2 * s >= pairThreshold && (half 1 0 || half (-1) 0 || half 0 1 || half 0 (-1)) && alone
      where
        near i j = if i >= 0 && j >= 0 && i < w && j < h then strength i j else -1
        half dx dy = stands behind && stands beyond && max behind beyond >= 0 && other >= 0 && s + other - 2 * max behind beyond >= pairThreshold
          where
            behind = near (x - 2 * dx) (y - 2 * dy)
            beyond = near (x + 3 * dx) (y + 3 * dy)
            other = near (x + dx) (y + dy)
        stands paper = 2 * (s - paper) >= pairThreshold
        alone = near (x - 1) y < lineThreshold && near (x + 1) y < lineThreshold && near x (y - 1) < lineThreshold && near x (y + 1) < lineThreshold
    both = BI.unsafeCreate (2 * n) $ \p ->
      forM_ [0 .. ch - 1] $ \cy -> do
        let (y0, y1) = pixelSpan h ch cy
        forM_ [0 .. cw - 1] $ \cx -> do
          let (x0, x1) = pixelSpan w cw cx
              -- Walks the cell's pixels row by row, keeping the strongest line and the sum.
              go :: Int -> Int64 -> Int -> Int -> (Int, Int64)
              go !best !total !y !x
                | y >= y1 = (best, total)
                | x >= x1 = go best total (y + 1) x0
                | otherwise =
                    let s = strength x y
                        line = if s < lineThreshold && best < lineThreshold && shared x y s then lineThreshold else s
                     in go (max best line) (total + fromIntegral s) y (x + 1)
              (top, sumHere) = go 0 0 y0 x0
              count = fromIntegral ((y1 - y0) * (x1 - x0)) :: Int64
              k = cy * cw + cx
          pokeByteOff p k (fromIntegral top :: Word8)
          pokeByteOff p (n + k) (fromIntegral ((sumHere + count `div` 2) `div` count) :: Word8)
