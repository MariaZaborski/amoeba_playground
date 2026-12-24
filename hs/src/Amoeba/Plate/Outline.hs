{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | The zero line of a field as a loop of points, in cells: a cell's centre is at its column and row plus a half.
module Amoeba.Plate.Outline
  ( Point
  , outline
  , along
  ) where

import Amoeba.Plate.Grid (Field (..), fieldAt)
import qualified Data.IntMap.Strict as IM
import Data.List (maximumBy)
import Data.Ord (comparing)

type Point = (Double, Double)

-- | The loop around the field's negative cells, counterclockwise, by marching squares. When there are several,
-- the one with the largest area. Empty when no cell is negative.
outline :: Field -> [Point]
outline field = case map (map crossing) (loops (segments field)) of
  [] -> []
  found -> maximumBy (comparing area) found
  where
    w = fieldWidth field
    -- Edges are numbered by the cell they start from: twice its index for the edge to the right, one more for
    -- the edge up. The point stays off the corners, so that no two edges share one.
    crossing e = if up then (x, y + t) else (x + t, y)
      where
        (k, up) = (e `quot` 2, odd e)
        (j, i) = k `quotRem` w
        (x, y) = (fromIntegral i + 0.5, fromIntegral j + 0.5)
        a = fieldAt field i j
        b = if up then fieldAt field i (j + 1) else fieldAt field (i + 1) j
        t = max 0.02 (min 0.98 (a / (a - b)))

area :: [Point] -> Double
area ps = sum (zipWith (\(ax, ay) (bx, by) -> ax * by - bx * ay) ps (drop 1 ps ++ take 1 ps))

-- | One directed segment per crossed pair of edges of every square between four cells, inside on its left: from
-- the edge it starts at to the edge it ends at.
segments :: Field -> IM.IntMap Int
segments field = IM.fromList (rows 0)
  where
    w = fieldWidth field
    h = fieldHeight field
    rows !j
      | j >= h - 1 = []
      | otherwise = squares j 0
    squares !j !i
      | i >= w - 1 = rows (j + 1)
      | otherwise = case (a < 0, b < 0, c < 0, d < 0) of
          (False, False, False, False) -> rest
          (True, True, True, True) -> rest
          (True, False, False, False) -> (bottom, left) : rest
          (False, True, False, False) -> (right, bottom) : rest
          (False, False, True, False) -> (top, right) : rest
          (False, False, False, True) -> (left, top) : rest
          (True, True, False, False) -> (right, left) : rest
          (False, True, True, False) -> (top, bottom) : rest
          (False, False, True, True) -> (left, right) : rest
          (True, False, False, True) -> (bottom, top) : rest
          (False, True, True, True) -> (left, bottom) : rest
          (True, False, True, True) -> (bottom, right) : rest
          (True, True, False, True) -> (right, top) : rest
          (True, True, True, False) -> (top, left) : rest
          (True, False, True, False)
            | middle -> (bottom, right) : (top, left) : rest
            | otherwise -> (bottom, left) : (top, right) : rest
          (False, True, False, True)
            | middle -> (left, bottom) : (right, top) : rest
            | otherwise -> (right, bottom) : (left, top) : rest
      where
        -- Corners counterclockwise from the lower left.
        a = fieldAt field i j
        b = fieldAt field (i + 1) j
        c = fieldAt field (i + 1) (j + 1)
        d = fieldAt field i (j + 1)
        middle = a + b + c + d < 0
        rest = squares j (i + 1)
        k = j * w + i
        bottom = 2 * k
        left = 2 * k + 1
        right = 2 * (k + 1) + 1
        top = 2 * (k + w)

-- | The edges of each loop, in order.
loops :: IM.IntMap Int -> [[Int]]
loops next = case IM.minViewWithKey next of
  Nothing -> []
  Just ((first, second), rest) -> go [first] second rest
  where
    go seen e rest = case IM.lookup e rest of
      Just e' -> go (e : seen) e' (IM.delete e rest)
      Nothing -> reverse seen : loops rest

-- | The point at a fraction of a loop's length, from its first point.
along :: Double -> [Point] -> Point
along _ [] = (0, 0)
along fraction ps@(first : others) = go (fraction * sum (map size edges)) edges
  where
    edges = zip ps (others ++ [first])
    size ((ax, ay), (bx, by)) = sqrt ((bx - ax) * (bx - ax) + (by - ay) * (by - ay))
    go _ [] = first
    go left (e@((ax, ay), (bx, by)) : rest)
      | left > s = go (left - s) rest
      | otherwise = let t = left / s in (ax + (bx - ax) * t, ay + (by - ay) * t)
      where
        s = size e
