{-# LANGUAGE OverloadedStrings #-}

module EvalSpec (spec) where

import Amoeba.Contract
import Amoeba.Contract.Validate (parsePresets, parseRequest)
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

-- Helpers ------------------------------------------------------------------

near :: Double -> Double -> Bool
near x y = abs (x - y) < 1e-9

isNeutral :: RawFrame -> Bool
isNeutral f =
  flashOf f == FlashNone
    && linesKind (frameLines (rawParams f)) == LinesNone
    && frameShake (rawParams f) == (0, 0)
    && zoomOf f == 1

flashOf :: RawFrame -> FlashStyle
flashOf = frameFlash . rawParams

zoomOf :: RawFrame -> Double
zoomOf = frameZoom . rawParams

linesAmountOf, linesPhaseOf :: RawFrame -> Double
linesAmountOf = linesAmount . frameLines . rawParams
linesPhaseOf = linesPhase . frameLines . rawParams

linesSeedOf :: RawFrame -> Word32
linesSeedOf = linesSeed . frameLines . rawParams

withoutImpacts :: Request -> Request
withoutImpacts r = r {reqImpacts = []}

allIntensity :: Double -> Request -> Request
allIntensity x r = r {reqImpacts = [i {impIntensity = x} | i <- reqImpacts r]}

-- | The raw frames of contract/examples/NAME.request.json with the punch preset.
rawOf :: FilePath -> IO [RawFrame]
rawOf name = do
  presetBytes <- BL.readFile "../contract/presets/punch.json"
  requestBytes <- BL.readFile ("../contract/examples/" <> name <> ".request.json")
  either (fail . show) pure $ do
    presets <- parsePresets ("[" <> presetBytes <> "]")
    request <- parseRequest presets requestBytes
    pure (evaluateRaw presets request)
