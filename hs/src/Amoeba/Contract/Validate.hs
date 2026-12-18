{-# LANGUAGE OverloadedStrings #-}

-- | Reading presets and requests from JSON, following the validation table of
-- contract/README.md in its stated order. Nothing here throws: every failure
-- is a 'ContractError' with a code and the path of the bad field.
module Amoeba.Contract.Validate
  ( parsePresets
  , parseRequest
  , parseTiming
  , parseLink
  , errorCodeText
  , ContractError
  , errCode
  , errPath
    -- * Shared with the other requests' readers
  , decodeWith
  , safeInt
  , finiteNumber
  , inUnit
  , badValue
  , maxSeed
  ) where

import Amoeba.Contract
import Control.Monad (forM, forM_, unless, when)
import Data.Aeson (Object, Value, eitherDecode, parseJSON, withObject, withText, (.:), (.:?))
import Data.Aeson.Types (Parser, explicitParseField, explicitParseFieldMaybe, parseEither)
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import Data.List (find)
import Data.List.NonEmpty (NonEmpty (..))
import qualified Data.List.NonEmpty as NE
import Data.Maybe (fromMaybe)
import Data.Text (Text)
import qualified Data.Text as T

-- Limits from the validation table.
maxFrames, maxImpacts, maxHolds, maxPathKeys :: Int
maxFrames = 4000
maxImpacts = 64
maxHolds = 3
maxPathKeys = 16

maxDurationUs, maxSeed, maxSafeInt :: Int64
maxDurationUs = 61000000
maxSeed = 4294967295
-- | The largest integer JavaScript holds exactly. The web side rejects larger
-- ones as malformed JSON, so this side does too.
maxSafeInt = 9007199254740991

-- Presets ------------------------------------------------------------------

-- | A JSON array of presets.
parsePresets :: BL.ByteString -> Either ContractError [Preset]
parsePresets bytes = do
  presets <- decodeWith (\v -> parseJSON v >>= mapM presetParser) bytes
  forM_ (zip [0 ..] presets) checkPreset
  pure presets

presetParser :: Value -> Parser Preset
presetParser = withObject "Preset" $ \o -> do
  spanUs <- o .: "spanUs"
  lines' <- o .: "lines"
  shake <- o .: "shake"
  zoom <- o .: "zoom"
  smear <- o .:? "smear"
  (smearAmount, smearMax) <- case smear of
    Nothing -> pure (curve [(0, 0)] Linear, 0)
    Just m -> (,) <$> explicitParseField curveParser m "amount" <*> explicitParseField finiteNumber m "max"
  Preset
    <$> o .: "id"
    <*> explicitParseField safeInt spanUs "min"
    <*> explicitParseField safeInt spanUs "max"
    <*> (o .: "flashes" >>= mapM flashParser)
    <*> explicitParseField linesKindParser lines' "kind"
    <*> explicitParseField curveParser lines' "amount"
    <*> explicitParseField finiteNumber lines' "spinTurns"
    <*> (fromMaybe 0 <$> explicitParseFieldMaybe finiteNumber lines' "travel")
    <*> explicitParseField curveParser shake "amount"
    <*> explicitParseField finiteNumber shake "amplitude"
    <*> explicitParseField curveParser zoom "amount"
    <*> explicitParseField finiteNumber zoom "max"
    <*> pure smearAmount
    <*> pure smearMax

flashParser :: Value -> Parser Flash
flashParser = withObject "Flash" $ \o ->
  Flash <$> explicitParseField safeInt o "frame" <*> explicitParseField styleParser o "style"

-- | A preset may only add flashes, so "none" is not accepted here.
styleParser :: Value -> Parser FlashStyle
styleParser = withText "style" $ \t -> case t of
  "invert" -> pure FlashInvert
  "highContrast" -> pure FlashHighContrast
  "light" -> pure FlashLight
  "shadow" -> pure FlashShadow
  _ -> fail "unknown flash style"

linesKindParser :: Value -> Parser LinesKind
linesKindParser = withText "kind" $ \t -> case t of
  "focus" -> pure LinesFocus
  _ -> fail "unknown lines kind"

curveParser :: Value -> Parser Curve
curveParser = withObject "Curve" $ \o ->
  Curve <$> (o .: "keys" >>= mapM keyParser) <*> explicitParseField easeParser o "ease"
  where
    keyParser v = do
      pair <- parseJSON v
      case pair of
        [u, w] -> (,) <$> finiteNumber u <*> finiteNumber w
        _ -> fail "a curve key is [u, v]"

easeParser :: Value -> Parser Ease
easeParser = withText "ease" $ \t -> case t of
  "linear" -> pure Linear
  "outQuad" -> pure OutQuad
  "outCubic" -> pure OutCubic
  _ -> fail "unknown ease"

checkPreset :: (Int, Preset) -> Either ContractError ()
checkPreset (i, p) = do
  when (presetSpanMin p < 0 || presetSpanMax p < presetSpanMin p) $
    badValue (field "spanUs") "expected 0 <= min <= max"
  forM_ (zip [0 :: Int ..] (presetFlashes p)) $ \(j, fl) ->
    when (flashFrame fl < 0) $
      badValue (field ("flashes" <> index j <> ".frame")) "expected a frame offset of 0 or more"
  checkCurve (field "lines.amount") (presetLinesAmount p)
  unless (presetLinesTravel p >= 0 && presetLinesTravel p <= 4) $
    badValue (field "lines.travel") "expected 0 to 4"
  checkCurve (field "shake.amount") (presetShakeAmount p)
  checkCurve (field "zoom.amount") (presetZoomAmount p)
  checkCurve (field "smear.amount") (presetSmearAmount p)
  unless (inUnit (presetSmearMax p)) $
    badValue (field "smear.max") "expected 0 to 1"
  where
    field name = "presets" <> index i <> "." <> name

checkCurve :: Text -> Curve -> Either ContractError ()
checkCurve path c =
  unless (validKeys (curveKeys c)) $
    badValue path "keys must be non-empty, with u strictly increasing in 0..1 and v in 0..1"
  where
    validKeys ks =
      not (null ks)
        && all (\(u, v) -> inUnit u && inUnit v) ks
        && and (zipWith (\(u0, _) (u1, _) -> u0 < u1) ks (drop 1 ks))

-- Requests -----------------------------------------------------------------

-- | A request as it arrives: the right JSON types, nothing else checked yet.
data RawRequest = RawRequest
  { rawVersion :: Int64
  , rawFrameTimes :: [Int64]
  , rawDuration :: Int64
  , rawLoops :: Bool
  , rawSeed :: Int64
  , rawIntense :: Bool
  , rawImpacts :: [RawImpact]
  , rawHolds :: [(Int64, Int64)] -- ^ at, durationUs
  }

data RawImpact = RawImpact
  { rawAt :: Int64
  , rawPreset :: Text
  , rawIntensity :: Double
  , rawLength :: Double
  , rawCenter :: [Double]
  , rawShake :: Maybe RawShake
  , rawPath :: [(Int64, [Double])] -- ^ afterUs, center
  , rawSmooth :: Bool
  }

data RawShake = RawShake
  { rawStrength :: Double
  , rawShakeLength :: Double
  , rawAxis :: Text
  , rawRate :: Int64
  }

rawRequestParser :: Value -> Parser RawRequest
rawRequestParser = withObject "Request" $ \o ->
  RawRequest
    <$> explicitParseField safeInt o "version"
    <*> (o .: "frameTimes" >>= mapM safeInt)
    <*> explicitParseField safeInt o "duration"
    <*> o .: "loops"
    <*> explicitParseField safeInt o "seed"
    <*> o .: "intense"
    <*> (o .: "impacts" >>= mapM rawImpactParser)
    <*> (o .:? "holds" >>= maybe (pure []) (mapM rawHoldParser))

rawHoldParser :: Value -> Parser (Int64, Int64)
rawHoldParser = withObject "Hold" $ \o ->
  (,) <$> explicitParseField safeInt o "at" <*> explicitParseField safeInt o "durationUs"

rawShakeParser :: Value -> Parser RawShake
rawShakeParser = withObject "Shake" $ \o ->
  RawShake
    <$> explicitParseField finiteNumber o "strength"
    <*> explicitParseField finiteNumber o "length"
    <*> o .: "axis"
    <*> explicitParseField safeInt o "rate"

rawImpactParser :: Value -> Parser RawImpact
rawImpactParser = withObject "Impact" $ \o -> do
  sliders <- o .: "sliders" :: Parser Object
  RawImpact
    <$> explicitParseField safeInt o "at"
    <*> o .: "preset"
    <*> explicitParseField finiteNumber sliders "intensity"
    <*> explicitParseField finiteNumber sliders "length"
    <*> (o .: "center" >>= mapM finiteNumber)
    <*> (o .:? "shake" >>= traverse rawShakeParser)
    <*> (o .:? "path" >>= maybe (pure []) (mapM rawPathKeyParser))
    <*> (fromMaybe False <$> o .:? "smooth")

rawPathKeyParser :: Value -> Parser (Int64, [Double])
rawPathKeyParser = withObject "PathKey" $ \o ->
  (,) <$> explicitParseField safeInt o "afterUs" <*> (o .: "center" >>= mapM finiteNumber)

-- | Validates a request against the given presets. The first failure, in the
-- order of the contract's table, is the one reported.
parseRequest :: [Preset] -> BL.ByteString -> Either ContractError Request
parseRequest presets bytes = do
  raw <- decodeWith rawRequestParser bytes
  when (rawVersion raw /= 1) $
    Left (ContractError BadVersion "version" "expected version 1")
  lastTime <- checkFrameTimes (rawFrameTimes raw)
  let duration = rawDuration raw
  when (duration <= lastTime || duration > maxDurationUs) $
    badValue "duration" "duration must exceed the last frame time and be at most 61 s"
  let seed = rawSeed raw
  when (seed < 0 || seed > maxSeed) $
    badValue "seed" "seed must fit in 32 bits"
  when (length (rawImpacts raw) > maxImpacts) $
    badValue "impacts" ("at most " <> showText maxImpacts <> " impacts")
  impacts <- traverse (checkImpact presets lastTime) (zip [0 ..] (rawImpacts raw))
  holds <- checkHolds (rawLoops raw) (rawFrameTimes raw) (rawHolds raw)
  pure
    Request
      { reqFrameTimes = rawFrameTimes raw
      , reqDuration = duration
      , reqLoops = rawLoops raw
      , reqSeed = fromIntegral seed
      , reqIntense = rawIntense raw
      , reqImpacts = impacts
      , reqHolds = holds
      }

-- | Holds: clips only, at most 'maxHolds', each on a frame time, in order,
-- lasting 1 to 1000000 us.
checkHolds :: Bool -> [Int64] -> [(Int64, Int64)] -> Either ContractError [Hold]
checkHolds loops times raw = do
  when (loops && not (null raw)) $
    badValue "holds" "holds are for clips, not loops"
  checkHoldList (`elem` times) "a hold starts on a frame time, after the hold before it" raw

-- | At most 'maxHolds', each starting where @allowed@ says, in order, lasting
-- 1 to 1000000 us.
checkHoldList :: (Int64 -> Bool) -> Text -> [(Int64, Int64)] -> Either ContractError [Hold]
checkHoldList allowed atMessage raw = do
  when (length raw > maxHolds) $
    badValue "holds" ("at most " <> showText maxHolds <> " holds")
  forM_ (zip3 [0 :: Int ..] raw (Nothing : map (Just . fst) raw)) $ \(k, (at, duration), previous) -> do
    unless (allowed at && maybe True (< at) previous) $
      badValue ("holds" <> index k <> ".at") atMessage
    when (duration < 1 || duration > 1000000) $
      badValue ("holds" <> index k <> ".durationUs") "expected 1 to 1000000"
  pure [Hold at duration | (at, duration) <- raw]

-- | Checks the frame times and returns the last one.
checkFrameTimes :: [Int64] -> Either ContractError Int64
checkFrameTimes times = case times of
  t0 : rest | length times <= maxFrames -> do
    when (t0 /= 0) $
      badValue "frameTimes[0]" "the first frame time must be 0"
    forM_ (zip3 [1 :: Int ..] times rest) $ \(i, previous, current) ->
      when (current <= previous) $
        badValue ("frameTimes" <> index i) "frame times must increase"
    pure (NE.last (t0 :| rest))
  _ -> badValue "frameTimes" ("expected 1 to " <> showText maxFrames <> " frame times")

checkImpact :: [Preset] -> Int64 -> (Int, RawImpact) -> Either ContractError Impact
checkImpact presets lastTime (k, raw) = do
  when (rawAt raw < 0 || rawAt raw > lastTime) $
    badValue (field "at") "impact must fall within the frames"
  preset <- case find ((== rawPreset raw) . presetId) presets of
    Just p -> Right p
    Nothing -> Left (ContractError UnknownPreset (field "preset") ("no preset \"" <> rawPreset raw <> "\""))
  unless (inUnit (rawIntensity raw)) $
    badValue (field "sliders.intensity") "expected 0 to 1"
  unless (inUnit (rawLength raw)) $
    badValue (field "sliders.length") "expected 0 to 1"
  center <- case rawCenter raw of
    [x, y] | inUnit x && inUnit y -> Right (x, y)
    _ -> badValue (field "center") "expected two numbers from 0 to 1"
  path <- checkPath (rawPath raw)
  shake <- maybe (Right defaultShake) checkShake (rawShake raw)
  pure (Impact (rawAt raw) preset (rawIntensity raw) (rawLength raw) center shake path (rawSmooth raw))
  where
    -- Each key comes later than the one before; the impact's own center is
    -- the key at 0.
    checkPath keys = do
      when (length keys > maxPathKeys) $
        badValue (field "path") ("at most " <> showText maxPathKeys <> " path keys")
      forM (zip3 [0 :: Int ..] keys (0 : map fst keys)) $ \(j, (after, xy), previous) -> do
        unless (after > previous && after <= maxDurationUs) $
          badValue (field ("path" <> index j <> ".afterUs")) "expected more than the key before (and than 0), at most 61000000"
        case xy of
          [x, y] | inUnit x && inUnit y -> Right (after, (x, y))
          _ -> badValue (field ("path" <> index j <> ".center")) "expected two numbers from 0 to 1"
    checkShake s = do
      unless (rawStrength s >= 0 && rawStrength s <= 2) $
        badValue (field "shake.strength") "expected 0 to 2"
      unless (inUnit (rawShakeLength s)) $
        badValue (field "shake.length") "expected 0 to 1"
      axis <- case rawAxis s of
        "both" -> Right ShakeBoth
        "x" -> Right ShakeX
        "y" -> Right ShakeY
        _ -> badValue (field "shake.axis") "expected \"both\", \"x\" or \"y\""
      unless (rawRate s >= 1 && rawRate s <= 4) $
        badValue (field "shake.rate") "expected 1 to 4"
      pure (ShakeSettings (rawStrength s) (rawShakeLength s) axis (fromIntegral (rawRate s)))
    field name = "impacts" <> index k <> "." <> name

-- Links --------------------------------------------------------------------

-- | The frames a link is read for. Errors carry paths under @timing.@: a bad
-- timing is a bug in the page, not in the link.
parseTiming :: BL.ByteString -> Either ContractError Timing
parseTiming bytes = either (Left . underTiming) Right $ do
  (times, duration, loops) <- decodeWith timingParser bytes
  lastTime <- checkFrameTimes times
  when (duration <= lastTime || duration > maxDurationUs) $
    badValue "duration" "duration must exceed the last frame time and be at most 61 s"
  pure (Timing times duration loops)
  where
    timingParser = withObject "Timing" $ \o ->
      (,,) <$> (o .: "frameTimes" >>= mapM safeInt) <*> explicitParseField safeInt o "duration" <*> o .: "loops"
    underTiming e = e {errPath = if T.null (errPath e) then "timing" else "timing." <> errPath e}

-- | Validates the timeline part of a link (contract/README.md, "Preset
-- links"). Other fields, such as @web@, are left to the page. The version is
-- read first, so a link from a later version is a badVersion even when the
-- rest of it would not parse.
parseLink :: [Preset] -> BL.ByteString -> Either ContractError Link
parseLink presets bytes = do
  version <- decodeWith (withObject "Link" (\o -> explicitParseField safeInt o "version")) bytes
  when (version /= 1) $
    Left (ContractError BadVersion "version" "this link was made by a different version of the tool")
  (intense, rawImpacts', rawHolds') <- decodeWith linkParser bytes
  when (length rawImpacts' > maxImpacts) $
    badValue "impacts" ("at most " <> showText maxImpacts <> " impacts")
  impacts <- traverse (checkImpact presets maxDurationUs) (zip [0 ..] rawImpacts')
  holds <- checkHoldList (\at -> at >= 0 && at <= maxDurationUs) "a hold starts within 61 s, after the hold before it" rawHolds'
  pure (Link intense impacts holds)
  where
    linkParser = withObject "Link" $ \o ->
      (,,)
        <$> o .: "intense"
        <*> (o .: "impacts" >>= mapM rawImpactParser)
        <*> (o .:? "holds" >>= maybe (pure []) (mapM rawHoldParser))

-- Shared helpers -----------------------------------------------------------

-- | Decodes JSON text with the given parser; any failure is a badJson.
decodeWith :: (Value -> Parser a) -> BL.ByteString -> Either ContractError a
decodeWith parser bytes =
  case eitherDecode bytes >>= parseEither parser of
    Right a -> Right a
    Left why -> Left (ContractError BadJson "" (T.pack why))

-- | A JSON integer that JavaScript also holds exactly. A fractional number
-- fails here, which makes it a badJson.
safeInt :: Value -> Parser Int64
safeInt v = do
  n <- parseJSON v
  if n >= negate maxSafeInt && n <= maxSafeInt then pure n else fail "integer out of range"

-- | A number that is not infinite (JSON like 1e400 decodes to infinity).
finiteNumber :: Value -> Parser Double
finiteNumber v = do
  x <- parseJSON v
  if isInfinite x || isNaN x then fail "number out of range" else pure x

inUnit :: Double -> Bool
inUnit x = x >= 0 && x <= 1

badValue :: Text -> Text -> Either ContractError a
badValue path message = Left (ContractError BadValue path message)

index :: Int -> Text
index i = "[" <> showText i <> "]"

showText :: Show a => a -> Text
showText = T.pack . show
