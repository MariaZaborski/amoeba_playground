-- | The timeline call of Contract v1: the output frames (holds included),
-- evaluation on the output timeline, then the flash limit.
module Amoeba.Timeline
  ( evaluate
  , outputFrames
  ) where

import Amoeba.Contract
import Amoeba.Timeline.Eval (RawFrame (..), evaluateRaw, framePointAt)
import Amoeba.Timeline.Flash (limitFlashes)
import Data.Int (Int64)
import Data.List (mapAccumL)
import qualified Data.Map.Strict as Map

-- | Frames for a validated request. Intense mode skips the flash limit.
--
-- Impacts are evaluated on the output timeline, so effects keep running while
-- a held picture stays on screen.
evaluate :: [Preset] -> Request -> Result
evaluate presets request
  | reqIntense request = ResultOk (finish (map rawParams raw)) []
  | otherwise = let (frames, limited) = limitFlashes outTimes outDuration raw in ResultOk (finish frames) limited
  where
    (out, outDuration) = outputFrames request
    outTimes = map fst out
    moved t = t + shiftBefore request t
    -- Path keys are source times after the impact, so they move like it:
    -- a hold between the impact and a key makes that key come later.
    expanded =
      request
        { reqFrameTimes = outTimes
        , reqDuration = outDuration
        , reqImpacts =
            [ imp
                { impAt = moved (impAt imp)
                , impPath = [(moved (impAt imp + after) - moved (impAt imp), p) | (after, p) <- impPath imp]
                }
            | imp <- reqImpacts request
            ]
        , reqHolds = []
        }
    raw = evaluateRaw presets expanded
    -- The flash limit may clear a frame's flash, which changes the impact
    -- its point comes from, so the point is taken again after it.
    finish = zipWith (\(_, s) f -> f {frameSource = s, framePoint = framePointAt expanded (frameTimeUs f) (frameImpact f)}) out

-- | The output frames as (output time, source index), and the output
-- duration. Every source frame appears once; a held frame is then repeated
-- @max 1 (round (duration / d))@ more times, each @d@ long, where @d@ is that
-- frame's own length; every later frame moves by the time added.
outputFrames :: Request -> ([(Int64, Int)], Int64)
outputFrames request = (concat frames, reqDuration request + sum (Map.elems added))
  where
    times = reqFrameTimes request
    lengths = zipWith (-) (drop 1 times ++ [reqDuration request]) times
    added = holdsAdded request
    (_, frames) = mapAccumL step 0 (zip3 [0 ..] times lengths)
    step shift (i, t, d) =
      let extra = Map.findWithDefault 0 t added
          repeats = if d > 0 then extra `div` d else 0
      in (shift + extra, [(t + shift + j * d, i) | j <- [0 .. repeats]])

-- | Time added by each hold, keyed by its frame time: whole repeats of that
-- frame's own length.
holdsAdded :: Request -> Map.Map Int64 Int64
holdsAdded request = Map.fromList [(holdAt h, repeats h * lengthAt (holdAt h)) | h <- reqHolds request]
  where
    times = reqFrameTimes request
    lengthOf = Map.fromList (zip times (zipWith (-) (drop 1 times ++ [reqDuration request]) times))
    lengthAt t = Map.findWithDefault 0 t lengthOf
    repeats h =
      let d = lengthAt (holdAt h)
      in if d <= 0 then 0 else max 1 ((holdDuration h + d `div` 2) `div` d)

-- | The output time added by holds on frames before source time @t@.
shiftBefore :: Request -> Int64 -> Int64
shiftBefore request t = sum [v | (at, v) <- Map.toList (holdsAdded request), at < t]
