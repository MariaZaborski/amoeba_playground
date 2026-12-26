{-# LANGUAGE OverloadedStrings #-}

module CelSpec (spec) where

import Amoeba.Cel
import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Data.List (isSubsequenceOf)
import Test.Hspec
import Test.QuickCheck

-- Valid requests, as the validation table of contract/README.md allows them.
genRequest :: Gen CelRequest
genRequest =
  CelRequest
    <$> arbitraryBoundedIntegral
    <*> chooseInt (1, 24)
    <*> chooseInt (1, 4)
    <*> chooseInt (24, 288)
    <*> choose (0, 8)
    <*> choose (0, 8)
    <*> choose (0, 1)
    <*> choose (0, 1)
    <*> choose (0, 1)

forRequests :: Testable p => (CelRequest -> p) -> Property
forRequests = forAll genRequest

frames :: CelRequest -> [CelFrame]
frames = resFrames . celFrames

weaves :: CelRequest -> [[Double]]
weaves r = [map (fst . cfWeave) (frames r), map (snd . cfWeave) (frames r)]

rms :: [Double] -> Double
rms xs = sqrt (sum (map (^ (2 :: Int)) xs) / fromIntegral (length xs))

-- | From each frame to the next, the last to the first included.
steps :: [Double] -> [Double]
steps xs = zipWith (-) (drop 1 xs ++ take 1 xs) xs

spec :: Spec
spec = describe "celFrames" $ do
  it "gives the same result for the same request" $ forRequests $ \r ->
    celFrames r === celFrames r

  describe "drawings" $ do
    it "holds each drawing for its frames, in order, and ends on a whole round" $ forRequests $ \r ->
      let shown = map cfDrawing (frames r)
          one = concatMap (replicate (reqHold r)) [0 .. reqDrawings r - 1]
          rounds = length shown `div` length one
       in if reqDrawings r == 1 then shown === replicate (reqLength r) 0 else shown === concat (replicate rounds one)
    it "lasts at least the asked length and less than one round more" $ forRequests $ \r ->
      let n = length (frames r)
          one = if reqDrawings r == 1 then 1 else reqDrawings r * reqHold r
       in n >= reqLength r .&&. n < reqLength r + one
    it "runs at 24 frames a second" $ forRequests $ \r ->
      let times = map cfTime (frames r) ++ [resDuration (celFrames r)]
       in times === [round (fromIntegral i * 1000000 / 24 :: Double) | i <- [0 .. length times - 1]]

  describe "shift" $ do
    it "never moves a cel that is not swapped" $ forRequests $ \r ->
      [(celOffset c, celRotation c) | c <- resCels (celFrames r {reqDrawings = 1})] === [((0, 0), 0)]
    it "keeps every cel within the shift, and its edge within half of it more" $ forRequests $ \r ->
      conjoin
        [ counterexample (show c) (sqrt (x * x + y * y) <= reqShift r + 1e-5 .&&. abs (celRotation c) * 720 <= reqShift r / 2 + 1e-3)
        | c <- resCels (celFrames r)
        , let (x, y) = celOffset c
        ]

  describe "weave" $ do
    it "has the asked size on each axis, and no drift" $ forRequests $ \r ->
      conjoin [abs (rms w - reqWeave r) < 1e-4 .&&. abs (sum w / fromIntegral (length w)) < 1e-4 | w <- weaves r]
    it "is slow: a frame moves less than a fresh random place would, also across the loop's end" $ forRequests $ \r ->
      let slow = r {reqWeave = max 0.1 (reqWeave r)}
       in conjoin [counterexample (show (rms (steps w) / rms w)) (rms (steps w) < 0.85 * rms w) | w <- weaves slow]

  describe "marks" $ do
    it "never takes a mark away or moves it as dust grows" $
      forAll genRequest $ \r -> forAll (choose (0, 1)) $ \a -> forAll (choose (0, 1)) $ \b ->
        let at x = celFrames r {reqCelDust = x, reqBackgroundDust = x}
            (less, more) = (at (min a b), at (max a b))
         in conjoin (zipWith (\c d -> property (celMarks c `isSubsequenceOf` celMarks d)) (resCels less) (resCels more))
              .&&. property (resBackground less `isSubsequenceOf` resBackground more)
    it "leaves everything clean at zero" $ forRequests $ \r ->
      let clean = celFrames r {reqCelDust = 0, reqBackgroundDust = 0, reqFilmDirt = 0}
       in (concatMap celMarks (resCels clean), resBackground clean, concatMap cfMarks (resFrames clean), concatMap cfScratches (resFrames clean)) === ([], [], [], [])
    it "leaves about half of the frames clean at half dirt" $
      let clean seed = [null (cfMarks f) | f <- frames (CelRequest seed 1 1 288 0 0 0 0 0.5)]
          all' = concatMap clean [1 .. 20]
          share = fromIntegral (length (filter id all')) / fromIntegral (length all') :: Double
       in share `shouldSatisfy` (\s -> s > 0.45 && s < 0.55)
    it "keeps every mark inside the picture, with a size and a strength" $ forRequests $ \r ->
      let res = celFrames r
          marks = resBackground res ++ concatMap celMarks (resCels res) ++ concatMap cfMarks (resFrames res)
          ok m = let (x, y) = markAt m in all (\v -> v >= 0 && v <= 1) [x, y, markStrength m] && markSize m > 0 && abs (markBend m) <= 1
       in conjoin [counterexample (show m) (ok m) | m <- marks]
    it "keeps cel scratches within 25 degrees of upright" $ forRequests $ \r ->
      conjoin [abs (markAngle m - pi / 2) <= 25 * pi / 180 | c <- resCels (celFrames r), m <- celMarks c, markKind m == Scratch]
    it "never fills a frame with dirt" $ forRequests $ \r ->
      conjoin [length (cfMarks f) <= 21 .&&. length (cfScratches f) <= 3 | f <- frames r]
    it "gives every frame its own grain" $ forRequests $ \r ->
      let seeds = map cfGrainSeed (frames r) in and (zipWith (/=) seeds (drop 1 seeds))

  describe "parseCelRequest" $ do
    it "reports the version before anything else" $
      errorOf (parseCelRequest (request "2" "0" "0")) `shouldBe` Just (BadVersion, "version")
    it "reports too many drawings at drawings" $
      errorOf (parseCelRequest (request "1" "25" "9")) `shouldBe` Just (BadValue, "drawings")
    it "reports a hold of nothing at hold" $
      errorOf (parseCelRequest (request "1" "2" "0")) `shouldBe` Just (BadValue, "hold")
    it "reports a fractional hold as badJson" $
      errorOf (parseCelRequest (request "1" "2" "1.5")) `shouldBe` Just (BadJson, "")
  where
    errorOf = either (\e -> Just (errCode e, errPath e)) (const Nothing)
    request version drawings hold =
      "{\"version\":" <> version <> ",\"seed\":1,\"drawings\":" <> drawings <> ",\"hold\":" <> hold
        <> ",\"length\":24,\"weave\":0,\"shift\":0,\"celDust\":0,\"backgroundDust\":0,\"filmDirt\":0}"
