-- | The JSON entry point: text in, text out. This is what the wasm module
-- exports to the page, so it is total: any bytes give a result, never an
-- exception.
module Amoeba.Api
  ( evaluateJson
  ) where

import Amoeba.Contract (Result (..))
import Amoeba.Contract.Validate (parsePresets, parseRequest)
import Amoeba.Timeline (evaluate)
import Data.Aeson (encode)
import qualified Data.ByteString.Lazy as BL

-- | Presets array text and request text give result text.
evaluateJson :: BL.ByteString -> BL.ByteString -> BL.ByteString
evaluateJson presetsText requestText = encode (either ResultError id outcome)
  where
    outcome = do
      presets <- parsePresets presetsText
      request <- parseRequest presets requestText
      pure (evaluate presets request)
