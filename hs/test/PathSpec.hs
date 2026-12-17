{-# LANGUAGE OverloadedStrings #-}

-- | The impact point that moves along a path (contract/README.md, "Impact
-- point").
module PathSpec (spec) where

import Amoeba.Contract
import Amoeba.Timeline (evaluate)
import Amoeba.Timeline.Eval (framePointAt, pointAt)
import Data.Int (Int64)
import Gen (forAllRequests)
import Test.Hspec
import Test.QuickCheck (property)

spec :: Spec
spec = describe "impact point" $ do
  describe "pointAt" $ do
    it "stays on the center when there is no path" $ property $ forAllRequests $ \_ r ->
      and [pointAt r imp {impPath = []} t == impCenter imp | imp <- reqImpacts r, t <- reqFrameTimes r]
    it "is on every key at the key's time, straight or smooth" $ property $ forAllRequests $ \_ r ->
      let clip = r {reqLoops = False}
      in and
           [ pointAt clip imp {impSmooth = smooth} (impAt imp + offset) == p
           | imp <- reqImpacts r
           , smooth <- [False, True]
           , (offset, p) <- impPath imp
           ]
    it "never leaves the picture" $ property $ forAllRequests $ \_ r ->
      and
        [ inUnit x && inUnit y
        | imp <- reqImpacts r
        , t <- reqFrameTimes r
        , let (x, y) = pointAt r imp t
        ]
    it "goes in a straight line between keys, then stays on the last" $ do
      let imp = impactAt 0 (0, 0) [(100000, (1, 0.5))] False
      map (pointAt (clipWith [imp]) imp) [50000, 100000, 150000] `shouldBe` [(0.5, 0.25), (1, 0.5), (1, 0.5)]
    it "follows a curve when smooth, clamped to the picture" $ do
      -- Straight, 125000 us gives (1, 0.25). The curve bends toward the
      -- corner it turns at and overshoots x, which is clamped to 1.
      let imp = impactAt 0 (0, 0) [(100000, (1, 0)), (200000, (1, 1))] True
      pointAt (clipWith [imp]) imp 125000 `shouldBe` (1, 0.203125)
    it "moves the lines and the smear" $ do
      let imp = impactAt 0 (0, 0) [(100000, (1, 0.5))] False
          f = frameAtTime 40000 (evaluate [] (clipWith [imp]))
      (linesCenter (frameLines f), smearCenter (frameSmear f)) `shouldBe` ((0.4, 0.2), (0.4, 0.2))
    it "makes a key come later when a hold falls between the impact and the key" $ do
      let imp = impactAt 0 (0, 0) [(160000, (1, 1))] False
          -- A hold on frame 1 (40000) adds two repeats of 40000 us.
          r = (clipWith [imp]) {reqHolds = [Hold 40000 80000]}
          result = evaluate [] r
      framePoint (frameAtTime 120000 result) `shouldBe` (0.5, 0.5)
      framePoint (frameAtTime 240000 result) `shouldBe` (1, 1)

  describe "the frame's point" $ do
    let a = impactAt 100000 (0.1, 0.1) [] False
        b = impactAt 50000 (0.9, 0.9) [] False
        c = impactAt 100000 (0.3, 0.3) [] False
        r = clipWith [a, b, c]
    it "is the flash owner's point" $
      framePointAt r 120000 1 `shouldBe` (0.9, 0.9)
    it "with no flash, is the point of the impact that started last, the later one on a tie" $ do
      framePointAt r 120000 (-1) `shouldBe` (0.3, 0.3)
      framePointAt r 60000 (-1) `shouldBe` (0.9, 0.9)
    it "before any impact, is the first impact's point" $
      framePointAt r 10000 (-1) `shouldBe` (0.1, 0.1)
    it "with no impacts, is the middle of the picture" $
      framePointAt (clipWith []) 0 (-1) `shouldBe` (0.5, 0.5)
    it "follows the flash left after the flash limit" $ property $ forAllRequests $ \ps r' ->
      let plain = r' {reqHolds = []}
      in all (\f -> framePoint f == framePointAt plain (frameTimeUs f) (frameImpact f)) (framesOf (evaluate ps plain))

-- Helpers ------------------------------------------------------------------

-- | Lines and smear at full strength for 1 s, no flashes, shake or zoom.
steady :: Preset
steady =
  Preset "steady" 1000000 1000000 [] LinesFocus (curve [(0, 1)] Linear) 0 0 none 0 none 0 (curve [(0, 1)] Linear) 0.5
  where
    none = curve [(0, 0)] Linear

impactAt :: Int64 -> (Double, Double) -> [(Int64, (Double, Double))] -> Bool -> Impact
impactAt at center path smooth = Impact at steady 1 0 center defaultShake path smooth

-- | A 10-frame clip at 25 fps.
clipWith :: [Impact] -> Request
clipWith impacts = Request [i * 40000 | i <- [0 .. 9]] 400000 False 1 False impacts []

framesOf :: Result -> [FrameParams]
framesOf (ResultOk fs _) = fs
framesOf (ResultError e) = error (show e)

frameAtTime :: Int64 -> Result -> FrameParams
frameAtTime t result = case filter ((== t) . frameTimeUs) (framesOf result) of
  f : _ -> f
  [] -> error ("no frame at " <> show t)

inUnit :: Double -> Bool
inUnit x = x >= 0 && x <= 1
