-- | The timeline call of Contract v1: evaluation, then the flash limit.
module Amoeba.Timeline
  ( evaluate
  ) where

import Amoeba.Contract (FrameParams, Preset, Request (..), Result (..))
import Amoeba.Timeline.Eval (RawFrame (..), evaluateRaw)
import Amoeba.Timeline.Flash (limitFlashes)

-- | Frames for a validated request. Intense mode skips the flash limit.
evaluate :: [Preset] -> Request -> Result
evaluate presets request
  | reqIntense request = ResultOk (map rawParams raw) []
  | otherwise = uncurry ResultOk (limited raw)
  where
    raw = evaluateRaw presets request
    limited :: [RawFrame] -> ([FrameParams], [Int])
    limited = limitFlashes (reqFrameTimes request) (reqDuration request)
