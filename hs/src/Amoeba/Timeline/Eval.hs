-- | The per-frame evaluation of a request, before the flash limit
-- ("Evaluation" in contract/README.md).
module Amoeba.Timeline.Eval
  ( RawFrame (..)
  , evaluateRaw
  , pointAt
  , framePointAt
  ) where

import Amoeba.Contract
import Amoeba.Hash (hash32, signed)
import Amoeba.Timeline.Curve (evalCurve)
import Data.Int (Int64)
import Data.List (findIndex)
import Data.Maybe (fromMaybe, listToMaybe)
import qualified Data.Map.Strict as Map

-- | A frame before the flash limit, with the impact that owns its flash.
data RawFrame = RawFrame
  { rawParams :: FrameParams
  , rawOwner :: Maybe Int
  }
  deriving (Eq, Show)

-- | One frame per frame time, with every impact combined. The request is
-- already validated, and each impact carries its own preset, so the preset
-- list is not needed here; it stays in the signature the plan fixed.
evaluateRaw :: [Preset] -> Request -> [RawFrame]
evaluateRaw _ request = zipWith frameAt [0 ..] (reqFrameTimes request)
  where
    impacts = zip [0 ..] (reqImpacts request)
    flashes = flashClaims request

    frameAt :: Int -> Int64 -> RawFrame
    frameAt i t = RawFrame (FrameParams flash impact lines' smear shake zoom point i t) owner
      where
        -- The impacts active on this frame, in list order, with their u.
        active = [(k, imp, u) | (k, imp) <- impacts, Just u <- [progress request imp t]]
        lines' = combineLines request i t active
        smear = combineSmear request t active
        impact = fromMaybe (-1) owner
        point = framePointAt request t impact
        shake = foldl (addShake request i) (0, 0) active
        zoom = foldl (\z (_, imp, u) -> z * zoomFactor imp u) 1 active
        (flash, owner) = case Map.lookup i flashes of
          Just (style, k) -> (style, Just k)
          Nothing -> (FlashNone, Nothing)

-- | Where frame time @t@ falls inside an impact, as u in [0, 1), or Nothing
-- when the impact is not active on that frame.
progress :: Request -> Impact -> Int64 -> Maybe Double
progress request imp t
  | dt >= 0 && fromIntegral dt < span' = Just (fromIntegral dt / span')
  | otherwise = Nothing
  where
    dt = sinceImpact request imp t
    span' = spanUs imp

-- | Microseconds from the impact's start to frame time @t@: around the loop
-- (never negative) when the request loops, negative before it otherwise.
sinceImpact :: Request -> Impact -> Int64 -> Int64
sinceImpact request imp t
  | reqLoops request = (t - impAt imp) `mod` reqDuration request
  | otherwise = t - impAt imp

-- | Where an impact's point is at frame time @t@. The impact's own center is
-- the key at 0, then come the keys of its path. Before the first key the
-- point is the center; after the last it stays on the last key.
pointAt :: Request -> Impact -> Int64 -> (Double, Double)
pointAt request imp t = go Nothing ((0, impCenter imp) : impPath imp)
  where
    dt = sinceImpact request imp t
    go _ [] = impCenter imp -- not reached: the list starts with the center
    go _ [(_, p)] = p
    go before ((t1, p1) : rest@((t2, p2) : after))
      | dt <= t1 = p1
      | dt < t2 = if impSmooth imp then catmullRom p0 p1 p2 p3 s else lerp p1 p2 s
      | otherwise = go (Just p1) rest
      where
        s = fromIntegral (dt - t1) / fromIntegral (t2 - t1)
        -- The keys either side of the segment; at the ends, the end itself.
        p0 = fromMaybe p1 before
        p3 = maybe p2 snd (listToMaybe after)

-- | A straight line from @a@ to @b@.
lerp :: (Double, Double) -> (Double, Double) -> Double -> (Double, Double)
lerp (x1, y1) (x2, y2) s = (x1 + (x2 - x1) * s, y1 + (y2 - y1) * s)

-- | The Catmull-Rom curve from @p1@ to @p2@, shaped by the keys before
-- (@p0@) and after (@p3@). It passes through every key; it can overshoot
-- between them, so the result is clamped to the picture.
catmullRom :: (Double, Double) -> (Double, Double) -> (Double, Double) -> (Double, Double) -> Double -> (Double, Double)
catmullRom (x0, y0) (x1, y1) (x2, y2) (x3, y3) s = (axis x0 x1 x2 x3, axis y0 y1 y2 y3)
  where
    axis a b c d =
      clamp01 (0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s * s * s))
    clamp01 = max 0 . min 1

-- | The point a frame is lit from: that of the impact owning the frame's
-- flash; with no flash, of the impact that started last at or before the
-- frame (the later one in the list on a tie); with none, of the first
-- impact; with no impacts, the middle of the picture.
framePointAt :: Request -> Int64 -> Int -> (Double, Double)
framePointAt request t owner = maybe (0.5, 0.5) (\imp -> pointAt request imp t) governing
  where
    impacts = reqImpacts request
    governing
      | owner >= 0, imp : _ <- drop owner impacts = Just imp
      | otherwise = case foldl later Nothing impacts of
          Nothing -> listToMaybe impacts
          found -> found
    later best imp
      | impAt imp <= t && maybe True (\b -> impAt imp >= impAt b) best = Just imp
      | otherwise = best

-- | S = min + (max - min) * length.
spanUs :: Impact -> Double
spanUs imp =
  let p = impPreset imp
  in fromIntegral (presetSpanMin p) + fromIntegral (presetSpanMax p - presetSpanMin p) * impLength imp

-- | The candidate with the greatest amount wins; on a tie the earlier impact
-- keeps it. No candidate, or amount 0, gives the neutral lines.
combineLines :: Request -> Int -> Int64 -> [(Int, Impact, Double)] -> LinesParams
combineLines request i t active = case foldl pick Nothing active of
  Just best | linesAmount best /= 0 -> best
  _ -> LinesParams LinesNone (0.5, 0.5) 0 0 0 0 0
  where
    pick current (k, imp, u) =
      let p = impPreset imp
          candidate =
            LinesParams
              { linesKind = presetLinesKind p
              , linesCenter = pointAt request imp t
              , linesAmount = evalCurve (presetLinesAmount p) u * impIntensity imp
              , linesPhase = presetSpinTurns p * u
              , linesSeed = hash32 (reqSeed request) (fromIntegral k) (fromIntegral (i `div` 2)) 0
              , linesTravel = presetLinesTravel p * u
              , linesSteadySeed = hash32 (reqSeed request) (fromIntegral k) 0 3
              }
      in case current of
           Just best | linesAmount candidate <= linesAmount best -> current
           _ -> Just candidate

-- | Like the lines: the greatest amount wins, the earlier impact on a tie, and
-- no candidate or amount 0 gives 'noSmear'.
combineSmear :: Request -> Int64 -> [(Int, Impact, Double)] -> SmearParams
combineSmear request t active = case foldl pick Nothing active of
  Just best | smearAmount best /= 0 -> best
  _ -> noSmear
  where
    pick current (_, imp, u) =
      let p = impPreset imp
          candidate = SmearParams (pointAt request imp t) (presetSmearMax p * evalCurve (presetSmearAmount p) u * impIntensity imp)
      in case current of
           Just best | smearAmount candidate <= smearAmount best -> current
           _ -> Just candidate

addShake :: Request -> Int -> (Double, Double) -> (Int, Impact, Double) -> (Double, Double)
addShake request i (x, y) (k, imp, u)
  | shakeLength settings <= 0 || u' >= 1 = (x, y)
  | otherwise = (x + dx, y + dy)
  where
    settings = impShake imp
    p = impPreset imp
    -- The shake runs over the first shakeLength of the impact's span.
    u' = u / shakeLength settings
    s = presetShakeAmplitude p * shakeStrength settings * evalCurve (presetShakeAmount p) u' * impIntensity imp
    -- A new position every shakeRate frames.
    noise = hash32 (reqSeed request) (fromIntegral k) (fromIntegral (i `div` shakeRate settings))
    dx = if shakeAxis settings == ShakeY then 0 else s * signed (noise 1)
    dy = if shakeAxis settings == ShakeX then 0 else s * signed (noise 2)

zoomFactor :: Impact -> Double -> Double
zoomFactor imp u =
  let p = impPreset imp
  in 1 + presetZoomMax p * evalCurve (presetZoomAmount p) u * impIntensity imp

-- | Which frames take a flash, with its style and owner. Impacts and their
-- flashes are visited in order and the first claim on a frame wins.
flashClaims :: Request -> Map.Map Int (FlashStyle, Int)
flashClaims request = foldl claim Map.empty claims
  where
    times = reqFrameTimes request
    n = length times
    claims =
      [ (j, (flashStyle fl, k))
      | (k, imp) <- zip [0 ..] (reqImpacts request)
      , impIntensity imp > 0
      , Just anchor <- [findIndex (>= impAt imp) times]
      , fl <- presetFlashes (impPreset imp)
      , Just j <- [target anchor fl]
      ]
    -- Done in Int64: on wasm32 an Int is only 32 bits.
    target :: Int -> Flash -> Maybe Int
    target anchor fl
      | reqLoops request = Just (fromIntegral (j `mod` fromIntegral n))
      | j < fromIntegral n = Just (fromIntegral j)
      | otherwise = Nothing
      where
        j = fromIntegral anchor + flashFrame fl :: Int64
    claim taken (j, owned) = Map.insertWith (\_new old -> old) j owned taken
