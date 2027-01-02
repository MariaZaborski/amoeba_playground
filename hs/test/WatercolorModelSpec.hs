{-# LANGUAGE OverloadedStrings #-}

module WatercolorModelSpec (spec) where

import Amoeba.Contract (ContractError)
import Amoeba.Watercolor.Model
import Amoeba.Watercolor.Runs
import qualified Data.ByteString.Lazy as BL
import Data.List (sortOn)
import qualified Data.Map.Strict as M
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
total = sum . cells

cells :: Plane -> [Double]
cells p = [at p x y | y <- [0 .. plHeight p - 1], x <- [0 .. plWidth p - 1]]

-- | Everything a cell holds.
planes :: Painting -> [Plane]
planes s = paWater s : paDamp s : paCarried s ++ paSettled s

brush, clear :: (Double, Double) -> Double -> Double -> Action
brush place radius water = Brush (Touch place radius 0 0) water 0.6 (M.singleton "ultramarine" 1)
clear place radius = Water (Touch place radius 0 0)

-- | A small painting: a wall down the middle with a gap, a tilted board, a few touches, and a run.
small :: Gen Recording
small = do
  scale <- elements [0.5, 1, 2]
  seed <- arbitrary
  paper <- elements ["smooth", "medium", "rough"]
  steps <- chooseInt (1, 60)
  tilt <- oneof [pure (0, 0), (\d a -> (d * cos a, d * sin a)) <$> choose (5, 80) <*> choose (0, 2 * pi)]
  count <- chooseInt (0, 5)
  actions <- vectorOf count action
  times <- vectorOf count (chooseInt (0, max 1 (steps `div` 2) - 1))
  pure (Recording (30, 22) scale seed paper [(14, 0, 2, 9), (14, 12, 2, 10)] steps (Event 0 (Tilt tilt) : sortOn evStep (zipWith Event times actions)))
  where
    place = (,) <$> choose (-3, 33) <*> choose (-3, 25)
    touch = Touch <$> place <*> choose (1, 12) <*> choose (0, 1) <*> choose (0, 6.3)
    mix = M.fromList <$> sublistOf [("ultramarine", 1), ("hansaYellow", 2), ("cadmiumRed", 1)] `suchThat` (not . null)
    action = frequency
      [ (6, Brush <$> touch <*> choose (0, 1) <*> choose (0, 1) <*> mix)
      , (2, Water <$> touch <*> choose (0, 1))
      , (1, Towel <$> touch)
      , (1, Dryer <$> arbitrary)
      , (2, Starts <$> (Start <$> place <*> choose (0.2, 1) <*> pure [1, 0.5, 0.2, 0.1, 0.1, 0.1, 0.3] <*> arbitrary))
      ]

spec :: Spec
spec = describe "Watercolor.Model" $ do
  p <- runIO parameters
  pigments <- runIO table
  let painted r = sound (run p pigments r)
      one = Recording (40, 30) 1 3 "medium" []
      -- A sheet without tooth or patches, as far as the parameters make them.
      even' = p {pPapers = M.map (\q -> q {paDepth = 0, paFibre = 0}) (pPapers p)}
      amounts s = map total (paint s)
      here r = scaled (reScale r) p

  modifyMaxSuccess (const 30) $ do
    prop "nothing is negative, and no number runs away" $ forAll small $ \r ->
      all (all (\v -> v >= 0 && v < 1000) . cells) (planes (painted r))

    prop "a step on a flat board keeps all the paint" $ forAll small $ \r ->
      let s = painted r
          next = step (here r) (sheetOf (here r) r) flat [] s
       in and (zipWith (\a b -> abs (a - b) <= 1e-9 * (1 + a)) (amounts s) (amounts next))

    prop "a tilted one only loses what drips off" $ forAll small $ \r ->
      let s = painted r
          next = step (here r) (sheetOf (here r) r) flat {boTilt = (30, 40)} [] s
       in and (zipWith (\a b -> b <= a + 1e-9 * (1 + a)) (amounts s) (amounts next))

    prop "neither water, paint nor a run enters a wall" $ forAll small $ \r ->
      let s = painted r
          inWall q = [at q x y | x <- [14, 15], y <- [0 .. 8] ++ [12 .. 21]]
       in all (all (== 0) . inWall) (planes s)

    prop "the same recording gives the same painting" $ forAll small $ \r -> painted r == painted r

    prop "a towel only takes away" $ forAll ((,) <$> small <*> choose (2, 12)) $ \(r, radius) ->
      let s = painted r
          wiped = dab p pigments (sheetOf (here r) r) (Towel (Touch (15, 11) radius 0.3 1)) s
       in and [b <= a | (q, q') <- zip (planes s) (planes wiped), (a, b) <- zip (cells q) (cells q')]

  it "has no favorite direction on a flat board" $ do
    let r = (one 300 [Event 0 (brush (20, 20) 9 0.7)]) {reCells = (40, 40)}
        sheet = (sheetOf (scaled 1 even') r)
        level = let none = shBroad sheet in sheet {shBroad = none {plBytes = plBytes (paWater (blank p r))}}
        start = dab even' pigments level (brush (20, 20) 9 0.7) (blank even' r)
        s = iterate (step even' level flat []) start !! 300
        q = paWater s
    maximum [abs (at q x y - at q y x) | x <- [0 .. 39], y <- [0 .. 39]] `shouldSatisfy` (< 1e-9)
    maximum [abs (at q x y - at q (39 - x) y) | x <- [0 .. 39], y <- [0 .. 39]] `shouldSatisfy` (< 1e-9)

  it "turns the painting when the tilt is turned, on a sheet without tooth" $ do
    let r = (one 1 []) {reCells = (40, 40)}
        sheet = let q = sheetOf even' r in q {shBroad = (shBroad q) {plBytes = plBytes (paWater (blank p r))}}
        start = dab even' pigments sheet (brush (20, 20) 9 0.8) (blank even' r)
        tilted tilt = paWater (iterate (step even' sheet flat {boTilt = tilt} []) start !! 200)
        (down, right) = (tilted (0, 50), tilted (50, 0))
    maximum [abs (at down x y - at right y x) | x <- [0 .. 39], y <- [0 .. 39]] `shouldSatisfy` (< 1e-9)

  it "lets the water's middle sink further on a steeper board" $ do
    let middle degrees = let q = paWater (painted ((one 250 [Event 0 (Tilt (0, degrees)), Event 0 (brush (20, 20) 10 0.8)]) {reCells = (40, 60)}))
                          in sum [fromIntegral y * at q x y | x <- [0 .. 39], y <- [0 .. 59]] / total q
        sunk = map middle [0, 15, 30, 50, 80]
    and (zipWith (<=) sunk (drop 1 sunk)) `shouldBe` True
    last sunk `shouldSatisfy` (> head' sunk + 2)

  it "stays smooth in a deep pool" $ do
    let r = (one 1 []) {reCells = (24, 24)}
        start = dab p pigments (sheetOf (here r) r) (brush (12, 12) 40 1) (blank p r)
        uneven = plane 24 24 (\x y -> if even (x + y) then 4.05 else 3.95)
        deep = iterate (step (here r) (sheetOf (here r) r) flat []) start {paWater = uneven} !! 80
        q = paWater deep
    maximum [abs (at q x y - at q (x + 1) y) | x <- [2 .. 20], y <- [2 .. 21]] `shouldSatisfy` (< 0.05)

  it "keeps the two sides of a closed wall apart, tilted towards it or not" $ do
    let r = (one 400 [Event 0 (Tilt (60, 0)), Event 0 (brush (15, 15) 14 1)]) {reWalls = [(20, 0, 1, 30)]}
        s = painted r
    sum [at q x y | q <- planes s, x <- [21 .. 39], y <- [0 .. 29]] `shouldBe` 0
    total (paWater s) `shouldSatisfy` (> 0)

  it "keeps a dab behind a wall whose cells only touch at their corners" $ do
    let r = (one 1 [Event 0 (brush (12, 15) 14 0.6)]) {reWalls = [(x, x - 4, 1, 1) | x <- [4 .. 33]]}
    sum [at (paWater (painted r)) x y | x <- [0 .. 39], y <- [0 .. 29], y < x - 4] `shouldBe` 0

  it "touches only the tops of the paper with a nearly dry brush" $ do
    let r = (one 1 [Event 0 (brush (20, 15) 10 0.05)]) {rePaper = "rough"}
        heights = shHeight (sheetOf p r)
        paints = head'' (paCarried (painted r))
        touched = [(at heights x y, at paints x y) | x <- [14 .. 26], y <- [9 .. 21]]
    [v | (h, v) <- touched, h < 0.45] `shouldSatisfy` all (== 0)
    [v | (h, v) <- touched, h > 0.65] `shouldSatisfy` all (> 0)

  it "brings the water up to the brush's own depth, however long it is held" $ do
    let held n = maximum (cells (paWater (painted (one 400 [Event k (brush (20, 15) 8 0.5) | k <- [0 .. n]]))))
    held 300 `shouldSatisfy` (> held 5)
    held 300 `shouldSatisfy` (< 1.1)

  it "dries, darker at the edge than in the middle, and sooner under the dryer" $ do
    let wash = (one 2500 [Event 0 (Brush (Touch (20, 15) 11 0 0) 0.5 0.6 (M.singleton "quinacridoneRose" 1))]) {rePaper = "smooth"}
        s = painted wash
        paints = paint s !! 1
        ring r = let held = [at paints x y | x <- [0 .. 39], y <- [0 .. 29], round (sqrt ((fromIntegral x - 19.5) ^ (2 :: Int) + (fromIntegral y - 14.5) ^ (2 :: Int) :: Double)) == (r :: Int)] in sum held / fromIntegral (length held)
        left n = total (paWater (painted (one 40 (Event 0 (brush (20, 15) 11 0.4) : [Event 1 (Dryer True) | n]))))
    total (paWater s) `shouldBe` 0
    maximum (map ring [7 .. 13]) `shouldSatisfy` (> 1.25 * (sum (map ring [1 .. 4]) / 4))
    left True `shouldSatisfy` (< 0.7 * left False)

  it "spreads further where the paper is wet" $ do
    let painting before = painted (one 400 (before ++ [Event 5 (brush (20, 15) 6 0.6)]))
        reached s = length (filter (> 0.01) (cells (head'' (paint s))))
    reached (painting [Event 0 (clear (20, 15) 18 0.6)]) `shouldSatisfy` (> reached (painting []))

  it "has the same tooth on a finer grid" $ do
    let paper = pPapers p M.! "medium"
        coarser = shHeight (sheetOf p (one 1 []))
    at coarser 7 9 `shouldBe` toothAt paper 3 (7.5, 9.5)

  it "reads a recording of the first release" $ do
    let old slot = "{\"version\":1,\"cells\":[8,8],\"scale\":1,\"seed\":1,\"paper\":\"medium\",\"palette\":[\"ultramarine\"],\"walls\":[],\"steps\":5,\"events\":[{\"step\":2,\"kind\":\"drop\",\"at\":[4,4],\"radius\":2,\"slot\":" <> slot <> ",\"amount\":1}]}"
    map evStep . reEvents <$> parseRecording (old "0") `shouldBe` Right [4]
    either (const True) (const False) (parseRecording (old "1")) `shouldBe` True

  it "refuses what it cannot paint" $ do
    let with event = parseRecording ("{\"version\":2,\"cells\":[8,8],\"scale\":1,\"seed\":1,\"paper\":\"medium\",\"walls\":[],\"steps\":5,\"events\":[" <> event <> "]}")
        refused = either (const True) (const False) . with
    refused "{\"step\":0,\"kind\":\"tilt\",\"tilt\":[0,15]}" `shouldBe` False
    refused "{\"step\":0,\"kind\":\"tilt\",\"tilt\":[70,70]}" `shouldBe` True
    refused "{\"step\":5,\"kind\":\"dryer\",\"on\":true}" `shouldBe` True
    refused "{\"step\":0,\"kind\":\"brush\",\"at\":[4,4],\"radius\":2,\"lean\":0,\"turn\":0,\"water\":0.5,\"pigment\":0.5,\"mix\":{}}" `shouldBe` True
    refused "{\"step\":0,\"kind\":\"salt\"}" `shouldBe` True

  describe "Watercolor.Runs" $ modifyMaxSuccess (const 200) $ do
    let start seed = startRun (pRuns p) 1 (Start (50, 40) 0.7 [1, 0.5, 0.2, 0.1, 0.1, 0.1, 0.3] seed)
        way tilt wall = follow (0 :: Int) . (: [])
          where
            follow n runs
              | null runs || n > 4000 = []
              | otherwise = let (runs', traces) = moveRuns (pRuns p) 1 tilt wall (100, 200) runs in map trTo traces ++ follow (n + 1) runs'
        line y0 _ y = if y == y0 then 1 else 0
    prop "no run enters a closed line" $ \seed -> forAll (chooseInt (45, 120)) $ \y0 ->
      all ((< fromIntegral y0) . snd) (way (0, 60) (line y0) (start seed))
    prop "a run always comes to an end, and never climbs" $ \seed -> forAll (choose (5, 80)) $ \degrees ->
      let ys = map snd (way (0, degrees) (\_ _ -> 0) (start seed)) in length ys < 4000 && and (zipWith (\a b -> b >= a) ys (drop 1 ys))
  where
    head' = foldr const 0
    head'' = foldr const (error "no paint")
