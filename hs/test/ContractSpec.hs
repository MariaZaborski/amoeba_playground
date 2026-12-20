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
    it "gives a preset without lines.travel a travel of 0" $ do
      Just v <- decode <$> BL.readFile "../contract/presets/punch.json"
      fmap (map presetLinesTravel) (parsePresets (encode [overKey "lines" (dropKey "travel") v])) `shouldBe` Right [0]
    it "reads sakuga.json's lines.travel" $ do
      Right [p] <- parsePresets . wrapInArray <$> BL.readFile "../contract/presets/sakuga.json"
      presetLinesTravel p `shouldBe` 1.5
    it "rejects a lines.travel outside 0..4 at presets[0].lines.travel" $ do
      Just v <- decode <$> BL.readFile "../contract/presets/sakuga.json"
      let with x = codeAndPath (parsePresets (encode [overKey "lines" (overKey "travel" (const (toJSON (x :: Double)))) v]))
      (with (-0.1), with 4.5) `shouldBe` (Left (BadValue, "presets[0].lines.travel"), Left (BadValue, "presets[0].lines.travel"))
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
    it "rejects holds on a loop at holds" $
      editedStillPunch (setHolds [(0, 100000)]) `shouldFailWith` (BadValue, "holds")
    it "rejects 4 holds at holds" $
      editedStillPunch (asClip . setHolds [(0, 1), (41667, 1), (83333, 1), (125000, 1)]) `shouldFailWith` (BadValue, "holds")
    it "rejects a hold off the frame times at holds[0].at" $
      editedStillPunch (asClip . setHolds [(5, 100000)]) `shouldFailWith` (BadValue, "holds[0].at")
    it "rejects holds out of order at holds[1].at" $
      editedStillPunch (asClip . setHolds [(83333, 1), (41667, 1)]) `shouldFailWith` (BadValue, "holds[1].at")
    it "rejects a hold of 0 us at holds[0].durationUs" $
      editedStillPunch (asClip . setHolds [(0, 0)]) `shouldFailWith` (BadValue, "holds[0].durationUs")
    it "accepts two holds on a clip" $
      fmap (fmap (length . reqHolds)) (editedStillPunch (asClip . setHolds [(0, 500000), (83333, 1000000)])) `shouldReturn` Right 2
    it "rejects a shake strength of 3 at impacts[0].shake.strength" $
      editedStillPunch (setShake (shakeObject 3 1 "both" 1)) `shouldFailWith` (BadValue, "impacts[0].shake.strength")
    it "rejects a shake axis \"z\" at impacts[0].shake.axis" $
      editedStillPunch (setShake (shakeObject 1 1 "z" 1)) `shouldFailWith` (BadValue, "impacts[0].shake.axis")
    it "rejects a shake rate of 5 at impacts[0].shake.rate" $
      editedStillPunch (setShake (shakeObject 1 1 "x" 5)) `shouldFailWith` (BadValue, "impacts[0].shake.rate")
    it "reads a shake, and gives the preset's shake when there is none" $ do
      withShake <- editedStillPunch (setShake (shakeObject 1.5 0.5 "y" 2))
      plain <- editedStillPunch id
      (fmap (map impShake . reqImpacts) withShake, fmap (map impShake . reqImpacts) plain)
        `shouldBe` (Right [ShakeSettings 1.5 0.5 ShakeY 2], Right [defaultShake])
    it "reads a path and smooth, and gives a fixed point when there are none" $ do
      withPath <- editedStillPunch (setImpactKey "path" (pathKeys [(41667, 0.2, 0.3)]) . setImpactKey "smooth" (Bool True))
      plain <- editedStillPunch id
      let pathOf = fmap (map (\i -> (impPath i, impSmooth i)) . reqImpacts)
      (pathOf withPath, pathOf plain) `shouldBe` (Right [([(41667, (0.2, 0.3))], True)], Right [([], False)])
    it "rejects more than 16 path keys at impacts[0].path" $
      editedStillPunch (setImpactKey "path" (pathKeys [(t, 0.5, 0.5) | t <- [1 .. 17]])) `shouldFailWith` (BadValue, "impacts[0].path")
    it "rejects a path key at 0 or not after the key before" $ do
      editedStillPunch (setImpactKey "path" (pathKeys [(0, 0.5, 0.5)])) `shouldFailWith` (BadValue, "impacts[0].path[0].afterUs")
      editedStillPunch (setImpactKey "path" (pathKeys [(500, 0.5, 0.5), (500, 0.5, 0.5)])) `shouldFailWith` (BadValue, "impacts[0].path[1].afterUs")
    it "rejects a path key outside the picture at impacts[0].path[0].center" $
      editedStillPunch (setImpactKey "path" (pathKeys [(500, 1.5, 0.5)])) `shouldFailWith` (BadValue, "impacts[0].path[0].center")
    it "rejects a smooth that is not a boolean as badJson" $
      editedStillPunch (setImpactKey "smooth" (String "yes")) `shouldFailWith` (BadJson, "")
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

dropKey :: Key -> Value -> Value
dropKey k (Object o) = Object (KM.delete k o)
dropKey _ v = v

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

setHolds :: [(Int64, Int64)] -> Value -> Value
setHolds hs (Object o) = Object (KM.insert "holds" (toJSON [object ["at" .= at, "durationUs" .= d] | (at, d) <- hs]) o)
setHolds _ v = v

asClip :: Value -> Value
asClip = overKey "loops" (const (toJSON False))

shakeObject :: Double -> Double -> Text -> Int -> Value
shakeObject strength len axis rate = object ["strength" .= strength, "length" .= len, "axis" .= axis, "rate" .= rate]

setShake :: Value -> Value -> Value
setShake = setImpactKey "shake"

-- | Sets a field of the first impact.
setImpactKey :: Key -> Value -> Value -> Value
setImpactKey key value = overKey "impacts" $ \v -> case fromJSON v of
  Success (Object i : rest) -> toJSON (Object (KM.insert key value i) : rest)
  _ -> v

pathKeys :: [(Int64, Double, Double)] -> Value
pathKeys ks = toJSON [object ["afterUs" .= t, "center" .= [x, y]] | (t, x, y) <- ks]

repeatImpact :: Int -> Value -> Value
repeatImpact n = overKey "impacts" $ \v -> case fromJSON v of
  Success (x : _) -> toJSON (replicate n (x :: Value))
  _ -> v
