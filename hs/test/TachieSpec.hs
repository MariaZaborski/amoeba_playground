{-# LANGUAGE OverloadedStrings #-}

module TachieSpec (spec) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Tachie.Diff
import Amoeba.Tachie.Motion
import Amoeba.Tachie.Sway
import qualified Data.ByteString as B
import Data.Int (Int64)
import Data.Word (Word8)
import Test.Hspec
import Test.QuickCheck

genRequest :: Gen TachieRequest
genRequest = do
  duration <- choose (3000000, 12000000)
  poses <- chooseInt (2, 30)
  seed <- arbitraryBoundedIntegral
  let amount = oneof [pure 0, choose (0, 1)]
  hold <- oneof [pure 0, choose (0, 0.02)]
  TachieRequest duration poses hold seed <$> amount <*> amount <*> amount <*> arbitrary <*> arbitrary

forRequests :: Testable p => (TachieRequest -> p) -> Property
forRequests = forAll genRequest

-- | How long each frame lasts.
lengths :: TachieRequest -> [TachieFrame] -> [Int64]
lengths r fs = zipWith (-) (drop 1 (map frTime fs) ++ [reqDuration r]) (map frTime fs)

-- | A small picture and changes to it: rectangles in other colors.
data Drawings = Drawings Int Int B.ByteString B.ByteString
  deriving (Show)

instance Arbitrary Drawings where
  arbitrary = do
    w <- chooseInt (1, 40)
    h <- chooseInt (1, 40)
    colors <- vectorOf 4 (vectorOf 4 arbitrary) :: Gen [[Word8]]
    let boxes n = vectorOf n ((,,,,) <$> chooseInt (0, w) <*> chooseInt (0, h) <*> chooseInt (0, 12) <*> chooseInt (0, 12) <*> elements colors)
        draw bs = B.pack (concat [head ([c | (x0, y0, bw, bh, c) <- bs, x >= x0, x < x0 + bw, y >= y0, y < y0 + bh] ++ [head colors]) | y <- [0 .. h - 1], x <- [0 .. w - 1]])
    under <- boxes 3
    over <- chooseInt (0, 3) >>= boxes
    pure (Drawings w h (draw under) (draw (over ++ under)))

spec :: Spec
spec = describe "Living Tachie" $ do
  describe "tachieFrames" $ do
    it "starts on the drawing as it is, and frames follow one another within the loop" $ forRequests $ \r ->
      let fs = tachieFrames r
          first = head fs
       in (first === TachieFrame 0 0 0 0 0 Rest Rest)
            .&&. conjoin [counterexample (show l) (l > 0) | l <- lengths r fs]
    it "ends where it starts: the last pose is no farther from the first than two neighbours are" $ forRequests $ \r ->
      -- One step of the breath is at most its steepest slope, pi/2 over 0.38 of a breath of at least 1.8 s.
      let fs = tachieFrames r
          step = pi / 2 / 0.38 * (1.05 / fromIntegral (min 30 (reqPoses r))) / 2.4
       in reqPoses r >= 8 ==> frBreath (last fs) <= step + reqHold r / 0.05 .&&. frEyes (last fs) === Rest .&&. frMouth (last fs) === Rest
    it "never repeats a frame, so that held poses cost nothing" $ forRequests $ \r ->
      let fs = map (\f -> f {frTime = 0}) (tachieFrames r) in conjoin (zipWith (\a b -> a =/= b) fs (drop 1 fs))
    it "keeps every value in its range" $ forRequests $ \r ->
      conjoin
        [ counterexample (show f) (all (\v -> v >= 0 && v <= reqBreath r + 1e-6) [frBreath f, frHead f] && abs (frLean f) <= reqLean r + 1e-6 && frWave f >= 0 && frWave f <= 1)
        | f <- tachieFrames r
        ]
    it "holds the body still when asked to" $ forRequests $ \r ->
      let fs = tachieFrames r {reqBreath = 0, reqLean = 0, reqWave = 0}
       in conjoin [(frBreath f, frHead f, frLean f, frWave f) === (0, 0, 0, 0) | f <- fs]
    it "leaves 2 to 5.2 s between blinks, also across the loop's seam" $ forRequests $ \r ->
      let onsets = blinkOnsets r
          gaps = zipWith (-) (drop 1 onsets ++ [head onsets + reqDuration r]) onsets
       in counterexample (show onsets) (all (\g -> g >= minGap && g <= maxGap) gaps && head onsets >= 700000 && last onsets <= reqDuration r - 700000)
    it "closes the eyes only through half-closed, and never for longer than a blink" $ forRequests $ \r ->
      let fs = tachieFrames r {reqBlinks = True}
          states = map frEyes fs
          closed = [l | (f, l) <- zip fs (lengths r fs), frEyes f == Full]
       in conjoin (zipWith (\a b -> counterexample (show (a, b)) (not ((a, b) `elem` [(Rest, Full), (Full, Rest)]))) states (drop 1 states))
            .&&. sum closed <= 90000 * 10
    it "never blinks or talks unless asked to" $ forRequests $ \r ->
      let fs = tachieFrames r {reqBlinks = False, reqTalks = False} in all (\f -> frEyes f == Rest && frMouth f == Rest) fs
    it "changes the mouth's shape at every step while talking, and closes it between phrases" $ forRequests $ \r ->
      let fs = tachieFrames r {reqBreath = 0, reqLean = 0, reqWave = 0, reqBlinks = False, reqTalks = True}
          open = [l | (f, l) <- zip fs (lengths r fs), frMouth f /= Rest]
       in counterexample (show (map frMouth fs)) (all (<= 240000) open && any (\(f, l) -> frMouth f == Rest && l >= 300000) (zip fs (lengths r fs)))
    it "pauses for 300 ms also after a phrase whose last shape ran over" $ do
      let r = TachieRequest 4231769 19 0 3560724969 0 0 0 False True
          fs = tachieFrames r
      maximum [l | (f, l) <- zip fs (lengths r fs), frMouth f == Rest] `shouldSatisfy` (>= 300000)
    it "breathes in faster than it breathes out" $ do
      breathCurve 0.38 `shouldBe` 1
      breathCurve 0.9 `shouldBe` 0

  describe "parseTachieRequest" $ do
    let request d p = "{\"version\":1,\"duration\":" <> d <> ",\"poses\":" <> p <> ",\"hold\":0,\"seed\":1,\"breath\":0.5,\"lean\":0,\"wave\":0,\"blinks\":true,\"talks\":false}"
        errorOf = either (\e -> Just (errCode e, errPath e)) (const Nothing)
    it "takes a loop of 3 to 12 s and 2 to 30 poses a second" $ do
      errorOf (parseTachieRequest (request "6000000" "8")) `shouldBe` Nothing
      errorOf (parseTachieRequest (request "2999999" "8")) `shouldBe` Just (BadValue, "duration")
      errorOf (parseTachieRequest (request "6000000" "31")) `shouldBe` Just (BadValue, "poses")
      errorOf (parseTachieRequest "{}") `shouldBe` Just (BadJson, "")

  describe "diffMask" $ do
    let compareThem (Drawings w h base variant) = diffMask (DiffRequest w h) base variant
        value b k c = let a = fromIntegral (B.index b (4 * k + 3)) :: Int in if c == 3 then a else (fromIntegral (B.index b (4 * k + c)) * a + 127) `div` 255
    it "covers every changed pixel, as these pictures are too small to hold specks" $ property $ \d@(Drawings w h base variant) ->
      case compareThem d of
        Left e -> counterexample (show e) False
        Right diff ->
          conjoin
            [ counterexample (show k) (B.index (diffMaskBytes diff) k === 255)
            | k <- [0 .. w * h - 1]
            , any (\c -> abs (value base k c - value variant k c) > threshold) [0 .. 3]
            ]
    it "covers nothing when nothing changed" $ property $ \(Drawings w h base _) ->
      fmap (\d -> (diffParts d, diffChanged d, B.all (== 0) (diffMaskBytes d))) (diffMask (DiffRequest w h) base base) === Right ([], 0, True)
    it "keeps each part's closing line inside its box" $ property $ \d ->
      either (const (property False)) (\diff -> conjoin [counterexample (show p) (partLine p >= fromIntegral y && partLine p <= fromIntegral (y + bh)) | p <- diffParts diff, let (_, y, _, bh) = partBox p]) (compareThem d)
    it "finds two eyes, drops a stray dot and closes the lids on the dark line" $ do
      let (w, h) = (600, 600)
          skin = [255, 230, 210, 255]
          ink = [30, 20, 40, 255]
          eye x0 x y = x >= x0 && x < x0 + 80 && y >= 200 && y < 260
          base = picture w h (\x y -> if eye 150 x y || eye 370 x y then [40, 140, 130, 255] else skin)
          closed = picture w h (\x y -> if (eye 150 x y || eye 370 x y) && y >= 246 && y < 252 then ink else if (x, y) == (5, 5) then ink else skin)
          Right diff = diffMask (DiffRequest w h) base closed
      map partBox (diffParts diff) `shouldBe` [(150, 200, 80, 60), (370, 200, 80, 60)]
      map partLine (diffParts diff) `shouldSatisfy` all (\l -> abs (l - 249) < 1)
      B.index (diffMaskBytes diff) (5 * w + 5) `shouldBe` 0
    it "refuses pictures of another size" $
      either errPath (const "") (diffMask (DiffRequest 2 2) (B.replicate 16 0) (B.replicate 12 0)) `shouldBe` "variant"

  describe "swayWeights" $ do
    let genCells = do
          w <- chooseInt (1, 30)
          h <- chooseInt (1, 30)
          let bytes = B.pack <$> vectorOf (w * h) (elements [0, 0, 255])
          (,,) (DiffRequest w h) <$> bytes <*> bytes
    it "leaves everything that was not painted where it is" $ forAll genCells $ \(r, painted, alpha) ->
      case swayWeights r painted alpha of
        Left e -> counterexample (show e) False
        Right weights -> conjoin [counterexample (show k) (B.index weights k === 0) | k <- [0 .. B.length alpha - 1], B.index alpha k > 0, B.index painted k == 0]
    it "holds a lock of hair at its root and moves its tip the most" $ do
      let (w, h) = (90, 90)
          lock x y = x >= 40 && x < 50 && y >= 20 && y < 80
          cells f = B.pack [if f x y then 255 else 0 | y <- [0 .. h - 1], x <- [0 .. w - 1 :: Int]]
          Right weights = swayWeights (DiffRequest w h) (cells lock) (cells (\x y -> lock x y || y < (20 :: Int)))
          down = [B.index weights (y * w + 45) | y <- [20 .. 79]]
      down `shouldBe` scanl1 max down
      (head down, last down) `shouldBe` (0, 255)
    it "refuses pictures of another size" $
      either errPath (const "") (swayWeights (DiffRequest 2 2) (B.replicate 4 0) (B.replicate 3 0)) `shouldBe` "alpha"
  where
    picture w h f = B.pack (concat [f x y | y <- [0 .. h - 1], x <- [0 .. w - 1 :: Int]]) :: B.ByteString
