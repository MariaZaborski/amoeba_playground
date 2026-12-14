{-# LANGUAGE OverloadedStrings #-}

module EvalSpec (spec) where

import Amoeba.Contract
import Amoeba.Contract.Validate (parsePresets, parseRequest)
import Amoeba.Hash (hash32)
import Amoeba.Timeline.Eval (RawFrame (..), evaluateRaw)
import qualified Data.ByteString.Lazy as BL
import Data.Word (Word32)
import Gen (forAllRequests)
import Test.Hspec
import Test.QuickCheck (property)

spec :: Spec
spec = describe "evaluateRaw" $ do
  it "returns one frame per frame time" $ property $ forAllRequests $ \ps r ->
    length (evaluateRaw ps r) == length (reqFrameTimes r)
  it "is neutral with no impacts" $ property $ forAllRequests $ \ps r ->
    all isNeutral (evaluateRaw ps (withoutImpacts r))
  it "is deterministic" $ property $ forAllRequests $ \ps r ->
    evaluateRaw ps r == evaluateRaw ps r
  it "does nothing for an impact with intensity 0" $ property $ forAllRequests $ \ps r ->
    all isNeutral (evaluateRaw ps (allIntensity 0 r))
  it "puts punch's flashes on frames 0 and 2 of still-punch" $ do
    frames <- rawOf "still-punch"
    map flashOf (take 4 frames) `shouldBe` [FlashInvert, FlashNone, FlashHighContrast, FlashNone]
  it "gives still-punch frame 0 lines amount 0.8, phase 0 and seed 2274029318" $ do
    f0 : _ <- rawOf "still-punch"
    (linesAmountOf f0, linesPhaseOf f0, linesSeedOf f0) `shouldBe` (0.8, 0, 2274029318)
  it "gives still-punch frame 0 zoom 1.12" $ do
    f0 : _ <- rawOf "still-punch"
    zoomOf f0 `shouldSatisfy` near 1.12
  it "is neutral after the span ends (frame 30 of still-punch)" $ do
    frames <- rawOf "still-punch"
    isNeutral (frames !! 30) `shouldBe` True
  it "puts sakuga's light, light, shadow, shadow on frames 0 to 3 of still-sakuga" $ do
    frames <- rawWithAll "still-sakuga"
    map flashOf (take 5 frames)
      `shouldBe` [FlashLight, FlashLight, FlashShadow, FlashShadow, FlashNone]
  it "gives every flash of still-sakuga to impact 0, and no owner elsewhere" $ do
    frames <- rawWithAll "still-sakuga"
    map (frameImpact . rawParams) (take 5 frames) `shouldBe` [0, 0, 0, 0, -1]
  it "gives still-sakuga frame 0 smear 0.6 * 1 * 0.8 from the impact's center" $ do
    f0 : _ <- rawWithAll "still-sakuga"
    let m = frameSmear (rawParams f0)
    (smearCenter m, near 0.48 (smearAmount m)) `shouldBe` ((0.5, 0.5), True)
  it "moves still-sakuga's lines 1.5 picture heights over the impact's span" $ do
    frames <- rawWithAll "still-sakuga"
    -- Default length 0.5: a span of 750000 us, 30 frames of the 2 s loop of 48.
    map linesTravelOf (take 3 frames) `shouldSatisfy` and . zipWith near [0, 1.5 * (41667 / 750000), 1.5 * (83333 / 750000)]
  it "keeps one steady seed through still-sakuga's impact, hash32(seed, 0, 0, 3)" $ do
    frames <- rawWithAll "still-sakuga"
    map linesSteadySeedOf (take 12 frames) `shouldBe` replicate 12 (hash32 20261203 0 0 3)
  it "gives neutral lines no travel and no steady seed" $ property $ forAllRequests $ \ps r ->
    all (\f -> let l = frameLines (rawParams f) in linesKind l /= LinesNone || (linesTravel l, linesSteadySeed l) == (0, 0)) (evaluateRaw ps r)
  it "never gives a smear amount outside 0..1" $ property $ forAllRequests $ \ps r ->
    all (\f -> let a = smearAmount (frameSmear (rawParams f)) in a >= 0 && a <= 1) (evaluateRaw ps r)

-- Helpers ------------------------------------------------------------------

near :: Double -> Double -> Bool
near x y = abs (x - y) < 1e-9

isNeutral :: RawFrame -> Bool
isNeutral f =
  flashOf f == FlashNone
    && linesKind (frameLines (rawParams f)) == LinesNone
    && frameImpact (rawParams f) == -1
    && smearAmount (frameSmear (rawParams f)) == 0
    && frameShake (rawParams f) == (0, 0)
    && zoomOf f == 1

flashOf :: RawFrame -> FlashStyle
flashOf = frameFlash . rawParams

zoomOf :: RawFrame -> Double
zoomOf = frameZoom . rawParams

linesAmountOf, linesPhaseOf :: RawFrame -> Double
linesAmountOf = linesAmount . frameLines . rawParams
linesPhaseOf = linesPhase . frameLines . rawParams

linesSeedOf, linesSteadySeedOf :: RawFrame -> Word32
linesSeedOf = linesSeed . frameLines . rawParams
linesSteadySeedOf = linesSteadySeed . frameLines . rawParams

linesTravelOf :: RawFrame -> Double
linesTravelOf = linesTravel . frameLines . rawParams

withoutImpacts :: Request -> Request
withoutImpacts r = r {reqImpacts = []}

allIntensity :: Double -> Request -> Request
allIntensity x r = r {reqImpacts = [i {impIntensity = x} | i <- reqImpacts r]}

-- | The raw frames of contract/examples/NAME.request.json with every preset in
-- contract/presets.
rawWithAll :: FilePath -> IO [RawFrame]
rawWithAll name = do
  presetBytes <- mapM (BL.readFile . ("../contract/presets/" <>)) ["flare.json", "punch.json", "sakuga.json", "silhouette.json"]
  requestBytes <- BL.readFile ("../contract/examples/" <> name <> ".request.json")
  either (fail . show) pure $ do
    presets <- parsePresets ("[" <> BL.intercalate "," presetBytes <> "]")
    request <- parseRequest presets requestBytes
    pure (evaluateRaw presets request)

-- | The raw frames of contract/examples/NAME.request.json with the punch preset.
rawOf :: FilePath -> IO [RawFrame]
rawOf name = do
  presetBytes <- BL.readFile "../contract/presets/punch.json"
  requestBytes <- BL.readFile ("../contract/examples/" <> name <> ".request.json")
  either (fail . show) pure $ do
    presets <- parsePresets ("[" <> presetBytes <> "]")
    request <- parseRequest presets requestBytes
    pure (evaluateRaw presets request)
