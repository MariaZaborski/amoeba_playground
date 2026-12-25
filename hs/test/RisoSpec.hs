{-# LANGUAGE OverloadedStrings #-}

module RisoSpec (spec) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Riso
import Test.Hspec
import Test.QuickCheck

-- Valid requests, as the validation table of contract/README.md allows them.
genRequest :: Gen RisoRequest
genRequest = do
  seed <- arbitraryBoundedIntegral
  wearSeed <- arbitraryBoundedIntegral
  frames <- chooseInt (1, 8)
  m <- choose (0, 16)
  folds <- choose (0, 1)
  tears <- choose (0, 1)
  inks <- chooseInt (1, 4)
  linePlate <- chooseInt (-1, inks - 1)
  pure (RisoRequest seed wearSeed frames m folds tears inks linePlate)

forRequests :: Testable p => (RisoRequest -> p) -> Property
forRequests = forAll genRequest

anchorOf :: RisoRequest -> Int
anchorOf r = max 0 (reqLinePlate r)

spec :: Spec
spec = describe "risoFrames" $ do
  it "gives the same result for the same request" $ forRequests $ \r ->
    risoFrames r === risoFrames r
  it "holds the anchor plate still in every frame" $ forRequests $ \r ->
    conjoin
      [ (plateOffset p, plateRotation p, plateStretch p) === ((0, 0), 0, 1)
      | plates <- resultFrames (risoFrames r)
      , let p = plates !! anchorOf r
      ]
  it "keeps every other plate within the misregistration and its jitter" $ forRequests $ \r ->
    let limit = reqMisregistration r * (1 + 0.09 * sqrt 2) + 1e-9
     in conjoin
          [ counterexample (show p) (sqrt (x * x + y * y) <= limit)
          | plates <- resultFrames (risoFrames r)
          , (i, p) <- zip [0 ..] plates
          , i /= anchorOf r
          , let (x, y) = plateOffset p
          ]
  it "gives one plate per ink in each of the requested frames" $ forRequests $ \r ->
    map length (resultFrames (risoFrames r)) === replicate (reqFrames r) (reqInks r)
  it "gives exactly one frame when the boil is off" $ forRequests $ \r ->
    length (resultFrames (risoFrames r {reqFrames = 1})) === 1
  it "never weakens or drops a crease as folds grow" $
    forAll genRequest $ \r -> forAll (choose (0, 1)) $ \a -> forAll (choose (0, 1)) $ \b ->
      let lo = resultCreases (risoFrames r {reqFolds = min a b})
          hi = resultCreases (risoFrames r {reqFolds = max a b})
       in length lo <= length hi
            .&&. conjoin [creaseWeight c <= creaseWeight d | (c, d) <- zip lo hi]
  it "has no creases on a new page" $ forRequests $ \r ->
    resultCreases (risoFrames r {reqFolds = 0}) === []
  it "has no torn corner at tears 0.45 or less" $
    forAll genRequest $ \r -> forAll (choose (0, 0.45)) $ \t ->
      resultTornCorner (risoFrames r {reqTears = t}) === Nothing
  it "tears a corner past tears 0.45" $
    forAll genRequest $ \r -> forAll (choose (0.46, 1)) $ \t ->
      maybe False ((`elem` [0 .. 3]) . cornerIndex) (resultTornCorner (risoFrames r {reqTears = t}))
  describe "parseRisoRequest" $ do
    it "reports a line plate past the inks in use at linePlate" $
      errorOf (parseRisoRequest (request "2" "2"))
        `shouldBe` Just (BadValue, "linePlate")
    it "accepts the last ink as the line plate" $
      fmap reqLinePlate (parseRisoRequest (request "2" "1")) `shouldBe` Right 1
    it "reports a fractional seed as badJson" $
      errorOf (parseRisoRequest "{\"version\":1,\"seed\":1.5,\"wearSeed\":1,\"frames\":1,\"misregistration\":0,\"folds\":0,\"tears\":0,\"inks\":1,\"linePlate\":0}")
        `shouldBe` Just (BadJson, "")
  where
    errorOf = either (\e -> Just (errCode e, errPath e)) (const Nothing)
    request inks linePlate =
      "{\"version\":1,\"seed\":1,\"wearSeed\":1,\"frames\":1,\"misregistration\":2,\"folds\":0,\"tears\":0,\"inks\":"
        <> inks
        <> ",\"linePlate\":"
        <> linePlate
        <> "}"
