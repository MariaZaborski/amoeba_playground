-- | Reading a preset curve at a point, as "Preset" in contract/README.md says.
-- Only + - * / are used, so the TypeScript side gets the same doubles.
module Amoeba.Timeline.Curve
  ( evalCurve
  ) where

import Amoeba.Contract (Curve (..), Ease (..))

-- | The curve's value at @u@: the first value before the first key, the last
-- value at or after the last key, and an eased blend between two keys.
evalCurve :: Curve -> Double -> Double
evalCurve (Curve keys ease) u = case keys of
  (u0, v0) : _ | u <= u0 -> v0
  _ -> go keys
  where
    go ((ua, va) : rest@((ub, vb) : _))
      | u < ub = va + (vb - va) * easeAt ease ((u - ua) / (ub - ua))
      | otherwise = go rest
    go [(_, v)] = v
    go [] = 0 -- a validated curve always has a key

easeAt :: Ease -> Double -> Double
easeAt Linear p = p
easeAt OutQuad p = 1 - (1 - p) * (1 - p)
easeAt OutCubic p = 1 - (1 - p) * (1 - p) * (1 - p)
