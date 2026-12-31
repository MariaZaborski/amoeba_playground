{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Watercolor: the walls the ink stops at, made from the artist's lineart (see
-- docs/superpowers/specs/2026-12-28-watercolor-design.md). The lineart is straight RGBA, top row first. The walls
-- are one byte per simulation cell, in the same row order: 0 lets water through, 255 stops it.
--
-- Three steps:
--
-- 1. Each cell takes the strongest line of the pixels it covers, so a 1 px line survives a smaller grid. Two
--    neighbouring pixels that are too weak alone count when they make a line together ('pairThreshold').
-- 2. Cells with enough line are walls. Gaps of up to two cells between walls are closed (a dilation, then an
--    erosion), once, at 'closeRadius'.
-- 3. The leak value (0 to 1) only weakens walls: the cells that closed a gap fade out by 0.5, and line cells fade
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
  , closeRadius
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, safeInt)
import Amoeba.Plate.Distance (grow, shrink)
import Amoeba.Plate.Grid (Mask (..))
import Control.Monad (forM_, unless, when)
import Data.Aeson (ToJSON (..), object, parseJSON, withObject, (.:), (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int64)
import Data.Text (Text)
import Data.Word (Word8)
import Foreign.Storable (pokeByteOff)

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

-- | A pixel is line when its strength is at least this, out of 255: light grey sketch lines count, paper texture
-- in a scan does not.
lineThreshold :: Int
lineThreshold = 64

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
    line = Mask cw ch (B.map (\s -> if fromIntegral s >= lineThreshold then 1 else 0) strongest)
    closed = shrink closeRadius (grow closeRadius line)
    leak = brLeak r
    walls = BI.unsafeCreate (cw * ch) $ \p -> forM_ [0 .. cw * ch - 1] $ \k -> pokeByteOff p k (wall k)
    wall :: Int -> Word8
    wall k
      | isSet line = level (1 - leak * (1.5 - filled))
      | isSet closed = level (1 - 2 * leak)
      | otherwise = 0
      where
        isSet m = BU.unsafeIndex (maskCells m) k /= 0
        filled = fromIntegral (BU.unsafeIndex mean k) / 255 :: Double
    level :: Double -> Word8
    level x = round (255 * max 0 (min 1 x))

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
