{-# LANGUAGE OverloadedStrings #-}

-- | QuickCheck generators for presets and requests. They only produce values
-- that pass validation, so properties can talk about every valid input.
module Gen
  ( genCurve
  , genPath
  , genPreset
  , genRequest
  , forAllRequests
  ) where

import Amoeba.Contract
import Data.Int (Int64)
import Data.List (nub, sort)
import Test.QuickCheck

genCurve :: Gen Curve
genCurve = do
  count <- choose (1, 5)
  us <- nub . sort <$> vectorOf count (choose (0, 1))
  vs <- vectorOf (length us) (choose (0, 1))
  curve (zip us vs) <$> elements [Linear, OutQuad, OutCubic]

-- | Span min 100000 to 500000 us, max from min to 2000000; 0 to 6 flashes of
-- any style at offsets 0 to 10; valid curves; lines travel 0 to 4; smear max 0 to 1.
genPreset :: Gen Preset
genPreset = do
  spanMin <- choose (100000, 500000)
  spanMax <- choose (spanMin, 2000000)
  flashCount <- choose (0, 6)
  flashes <- vectorOf flashCount (Flash <$> choose (0, 10) <*> elements [FlashInvert, FlashHighContrast, FlashLight, FlashShadow])
  Preset "generated" spanMin spanMax flashes LinesFocus
    <$> genCurve
    <*> choose (0, 1)
    <*> choose (0, 4)
    <*> genCurve
    <*> choose (0, 0.1)
    <*> genCurve
    <*> choose (0, 0.5)
    <*> genCurve
    <*> choose (0, 1)

-- | 1 to 120 frames, 8000 to 100000 us apart; the duration is the last time
-- plus one more gap; 0 to 12 impacts placed on frame times, some with their
-- own shake; for clips, 0 to 3 holds.
genRequest :: [Preset] -> Gen Request
genRequest presets = do
  frameCount <- choose (1, 120)
  gaps <- vectorOf frameCount (choose (8000, 100000))
  let times = scanl (+) 0 (init gaps)
      duration = last times + last gaps
  impactCount <- choose (0, 12)
  impacts <- vectorOf impactCount $ do
    at <- elements times
    preset <- elements presets
    intensity <- choose (0, 1)
    len <- choose (0, 1)
    center <- (,) <$> choose (0, 1) <*> choose (0, 1)
    shake <- oneof [pure defaultShake, genShake]
    path <- genPath
    smooth <- arbitrary
    pure (Impact at preset intensity len center shake path smooth)
  loops <- arbitrary
  seed <- arbitrary
  holds <- if loops then pure [] else genHolds times
  pure (Request times duration loops seed False impacts holds)

-- | 0 to 4 path keys, 1 to 300000 us apart, anywhere on the picture.
genPath :: Gen [(Int64, (Double, Double))]
genPath = do
  count <- choose (0, 4)
  afters <- scanl1 (+) <$> vectorOf count (choose (1, 300000))
  mapM (\after -> (,) after <$> ((,) <$> choose (0, 1) <*> choose (0, 1))) afters

genShake :: Gen ShakeSettings
genShake =
  ShakeSettings <$> choose (0, 2) <*> choose (0, 1) <*> elements [ShakeBoth, ShakeX, ShakeY] <*> choose (1, 4)

-- | 0 to 3 holds on distinct frame times, in order, 1 to 1000000 us each.
genHolds :: [Int64] -> Gen [Hold]
genHolds times = do
  count <- choose (0, min 3 (length times))
  ats <- take count . nub <$> shuffle times
  mapM (\at -> Hold at <$> choose (1, 1000000)) (sort ats)

-- | A property over 1 to 3 generated presets and a request that uses them.
forAllRequests :: Testable prop => ([Preset] -> Request -> prop) -> Property
forAllRequests prop =
  forAll (choose (1, 3) >>= \n -> vectorOf n genPreset) $ \presets ->
    forAll (genRequest presets) $ \request ->
      prop presets request
