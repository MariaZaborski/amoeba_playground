{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Living Tachie: how freely each place of the drawing sways ("Tachie" in contract/README.md). The artist paints
-- over hair and cloth; each painted piece hangs from its top, so its root stays put and its tip moves the most, and
-- everything next to it that was not painted, a face for one, does not move at all.
module Amoeba.Tachie.Sway
  ( swayWeights
  , softness
  ) where

import Amoeba.Contract (ContractError)
import Amoeba.Contract.Validate (badValue)
import Amoeba.Plate.Distance (grow, nearest, nearestCell, squaredDistance)
import Amoeba.Plate.Grid (Mask (..), partAt, parts)
import Amoeba.Tachie.Diff (DiffRequest (..))
import Control.Monad (forM_)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import qualified Data.IntMap.Strict as IM
import Data.Word (Word8)
import Foreign.Storable (pokeByteOff)

-- | Over how many pixels the weight fades towards what does not sway.
softness :: DiffRequest -> Double
softness (DiffRequest w h) = max 2 (fromIntegral (max w h) / 45)

-- | One byte per pixel, 255 where the drawing sways most, from two pictures of one byte per pixel, top row first:
-- what is painted (128 and more) and the drawing's alpha.
swayWeights :: DiffRequest -> B.ByteString -> B.ByteString -> Either ContractError B.ByteString
swayWeights r@(DiffRequest w h) painted alpha
  | B.length painted /= w * h = badValue "painted" "painted must have width × height bytes"
  | B.length alpha /= w * h = badValue "alpha" "alpha must have width × height bytes"
  | B.all (== 0) (maskCells swaying) = Right (B.replicate (w * h) 0)
  | otherwise = Right (cells weigh)
  where
    drawn k = BU.unsafeIndex alpha k >= 8
    swaying = Mask w h (cells (\k -> if BU.unsafeIndex painted k >= 128 && drawn k then 1 else 0))
    still = Mask w h (cells (\k -> if drawn k && BU.unsafeIndex (maskCells swaying) k == 0 then 1 else 0))
    pieces = parts (grow (softness r / 4) swaying)
    -- The first and last row of every piece.
    rows = foldl' note IM.empty [0 .. w * h - 1]
    note !m k
      | BU.unsafeIndex (maskCells swaying) k == 0 = m
      | otherwise = let y = k `quot` w in IM.insertWith (\_ (a, _) -> (a, y)) (partAt pieces k) (y, y) m
    toSwaying = nearest swaying
    toStill = nearest still
    alone = B.all (== 0) (maskCells still)
    weigh k
      | BU.unsafeIndex (maskCells still) k /= 0 = 0
      | otherwise =
          let (y, x) = k `quotRem` w
              fade d = let t = max 0 (min 1 (sqrt (fromIntegral d) / softness r)) in t * t * (3 - 2 * t) :: Double
              root = nearestCell toSwaying k
              (top, bottom) = IM.findWithDefault (0, 0) (partAt pieces root) rows
              hang = fromIntegral (root `quot` w - top) / fromIntegral (max 1 (bottom - top)) :: Double
              near = 1 - fade (squaredDistance toSwaying x y)
              apart = if alone then 1 else fade (squaredDistance toStill x y)
           in round (255 * hang * near * apart)
    cells :: (Int -> Word8) -> B.ByteString
    cells f = BI.unsafeCreate (w * h) $ \p -> forM_ [0 .. w * h - 1] $ \k -> pokeByteOff p k (f k)
    {-# INLINE cells #-}
