{-# LANGUAGE OverloadedStrings #-}

module ContractSpec (spec) where

import Amoeba.Contract
import Amoeba.Contract.Validate
import Data.Aeson (Result (..), Value (..), decode, encode, fromJSON, object, toJSON, (.=))
import Data.Aeson.Key (Key)
import qualified Data.Aeson.KeyMap as KM
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import Data.Text (Text)
import Test.Hspec

spec :: Spec
spec = do
  describe "parsePresets" $ do
    it "reads punch.json" $ do
      Right [p] <- parsePresets . wrapInArray <$> BL.readFile "../contract/presets/punch.json"
      presetId p `shouldBe` "punch"
    it "gives punch.json, which has no smear, a smear of 0" $ do
      Right [p] <- parsePresets . wrapInArray <$> BL.readFile "../contract/presets/punch.json"
      presetSmearMax p `shouldBe` 0
    it "reads sakuga.json with its light and shadow flashes and its smear" $ do
      Right [p] <- parsePresets . wrapInArray <$> BL.readFile "../contract/presets/sakuga.json"
      (map flashStyle (presetFlashes p), presetSmearMax p)
        `shouldBe` ([FlashLight, FlashLight, FlashShadow, FlashShadow], 0.6)
    it "reads flare.json and silhouette.json" $ do
      ids <- mapM (\f -> fmap (map presetId) . parsePresets . wrapInArray <$> BL.readFile ("../contract/presets/" <> f)) ["flare.json", "silhouette.json"]
      ids `shouldBe` [Right ["flare"], Right ["silhouette"]]
    it "rejects a smear max of 1.5 at presets[0].smear.max" $ do
      Just v <- decode <$> BL.readFile "../contract/presets/sakuga.json"
      codeAndPath (parsePresets (encode [overKey "smear" (overKey "max" (const (toJSON (1.5 :: Double)))) v]))
        `shouldBe` Left (BadValue, "presets[0].smear.max")
    it "rejects a flash style it does not know with badJson" $ do
      Just v <- decode <$> BL.readFile "../contract/presets/punch.json"
      codeAndPath (parsePresets (encode [overKey "flashes" (const (toJSON [object ["frame" .= (0 :: Int), "style" .= ("glow" :: Text)]])) v]))
        `shouldBe` Left (BadJson, "")
  describe "parseRequest" $ do
    it "accepts still-punch" $ withPunch $ \ps -> do
      r <- parseRequest ps <$> BL.readFile "../contract/examples/still-punch.request.json"
      fmap frameCount r `shouldBe` Right 48
    it "rejects version 2 with badVersion at version" $
      "bad-version" `failsWith` (BadVersion, "version")
    it "rejects a fractional frame time with badJson" $
      "bad-times" `failsWith` (BadJson, "")
    it "rejects text that is not JSON with badJson" $ withPunch $ \ps ->
      codeAndPath (parseRequest ps "{nope") `shouldBe` Left (BadJson, "")
    it "rejects an unknown preset at impacts[0].preset" $
      editedStillPunch (setPreset "kick") `shouldFailWith` (UnknownPreset, "impacts[0].preset")
    it "rejects intensity 1.5 at impacts[0].sliders.intensity" $
      editedStillPunch (setIntensity 1.5) `shouldFailWith` (BadValue, "impacts[0].sliders.intensity")
    it "rejects frame times that do not increase at frameTimes[2]" $
      editedStillPunch (setFrameTimes [0, 41667, 41667]) `shouldFailWith` (BadValue, "frameTimes[2]")
    it "rejects a duration not beyond the last frame at duration" $
      editedStillPunch (setDuration 1958333) `shouldFailWith` (BadValue, "duration")
    it "rejects an empty frameTimes at frameTimes" $
      editedStillPunch (setFrameTimes []) `shouldFailWith` (BadValue, "frameTimes")
    it "rejects 65 impacts at impacts" $
      editedStillPunch (repeatImpact 65) `shouldFailWith` (BadValue, "impacts")
    it "accepts a 60 s clip at 60 fps (3600 frames), and rejects 4001 frames" $ do
      let times :: Int64 -> Int64 -> [Int64]
          times fps n = map (\i -> (i * 1000000) `div` fps) [0 .. n - 1]
      fmap (fmap frameCount) (editedStillPunch (setFrameTimes (times 60 3600) . setDuration 60000000)) `shouldReturn` Right 3600
      editedStillPunch (setFrameTimes (times 100 4001) . setDuration 41000000) `shouldFailWith` (BadValue, "frameTimes")

-- Helpers ------------------------------------------------------------------

frameCount :: Request -> Int
frameCount = length . reqFrameTimes

wrapInArray :: BL.ByteString -> BL.ByteString
wrapInArray b = "[" <> b <> "]"

withPunch :: ([Preset] -> IO a) -> IO a
withPunch action = do
  bytes <- BL.readFile "../contract/presets/punch.json"
  either (fail . show) action (parsePresets (wrapInArray bytes))

codeAndPath :: Either ContractError a -> Either (ErrorCode, Text) a
codeAndPath = either (\e -> Left (errCode e, errPath e)) Right

shouldFailWith :: IO (Either ContractError a) -> (ErrorCode, Text) -> Expectation
shouldFailWith run expected = do
  r <- run
  either (\e -> (errCode e, errPath e) `shouldBe` expected)
         (const (expectationFailure "expected a failure, got a valid request")) r

failsWith :: FilePath -> (ErrorCode, Text) -> Expectation
failsWith name expected =
  (withPunch $ \ps -> parseRequest ps <$> BL.readFile ("../contract/examples/" <> name <> ".request.json"))
    `shouldFailWith` expected

-- | Decode still-punch, change it, encode it again and parse the result.
editedStillPunch :: (Value -> Value) -> IO (Either ContractError Request)
editedStillPunch edit = withPunch $ \ps -> do
  Just v <- decode <$> BL.readFile "../contract/examples/still-punch.request.json"
  pure (parseRequest ps (encode (edit v)))

overKey :: Key -> (Value -> Value) -> Value -> Value
overKey k f (Object o) = maybe (Object o) (\x -> Object (KM.insert k (f x) o)) (KM.lookup k o)
overKey _ _ v = v

overFirst :: (Value -> Value) -> Value -> Value
overFirst f v = case fromJSON v of
  Success (x : xs) -> toJSON (f x : xs :: [Value])
  _ -> v

setPreset :: Text -> Value -> Value
setPreset p = overKey "impacts" (overFirst (overKey "preset" (const (String p))))

setIntensity :: Double -> Value -> Value
setIntensity x = overKey "impacts" (overFirst (overKey "sliders" (overKey "intensity" (const (toJSON x)))))

setFrameTimes :: [Int64] -> Value -> Value
setFrameTimes ts = overKey "frameTimes" (const (toJSON ts))

setDuration :: Int64 -> Value -> Value
setDuration d = overKey "duration" (const (toJSON d))

repeatImpact :: Int -> Value -> Value
repeatImpact n = overKey "impacts" $ \v -> case fromJSON v of
  Success (x : _) -> toJSON (replicate n (x :: Value))
  _ -> v
