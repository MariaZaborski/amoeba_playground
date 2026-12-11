-- | The flash limit ("Flash limit" in contract/README.md): at most 3 flashes
-- in any one-second window, with the output repeating forever (WCAG 2.3.1).
module Amoeba.Timeline.Flash
  ( limitFlashes
  , maxFlashesPerSecond
  ) where

import Amoeba.Contract (FlashStyle (..), FrameParams (..))
import Amoeba.Timeline.Eval (RawFrame (..))
import Data.Int (Int64)
import Data.List (sort)
import qualified Data.Map.Strict as Map
import Data.Maybe (mapMaybe)
import qualified Data.Set as Set

secondUs :: Int64
secondUs = 1000000

-- | Frame times, duration and raw frames give the final frames and the
-- sorted, distinct indices of the impacts whose flashes were cleared.
--
-- Runs are visited in order of onset. A run is kept if the kept onsets plus
-- its own still obey the rule; otherwise every frame of it becomes 'FlashNone'.
limitFlashes :: [Int64] -> Int64 -> [RawFrame] -> ([FrameParams], [Int])
limitFlashes times duration raw = (frames, Set.toAscList limited)
  where
    styles = map (frameFlash . rawParams) raw
    (_, cleared) = foldl visit ([], Set.empty) (runs styles)

    visit (kept, clearedSoFar) (onset, members)
      | violates duration (onsetTime : kept) = (kept, foldr Set.insert clearedSoFar members)
      | otherwise = (onsetTime : kept, clearedSoFar)
      where
        onsetTime = times !! onset

    frames =
      [ if Set.member i cleared then params {frameFlash = FlashNone, frameImpact = -1} else params
      | (i, RawFrame params _) <- zip [0 ..] raw
      ]
    limited = Set.fromList (mapMaybe rawOwner [f | (i, f) <- zip [0 ..] raw, Set.member i cleared])

-- | The runs of a loop, in order of onset: each is its first frame and all of
-- its frames. A run that covers every frame has no onset and is not listed.
runs :: [FlashStyle] -> [(Int, [Int])]
runs styles =
  [ (i, i : takeWhile (\j -> styleAt j == s) [(i + d) `mod` n | d <- [1 .. n - 1]])
  | i <- [0 .. n - 1]
  , let s = styleAt i
  , s /= FlashNone
  , s /= styleAt ((i - 1) `mod` n)
  ]
  where
    n = length styles
    table = Map.fromList (zip [0 ..] styles)
    styleAt j = Map.findWithDefault FlashNone j table

-- | True if four consecutive onsets, over four repeats of the loop, fall
-- within less than one second.
violates :: Int64 -> [Int64] -> Bool
violates duration onsets = any tooClose (zip repeated (drop 3 repeated))
  where
    repeated = sort [o + m * duration | o <- onsets, m <- [0 .. 3]]
    tooClose (first, fourth) = fourth - first < secondUs

-- | The judge, written the slow and obvious way and independent of
-- 'limitFlashes': the most onsets in any half-open second that starts at an
-- onset, with the loop repeated enough times to cover that second.
maxFlashesPerSecond :: [Int64] -> Int64 -> [FlashStyle] -> Int
maxFlashesPerSecond times duration styles =
  maximum (0 : [length [x | x <- repeated, x >= o, x < o + secondUs] | o <- onsets])
  where
    -- Each frame paired with the one before it around the loop.
    previous = last styles : styles
    onsets = [t | (t, s, before) <- zip3 times styles previous, s /= FlashNone, s /= before]
    periods = ceiling (fromIntegral secondUs / fromIntegral duration :: Double) + 1 :: Int64
    repeated = [o + m * duration | m <- [0 .. periods - 1], o <- onsets]
