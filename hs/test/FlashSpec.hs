{-# LANGUAGE OverloadedStrings #-}

module FlashSpec (spec) where

import Amoeba.Contract
import Amoeba.Contract.Validate (parsePresets)
import Amoeba.Timeline.Eval (RawFrame (..), evaluateRaw)
import Amoeba.Timeline.Flash (limitFlashes, maxFlashesPerSecond)
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import Data.List (sort)
import Gen (forAllRequests, genRequest)
import System.Directory (listDirectory)
import System.FilePath (takeExtension, (</>))
import Test.Hspec
import Test.QuickCheck (forAll, property, withNumTests)

spec :: Spec
spec = do
  describe "maxFlashesPerSecond" $ do
    it "counts 4 for flashes at 0, 4, 8, 12 of a 1 s loop" $
      maxFlashesPerSecond (at24 24) 1000000 (stylesAt 24 [0, 4, 8, 12]) `shouldBe` 4
    it "counts 4 for 2 flashes in a 0.5 s loop" $
      maxFlashesPerSecond (at24 12) 500000 (stylesAt 12 [0, 6]) `shouldBe` 4
    it "counts 0 when every frame is inverted" $
      maxFlashesPerSecond (at24 24) 1000000 (replicate 24 FlashInvert) `shouldBe` 0
  describe "limitFlashes" $ do
    it "keeps 0, 4, 8 and clears 12 in a 1 s loop" $ do
      let (frames, limited) = limitFlashes (at24 24) 1000000 (flashesAt 24 [0, 4, 8, 12])
      flashIndices frames `shouldBe` [0, 4, 8]
      limited `shouldBe` [3]
    it "keeps only the first of 2 flashes in a 0.5 s loop" $ do
      let (frames, limited) = limitFlashes (at24 12) 500000 (flashesAt 12 [0, 6])
      flashIndices frames `shouldBe` [0]
      limited `shouldBe` [1]
    it "clears the only flash of a 0.25 s loop" $ do
      let (frames, limited) = limitFlashes (at24 6) 250000 (flashesAt 6 [0])
      flashIndices frames `shouldBe` []
      limited `shouldBe` [0]
    it "clears the flash of a two-frame loop of 16 ms" $
      flashIndices (fst (limitFlashes [0, 8000] 16000 (flashesAt 2 [0]))) `shouldBe` []
    it "keeps a one-frame loop that is always inverted, because it never changes" $ do
      let (frames, limited) = limitFlashes [0] 8000 (flashesAt 1 [0])
      (flashIndices frames, limited) `shouldBe` ([0], [])
    it "leaves 3 flashes in a 1 s loop alone" $
      snd (limitFlashes (at24 24) 1000000 (flashesAt 24 [0, 4, 8])) `shouldBe` []
    it "clears the owner of every flash it clears, and keeps the owner of the rest" $ property $ forAllRequests $ \ps r ->
      let (out, _) = limitFlashes (reqFrameTimes r) (reqDuration r) (evaluateRaw ps r)
      in all (\f -> (frameFlash f == FlashNone) == (frameImpact f == -1)) out
    it "changes nothing but flash states" $ property $ forAllRequests $ \ps r ->
      let raw = evaluateRaw ps r
          (out, _) = limitFlashes (reqFrameTimes r) (reqDuration r) raw
      in map withoutFlash out == map (withoutFlash . rawParams) raw
    shipped <- runIO shippedPresets
    it "never exceeds 3 flashes per second with the presets in contract/presets" $
      withNumTests 2000 $ forAll (genRequest shipped) $ \r ->
        let (out, _) = limitFlashes (reqFrameTimes r) (reqDuration r) (evaluateRaw shipped r)
        in maxFlashesPerSecond (reqFrameTimes r) (reqDuration r) (map frameFlash out) <= 3
    it "never exceeds 3 flashes per second, for any preset and any request" $
      withNumTests 2000 $ property $ forAllRequests $ \ps r ->
        let (out, _) = limitFlashes (reqFrameTimes r) (reqDuration r) (evaluateRaw ps r)
        in maxFlashesPerSecond (reqFrameTimes r) (reqDuration r) (map frameFlash out) <= 3

-- Helpers ------------------------------------------------------------------

-- | Every preset in contract/presets, as the golden command reads them.
shippedPresets :: IO [Preset]
shippedPresets = do
  let folder = "../contract/presets"
  names <- sort . filter ((== ".json") . takeExtension) <$> listDirectory folder
  bodies <- mapM (BL.readFile . (folder </>)) names
  either (fail . show) pure (parsePresets ("[" <> BL.intercalate "," bodies <> "]"))

-- | n frame times at 24 fps, in microseconds.
at24 :: Int -> [Int64]
at24 n = [round (fromIntegral i * 1000000 / 24 :: Double) | i <- [0 .. n - 1]]

-- | n flash states, inverted at the given indices.
stylesAt :: Int -> [Int] -> [FlashStyle]
stylesAt n flashed = [if i `elem` flashed then FlashInvert else FlashNone | i <- [0 .. n - 1]]

-- | n raw frames with single-frame inverted flashes at the given indices; each
-- flash is owned by its position in the list.
flashesAt :: Int -> [Int] -> [RawFrame]
flashesAt n flashed =
  [ case lookup i (zip flashed [0 ..]) of
      Just owner -> RawFrame neutral {frameFlash = FlashInvert, frameImpact = owner} (Just owner)
      Nothing -> RawFrame neutral Nothing
  | i <- [0 .. n - 1]
  ]

neutral :: FrameParams
neutral = FrameParams FlashNone (-1) (LinesParams LinesNone (0.5, 0.5) 0 0 0 0 0) noSmear (0, 0) 1 (0.5, 0.5) 0 0

flashIndices :: [FrameParams] -> [Int]
flashIndices frames = [i | (i, f) <- zip [0 ..] frames, frameFlash f /= FlashNone]

withoutFlash :: FrameParams -> FrameParams
withoutFlash f = f {frameFlash = FlashNone, frameImpact = -1}
