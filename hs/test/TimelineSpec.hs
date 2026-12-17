module TimelineSpec (spec) where

import Amoeba.Contract
import Amoeba.Timeline (evaluate, outputFrames)
import Amoeba.Timeline.Flash (maxFlashesPerSecond)
import Data.Int (Int64)
import Gen (forAllRequests)
import Test.Hspec
import Test.QuickCheck (property, withNumTests, (==>))

spec :: Spec
spec = describe "evaluate (output timeline)" $ do
  it "without holds, shows every source frame once at its own time" $ property $ forAllRequests $ \ps r ->
    let fs = framesOf (evaluate ps r {reqHolds = []})
    in map frameSource fs == [0 .. length (reqFrameTimes r) - 1] && map frameTimeUs fs == reqFrameTimes r
  it "keeps every source frame, in order, with output times strictly increasing from 0" $ property $ forAllRequests $ \ps r ->
    let fs = framesOf (evaluate ps r)
        sources = map frameSource fs
        times = map frameTimeUs fs
    in dedupe sources == [0 .. length (reqFrameTimes r) - 1]
         && and (zipWith (<) times (drop 1 times))
         && take 1 times == [0]
  it "ends the output after its last frame" $ property $ forAllRequests $ \_ r ->
    let (out, duration) = outputFrames r in duration > fst (last out)
  it "is deterministic" $ property $ forAllRequests $ \ps r ->
    evaluate ps r == evaluate ps r
  it "never exceeds 3 flashes per second on the output timeline, holds included" $
    withNumTests 2000 $ property $ forAllRequests $ \ps r ->
      not (reqLoops r) ==>
        let (out, duration) = outputFrames r
        in maxFlashesPerSecond (map fst out) duration (map frameFlash (framesOf (evaluate ps r))) <= 3
  it "repeats a held frame for the hold's length in whole frames, and moves later frames" $ do
    let times = [round (fromIntegral i * 1000000 / 30 :: Double) | i <- [0 .. 9 :: Int]]
        r = Request times 333333 False 1 False [] [Hold (times !! 3) 100000]
        (out, duration) = outputFrames r
    map snd out `shouldBe` [0, 1, 2, 3, 3, 3, 3, 4, 5, 6, 7, 8, 9]
    take 2 (drop 6 (map fst out)) `shouldBe` [times !! 3 + 3 * 33333, times !! 4 + 3 * 33333]
    duration `shouldBe` 333333 + 3 * 33333
  it "moves an impact after a hold by the time the hold added" $ do
    let times = [i * 40000 | i <- [0 .. 29]]
    property $ forAllRequests $ \ps _ ->
      let imp = Impact (times !! 10) (firstOf ps) 1 0.5 (0.5, 0.5) defaultShake [] False
          plain = Request times 1200000 False 3 True [imp] []
          held = plain {reqHolds = [Hold (times !! 2) 120000]}
          shifted = drop 3 (framesOf (evaluate ps held))
      in map withoutPlace shifted == map withoutPlace (framesOf (evaluate ps plain))
  describe "shake per impact" $ do
    it "strength 0 or length 0 gives no shake" $ property $ forAllRequests $ \ps r ->
      all ((== (0, 0)) . frameShake) (framesOf (evaluate ps (allShakes (\s -> s {shakeStrength = 0}) r)))
        && all ((== (0, 0)) . frameShake) (framesOf (evaluate ps (allShakes (\s -> s {shakeLength = 0}) r)))
    it "axis x shakes only sideways, axis y only up and down" $ property $ forAllRequests $ \ps r ->
      all ((== 0) . snd . frameShake) (framesOf (evaluate ps (allShakes (\s -> s {shakeAxis = ShakeX}) r)))
        && all ((== 0) . fst . frameShake) (framesOf (evaluate ps (allShakes (\s -> s {shakeAxis = ShakeY}) r)))
    it "rate 2 holds each position for two frames" $ property $ forAllRequests $ \ps r ->
      let flat = [p {presetShakeAmount = curve [(0, 1)] Linear} | p <- ps]
          one = r {reqImpacts = take 1 [i {impPreset = flatten (impPreset i), impIntensity = 1} | i <- reqImpacts r], reqHolds = []}
          flatten p = firstOf ([q | q <- flat, presetId q == presetId p] ++ [p])
          fs = framesOf (evaluate flat (allShakes (const (ShakeSettings 1 1 ShakeBoth 2)) one))
          pairs = [(frameShake a, frameShake b) | (k, a, b) <- zip3 [0 :: Int ..] fs (drop 1 fs), even k]
      in all (\(a, b) -> a == (0, 0) || b == (0, 0) || a == b) pairs

-- Helpers ------------------------------------------------------------------

firstOf :: [a] -> a
firstOf (x : _) = x
firstOf [] = error "forAllRequests gives at least one preset"

framesOf :: Result -> [FrameParams]
framesOf (ResultOk fs _) = fs
framesOf (ResultError e) = error (show e)

dedupe :: [Int] -> [Int]
dedupe (a : b : rest) | a == b = dedupe (b : rest)
dedupe (a : rest) = a : dedupe rest
dedupe [] = []

allShakes :: (ShakeSettings -> ShakeSettings) -> Request -> Request
allShakes f r = r {reqImpacts = [i {impShake = f (impShake i)} | i <- reqImpacts r]}

-- | A frame without what depends on where it sits in the output (its index
-- seeds the shake and the lines), to compare frames across requests that only
-- differ in holds before them.
withoutPlace :: FrameParams -> FrameParams
withoutPlace f = f {frameSource = 0, frameTimeUs = 0 :: Int64, frameShake = (0, 0), frameLines = (frameLines f) {linesSeed = 0}}
