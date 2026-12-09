{-# LANGUAGE OverloadedStrings #-}

module HashSpec (spec) where

import Amoeba.Hash (hash32, signed, unit)
import Control.Monad (forM_)
import Data.Aeson (FromJSON (..), eitherDecodeFileStrict, withObject, (.:))
import Data.Word (Word32)
import Test.Hspec
import Test.QuickCheck (property)

-- One row of contract/hash-vectors.json.
data Vector = Vector Word32 Word32 Word32 Word32 Word32

instance FromJSON Vector where
  parseJSON = withObject "Vector" $ \o ->
    Vector <$> o .: "seed" <*> o .: "a" <*> o .: "b" <*> o .: "c" <*> o .: "hash"

loadVectors :: FilePath -> IO [Vector]
loadVectors path = eitherDecodeFileStrict path >>= either fail pure

spec :: Spec
spec = describe "hash32" $ do
  it "matches every vector in contract/hash-vectors.json" $ do
    vectors <- loadVectors "../contract/hash-vectors.json"
    length vectors `shouldBe` 6
    forM_ vectors $ \(Vector s a b c expected) -> hash32 s a b c `shouldBe` expected
  it "unit is in [0, 1) and signed is in [-1, 1)" $ property $ \h ->
    let u = unit h; s = signed h in u >= 0 && u < 1 && s >= -1 && s < 1
  it "unit and signed stay below 1 at maxBound" $ do
    unit maxBound `shouldSatisfy` (< 1)
    signed maxBound `shouldSatisfy` (< 1)
  it "unit of the 20261203/0/5/1 vector is 0.45268894429318607" $
    unit 1944284211 `shouldBe` 0.45268894429318607
