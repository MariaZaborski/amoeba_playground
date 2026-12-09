{-# LANGUAGE OverloadedStrings #-}

module ApiSpec (spec) where

import Amoeba.Api (evaluateJson)
import Amoeba.Contract (FlashStyle (..))
import Amoeba.Timeline.Flash (maxFlashesPerSecond)
import Data.Aeson (FromJSON, Result (..), Value (..), decode, fromJSON)
import Data.Aeson.Key (Key)
import qualified Data.Aeson.KeyMap as KM
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import Data.Maybe (fromMaybe)
import Data.Text (Text)
import Test.Hspec
import Test.QuickCheck (property)

spec :: Spec
spec = describe "evaluateJson" $ do
  it "returns ok with 48 frames for still-punch" $ do
    v <- resultOf "still-punch"
    (okOf v, framesLength v) `shouldBe` (True, 48)
  it "limits limit-crowded to 3 flashes per second and reports who was limited" $ do
    v <- resultOf "limit-crowded"
    maxFlashes <- maxFlashesOf "limit-crowded" v
    maxFlashes `shouldSatisfy` (<= 3)
    limitedOf v `shouldSatisfy` (not . null)
  it "does not limit intense-crowded" $ do
    v <- resultOf "intense-crowded"
    limitedOf v `shouldBe` []
    maxFlashes <- maxFlashesOf "intense-crowded" v
    maxFlashes `shouldSatisfy` (> 3)
  it "returns ok false with badVersion for bad-version" $ do
    v <- resultOf "bad-version"
    errorOf v `shouldBe` Just ("badVersion", "version")
  it "returns badJson for presets text that is not JSON" $
    errorOf (decodeValue (evaluateJson "nope" "{}")) `shouldBe` Just ("badJson", "")
  it "never throws on arbitrary bytes" $ property $ \a b ->
    BL.length (evaluateJson (BL.pack a) (BL.pack b)) > 0

-- Helpers ------------------------------------------------------------------

-- | The result of contract/examples/NAME.request.json with the punch preset.
resultOf :: FilePath -> IO Value
resultOf name = do
  preset <- BL.readFile "../contract/presets/punch.json"
  request <- BL.readFile (requestPath name)
  pure (decodeValue (evaluateJson ("[" <> preset <> "]") request))

requestPath :: FilePath -> FilePath
requestPath name = "../contract/examples/" <> name <> ".request.json"

decodeValue :: BL.ByteString -> Value
decodeValue = fromMaybe Null . decode

field :: Key -> Value -> Value
field k (Object o) = fromMaybe Null (KM.lookup k o)
field _ _ = Null

as :: FromJSON a => Value -> Maybe a
as v = case fromJSON v of
  Success a -> Just a
  Error _ -> Nothing

okOf :: Value -> Bool
okOf v = as (field "ok" v) == Just True

framesLength :: Value -> Int
framesLength v = maybe 0 length (as (field "frames" v) :: Maybe [Value])

limitedOf :: Value -> [Value]
limitedOf v = fromMaybe [] (as (field "limited" v))

errorOf :: Value -> Maybe (Text, Text)
errorOf v = (,) <$> as (field "code" e) <*> as (field "path" e)
  where
    e = field "error" v

-- | The most flashes in one second of a result, judged with the request's
-- own frame times and duration.
maxFlashesOf :: FilePath -> Value -> IO Int
maxFlashesOf name v = do
  Just request <- decode <$> BL.readFile (requestPath name)
  let times = fromMaybe [] (as (field "frameTimes" request)) :: [Int64]
      duration = fromMaybe 0 (as (field "duration" request)) :: Int64
      frames = fromMaybe [] (as (field "frames" v)) :: [Value]
      styles = [styleOf (as (field "flash" f)) | f <- frames]
  pure (maxFlashesPerSecond times duration styles)
  where
    styleOf :: Maybe Text -> FlashStyle
    styleOf (Just "invert") = FlashInvert
    styleOf (Just "highContrast") = FlashHighContrast
    styleOf _ = FlashNone
