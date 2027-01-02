{-# LANGUAGE OverloadedStrings #-}

module WatercolorModelSpec (spec) where

import Amoeba.Contract (ContractError)
import Amoeba.Watercolor.Model
import qualified Data.ByteString.Lazy as BL
import qualified Data.Map.Strict as M
import Data.Text (Text)
import Test.Hspec hiding (before)
import Test.Hspec.QuickCheck (modifyMaxSuccess, prop)
import Test.QuickCheck hiding (scale, total)

sound :: Either ContractError a -> a
sound = either (error . show) id

parameters :: IO Parameters
parameters = sound . parseParameters <$> BL.readFile "../contract/watercolor/parameters.json"

table :: IO [Pigment]
table = sound . parsePigments <$> BL.readFile "../contract/watercolor/pigments.json"

total :: Plane -> Double
total p = sum (cells p)

first :: [Plane] -> Plane
first = foldr const (error "no pigment")

cells :: Plane -> [Double]
cells p = [at p x y | y <- [0 .. plHeight p - 1], x <- [0 .. plWidth p - 1]]

-- | A small painting: two pigments, a wall down the middle with or without a gap, a few dabs.
small :: Gen Recording
small = do
  scale <- elements [0.5, 1, 2]
  seed <- arbitrary
  paper <- elements ["smooth", "medium", "rough"]
  steps <- chooseInt (1, 60)
  count <- chooseInt (0, 5)
  events <- vectorOf count (event (max 1 (steps `div` 2)))
  pure (Recording (30, 22) scale seed paper ["ultramarine", "hansaYellow"] [(14, 0, 2, 9), (14, 12, 2, 10)] steps (inOrder events))
  where
    event most = do
      kind <- elements ["drop", "brush", "water"] :: Gen Text
      slot <- elements [0, 1]
      Event <$> chooseInt (0, most - 1) <*> pure kind <*> ((,) <$> choose (-3, 33) <*> choose (-3, 25)) <*> choose (1, 12) <*> pure (if kind == "water" then Nothing else Just slot) <*> choose (0, 1)
    inOrder = M.elems . M.fromListWith (\_ e -> e) . map (\e -> (evStep e, e))

spec :: Spec
spec = describe "Watercolor.Model" $ do
  p <- runIO parameters
  pigments <- runIO table
  let painted r = sound (run p pigments r)
      palette r = [k | key <- rePalette r, k <- pigments, piKey k == key]
      one = Recording (40, 30) 1 3 "medium" ["ultramarine"] []

  modifyMaxSuccess (const 40) $ do
    prop "nothing is negative, and no total is without a number" $ forAll small $ \r ->
      let s = painted r in all (all (\v -> v >= 0 && v < 1000) . cells) (paWater s : paDamp s : paCarried s ++ paSettled s)

    prop "a step keeps all the pigment" $ forAll small $ \r ->
      let s = painted r
          here = scaled (reScale r) p
          next = step here (palette r) (sheetOf here r) s
          amounts q = zipWith (\g d -> total g + total d) (paCarried q) (paSettled q)
       in and (zipWith (\a b -> abs (a - b) <= 1e-9 * (1 + a)) (amounts s) (amounts next))

    prop "neither water nor pigment enters a wall" $ forAll small $ \r ->
      let s = painted r
          inWall q = [at q x y | x <- [14, 15], y <- [0 .. 8] ++ [12 .. 21]]
       in all (all (== 0) . inWall) (paWater s : paDamp s : paCarried s ++ paSettled s)

    prop "the same recording gives the same painting" $ forAll small $ \r -> painted r == painted r

  it "keeps the two sides of a closed wall apart" $ do
    let r = (one 400 [Event 0 "drop" (12, 15) 8 (Just 0) 1]) {reWalls = [(20, 0, 1, 30)]}
        s = painted r
    sum [at q x y | q <- paWater s : paDamp s : paCarried s ++ paSettled s, x <- [21 .. 39], y <- [0 .. 29]] `shouldBe` 0

  it "keeps a dab wider than its side of a wall on that side" $ do
    let r = (one 400 [Event 0 "drop" (15, 15) 14 (Just 0) 1]) {reWalls = [(20, 0, 1, 30)]}
        s = painted r
    sum [at q x y | q <- paWater s : paDamp s : paCarried s ++ paSettled s, x <- [21 .. 39], y <- [0 .. 29]] `shouldBe` 0
    total (paWater s) `shouldSatisfy` (> 0)

  it "keeps a dab behind a wall whose cells only touch at their corners" $ do
    let r = (one 1 [Event 0 "brush" (12, 15) 14 (Just 0) 1]) {reWalls = [(x, x - 4, 1, 1) | x <- [4 .. 33]]}
        s = painted r
    sum [at (paWater s) x y | x <- [0 .. 39], y <- [0 .. 29], y < x - 4] `shouldBe` 0

  it "dries, darker at the edge than in the middle" $ do
    let s = painted (one 3000 [Event 0 "drop" (20, 15) 10 (Just 0) 1])
        row = [at (first (paSettled s)) x 15 | x <- [0 .. 39]]
    total (paWater s) `shouldBe` 0
    maximum row `shouldSatisfy` (> 1.3 * (sum (take 5 (drop 18 row)) / 5))

  it "spreads further where the paper is wet" $ do
    let paint before = painted (one 200 (before ++ [Event 5 "drop" (20, 15) 6 (Just 0) 1]))
        reached s = length (filter (> 0.002) (zipWith (+) (cells (first (paCarried s))) (cells (first (paSettled s)))))
    reached (paint [Event 0 "water" (20, 15) 18 Nothing 1]) `shouldSatisfy` (> reached (paint []))

  it "refuses a recording with a slot outside its palette" $
    either (const True) (const False) (parseRecording "{\"version\":1,\"cells\":[8,8],\"scale\":1,\"seed\":1,\"paper\":\"medium\",\"palette\":[\"ultramarine\"],\"walls\":[],\"steps\":5,\"events\":[{\"step\":0,\"kind\":\"drop\",\"at\":[4,4],\"radius\":2,\"slot\":1,\"total\":1}]}") `shouldBe` True
