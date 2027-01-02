{-# LANGUAGE OverloadedStrings #-}

-- | The JSON entry point: text in, text out. This is what the wasm module
-- exports to the page, so it is total: any bytes give a result, never an
-- exception.
module Amoeba.Api
  ( evaluateJson
  , readLinkJson
  , risoFramesJson
  , cutPlateJson
  , tachieMotionJson
  , diffMaskJson
  , swayWeightsJson
  , celFramesJson
  , waterBarrierJson
  ) where

import Amoeba.Cel (celFrames, parseCelRequest)
import Amoeba.Contract (Result (..))
import Amoeba.Contract.Validate (parseLink, parsePresets, parseRequest, parseTiming)
import Amoeba.Link (fitLink)
import Amoeba.Plate (cutPlate, parsePlateRequest, plateField)
import Amoeba.Riso (parseRisoRequest, risoFrames)
import Amoeba.Tachie.Diff (diffMask, diffMaskBytes, parseDiffRequest)
import Amoeba.Tachie.Sway (swayWeights)
import Amoeba.Tachie.Motion (parseTachieRequest, tachieMotion)
import Amoeba.Timeline (evaluate)
import Amoeba.Watercolor.Barrier (barrierBytes, parseBarrierRequest, waterBarrier)
import Data.Aeson (encode, object, (.=))
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL

-- | Presets array text and request text give result text.
evaluateJson :: BL.ByteString -> BL.ByteString -> BL.ByteString
evaluateJson presetsText requestText = encode (either ResultError id outcome)
  where
    outcome = do
      presets <- parsePresets presetsText
      request <- parseRequest presets requestText
      pure (evaluate presets request)

-- | Presets array text, timing text and link text give the link fitted to
-- that timing, or an error in the same shape as 'evaluateJson' gives.
readLinkJson :: BL.ByteString -> BL.ByteString -> BL.ByteString -> BL.ByteString
readLinkJson presetsText timingText linkText = either (encode . ResultError) encode outcome
  where
    outcome = do
      presets <- parsePresets presetsText
      timing <- parseTiming timingText
      link <- parseLink presets linkText
      pure (fitLink timing link)

-- | Riso request text gives the riso frames, or an error in the same shape as
-- 'evaluateJson' gives.
risoFramesJson :: BL.ByteString -> BL.ByteString
risoFramesJson requestText = either (encode . ResultError) (encode . risoFrames) (parseRisoRequest requestText)

-- | Plate request text and the drawing's alpha give the plate and its distance field, or an error in the same
-- shape as 'evaluateJson' gives and no field.
cutPlateJson :: BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)
cutPlateJson requestText alpha = either (\e -> (encode (ResultError e), B.empty)) (\p -> (encode p, plateField p)) outcome
  where
    outcome = parsePlateRequest requestText >>= \request -> cutPlate request alpha

-- | Tachie request text gives the loop's frames, or an error in the same shape as 'evaluateJson' gives.
tachieMotionJson :: BL.ByteString -> BL.ByteString
tachieMotionJson requestText = either (encode . ResultError) (encode . tachieMotion) (parseTachieRequest requestText)

-- | Cel request text gives the loop's frames and marks, or an error in the same shape as 'evaluateJson' gives.
celFramesJson :: BL.ByteString -> BL.ByteString
celFramesJson requestText = either (encode . ResultError) (encode . celFrames) (parseCelRequest requestText)

-- | Diff request text and the pixels of the base followed by the variant's give the parts that differ and the
-- mask, or an error in the same shape as 'evaluateJson' gives and no mask.
diffMaskJson :: BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)
diffMaskJson requestText pixels = either (\e -> (encode (ResultError e), B.empty)) (\d -> (encode d, diffMaskBytes d)) outcome
  where
    outcome = parseDiffRequest requestText >>= \request -> uncurry (diffMask request) (B.splitAt (B.length pixels `div` 2) pixels)

-- | What is painted and then the drawing's alpha, a byte per pixel each, and the weights out, in the same request
-- as a comparison's.
swayWeightsJson :: BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)
swayWeightsJson requestText pixels = either (\e -> (encode (ResultError e), B.empty)) (\bytes -> (encode done, bytes)) outcome
  where
    outcome = parseDiffRequest requestText >>= \request -> uncurry (swayWeights request) (B.splitAt (B.length pixels `div` 2) pixels)
    done = object ["ok" .= True, "version" .= (1 :: Int)]

-- | Barrier request text and the lineart's pixels give how many cells are walls and the mask, or an error in the
-- same shape as 'evaluateJson' gives and no mask.
waterBarrierJson :: BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)
waterBarrierJson requestText lineart = either (\e -> (encode (ResultError e), B.empty)) (\b -> (encode b, barrierBytes b)) outcome
  where
    outcome = parseBarrierRequest requestText >>= \request -> waterBarrier request lineart
