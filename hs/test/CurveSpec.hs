module CurveSpec (spec) where

import Amoeba.Contract (Ease (..), curve)
import Amoeba.Timeline.Curve (evalCurve)
import Gen (genCurve)
import Test.Hspec
import Test.QuickCheck (choose, forAll, property)

near :: Double -> Double -> Bool
near x y = abs (x - y) < 1e-9

spec :: Spec
spec = describe "evalCurve" $ do
  let c = curve [(0, 1), (0.5, 0)] OutCubic
  it "is the first value at the first key" $ evalCurve c 0 `shouldBe` 1
  it "eases between keys" $ evalCurve c 0.25 `shouldSatisfy` near 0.125
  it "holds the last value after the last key" $ evalCurve c 0.75 `shouldBe` 0
  it "is linear with linear ease" $
    evalCurve (curve [(0, 1), (0.7, 1), (1, 0)] Linear) 0.85 `shouldSatisfy` near 0.5
  it "holds the first value before the first key" $
    evalCurve (curve [(0.2, 0.3), (1, 1)] OutQuad) 0.1 `shouldBe` 0.3
  it "stays within 0..1 for any valid curve" $ property $
    forAll genCurve $ \cv -> forAll (choose (0, 1)) $ \u ->
      let v = evalCurve cv u in v >= 0 && v <= 1
