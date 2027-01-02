{-# LANGUAGE OverloadedStrings #-}

-- | Runs: drops that break away from deep water on a tilted board and leave a film of paint on their way. A recording
-- holds where each one starts; its way follows from there. The page moves them alike (sim/runs.ts), and
-- contract/README.md says how, under "Runs". Lengths and volumes are in cells of a grid of scale 1, and in a 'Trace' in
-- cells of the painting's grid.
module Amoeba.Watercolor.Runs
  ( RunParameters (..)
  , Start (..)
  , Run (..)
  , Trace (..)
  , slopeOf
  , startRun
  , moveRuns
  ) where

import Amoeba.Hash (hash32, unit)
import Data.Aeson (FromJSON (..), withObject, (.:))
import Data.Word (Word32)

data RunParameters = RunParameters
  { rpGentlest, rpEnd, rpRound, rpWidest, rpSpeed, rpFastest, rpFilm, rpLeaves :: Double
  , rpVolume, rpFeed :: (Double, Double)
  , rpDraw, rpYield, rpShallow, rpFarthest, rpFullest :: Double
  }
  deriving (Eq, Show)

instance FromJSON RunParameters where
  parseJSON = withObject "Runs" $ \o ->
    RunParameters
      <$> o .: "gentlest" <*> o .: "end" <*> o .: "round" <*> o .: "widest" <*> o .: "speed" <*> o .: "fastest" <*> o .: "film" <*> o .: "leaves"
      <*> o .: "volume" <*> o .: "feed"
      <*> o .: "draw" <*> o .: "yield" <*> o .: "shallow" <*> o .: "farthest" <*> o .: "fullest"

-- | Where a run breaks away: from water how deep, with which paint (K and S for red, green and blue, and the grain).
data Start = Start {stAt :: (Double, Double), stDepth :: Double, stInk :: [Double], stSeed :: Word32}
  deriving (Eq, Show)

data Run = Run
  { ruAt, ruSpring :: (Double, Double)
  , ruDepth, ruFeed, ruVolume :: Double
  , ruInk :: [Double]
  , ruPace, ruSway :: Double
  }
  deriving (Eq, Show)

-- | What one step of a run does to the sheet.
data Trace = Trace
  { trFrom, trTo :: (Double, Double)
  , trRadius, trLeaves, trDraws :: Double
  , trSpring :: (Double, Double)
  , trFeed :: Double
  , trInk :: [Double]
  }
  deriving (Eq, Show)

-- | The sine of a tilt in degrees, and which way is down.
slopeOf :: (Double, Double) -> (Double, (Double, Double))
slopeOf (x, y)
  | angle > 0 = (sin (angle * pi / 180), (x / angle, y / angle))
  | otherwise = (0, (0, 0))
  where angle = sqrt (x * x + y * y)

radiusOf :: RunParameters -> Double -> Double
radiusOf p volume = min (rpWidest p) (sqrt (volume / rpRound p))

wave :: Double -> Double
wave t = sin t + 0.6 * sin (2.3 * t + 1.1) + 0.4 * sin (5.1 * t + 2)

startRun :: RunParameters -> Double -> Start -> Run
startRun p scale s = Run here here (stDepth s) (between (rpFeed p) (random 0)) (between (rpVolume p) (random 1)) (stInk s) (0.7 + 0.6 * random 2) (99 * random 3)
  where
    random k = unit (hash32 (stSeed s) k 0 0)
    between (lo, hi) t = lo + t * (hi - lo)
    here = (fst (stAt s) / scale, snd (stAt s) / scale)

-- | How open the cells are on the straight way from one to another, the first one left out.
passing :: (Int -> Int -> Double) -> (Double, Double) -> (Double, Double) -> Double
passing wall (ax, ay) (bx, by) = go 1 x0 y0 1
  where
    (x0, y0) = (floor ax, floor ay) :: (Int, Int)
    (dx, dy) = (floor bx - x0, floor by - y0)
    far = max (abs dx) (abs dy)
    along d i = signum d * ((2 * abs d * i + far) `div` (2 * far))
    go i x y least
      | i > far = least
      | otherwise =
          let (nx, ny) = (x0 + along dx i, y0 + along dy i)
              corner = if nx /= x && ny /= y then 1 - min (wall nx y) (wall x ny) else 1
           in go (i + 1) nx ny (minimum [least, corner, 1 - wall nx ny])

-- | One step of every run, on a board tilted to the right and down by so many degrees. The wall of a cell is from 0 to 1,
-- and 0 outside the grid, whose size is the last argument but one.
moveRuns :: RunParameters -> Double -> (Double, Double) -> (Int -> Int -> Double) -> (Int, Int) -> [Run] -> ([Run], [Trace])
moveRuns p scale tilt wall (w, h) before = ([r | (Just r, _) <- moved], map snd moved)
  where
    (sine, (downX, downY)) = slopeOf tilt
    time = 1 / scale
    moved = map move (joined p before)
    grid (x, y) = (x * scale, y * scale)
    move run = (if over then Nothing else Just run {ruAt = to, ruDepth = ruDepth run - 0.5 * drawn, ruVolume = volume}, trace)
      where
        gone = apart (ruAt run) (ruSpring run)
        feeding = ruDepth run > rpShallow p && gone < rpFarthest p && ruVolume run < rpFullest p
        drawn = if feeding then rpDraw p * time * ruDepth run else 0
        radius = radiusOf p (ruVolume run)
        go = time * min (rpFastest p) (rpSpeed p * sine * (radius / 9) ^ (2 :: Int) * ruPace run * max 0.12 (0.75 + 0.45 * wave (1.7 * ruSway run + gone / 21)))
        side = 0.2 * go * wave (ruSway run + gone / 28)
        ahead = (fst (ruAt run) + downX * go - downY * side, snd (ruAt run) + downY * go + downX * side)
        open = passing wall (grid (ruAt run)) (grid ahead)
        to = if open == 0 then ruAt run else ahead
        volume = (ruVolume run + rpYield p * ruFeed run ^ (2 :: Int) * drawn - 1.15 * rpFilm p * radius * go - 0.015 * time) * open
        off v n = v < -radius * scale || v > fromIntegral n + radius * scale
        over = volume < rpEnd p || off (fst (grid to)) w || off (snd (grid to)) h || sine < rpGentlest p / 2
        trace = Trace (grid (ruAt run)) (grid to) (radius * scale) (if over then rpLeaves p else 0) (if feeding then rpDraw p * time else 0) (grid (ruSpring run)) (ruFeed run * scale) (ruInk run)

apart :: (Double, Double) -> (Double, Double) -> Double
apart (ax, ay) (bx, by) = sqrt ((ax - bx) * (ax - bx) + (ay - by) * (ay - by))

-- | Runs that touch become one, in the place of the first.
joined :: RunParameters -> [Run] -> [Run]
joined p = foldl' add []
  where
    add runs run = case break (touches run) runs of
      (others, first : rest) -> others ++ one first run : rest
      _ -> runs ++ [run]
    touches a b = apart (ruAt a) (ruAt b) < 0.8 * (radiusOf p (ruVolume a) + radiusOf p (ruVolume b))
    one a b = a {ruVolume = volume, ruInk = zipWith (\x y -> (x * ruVolume a + y * ruVolume b) / volume) (ruInk a) (ruInk b)}
      where volume = ruVolume a + ruVolume b
