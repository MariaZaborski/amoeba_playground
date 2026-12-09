{-# LANGUAGE OverloadedStrings #-}

-- | The types of Contract v1 (contract/README.md). Reading JSON lives in
-- "Amoeba.Contract.Validate"; this module only defines the values and how a
-- 'Result' is written back out.
module Amoeba.Contract
  ( -- * Presets
    FlashStyle (..)
  , Ease (..)
  , Curve (..)
  , curve
  , LinesKind (..)
  , Flash (..)
  , Preset (..)
    -- * Requests
  , Impact (..)
  , Request (..)
    -- * Results
  , LinesParams (..)
  , FrameParams (..)
  , Result (..)
    -- * Errors
  , ErrorCode (..)
  , ContractError (..)
  , errorCodeText
  ) where

import Data.Aeson (ToJSON (..), object, (.=))
import Data.Int (Int64)
import Data.Text (Text)
import Data.Word (Word32)

data FlashStyle = FlashNone | FlashInvert | FlashHighContrast
  deriving (Eq, Show)

data Ease = Linear | OutQuad | OutCubic
  deriving (Eq, Show)

-- | Keys @(u, v)@ with @u@ strictly increasing in 0..1 and @v@ in 0..1.
data Curve = Curve
  { curveKeys :: [(Double, Double)]
  , curveEase :: Ease
  }
  deriving (Eq, Show)

curve :: [(Double, Double)] -> Ease -> Curve
curve = Curve

data LinesKind = LinesNone | LinesFocus
  deriving (Eq, Show)

-- | A flash placed @flashFrame@ frames after the impact's anchor frame.
data Flash = Flash
  { flashFrame :: Int64
  , flashStyle :: FlashStyle
  }
  deriving (Eq, Show)

data Preset = Preset
  { presetId :: Text
  , presetSpanMin :: Int64 -- ^ microseconds
  , presetSpanMax :: Int64 -- ^ microseconds
  , presetFlashes :: [Flash]
  , presetLinesKind :: LinesKind
  , presetLinesAmount :: Curve
  , presetSpinTurns :: Double
  , presetShakeAmount :: Curve
  , presetShakeAmplitude :: Double
  , presetZoomAmount :: Curve
  , presetZoomMax :: Double
  }
  deriving (Eq, Show)

-- | A validated impact. It holds its preset itself, so code after validation
-- never has to handle an unknown preset id.
data Impact = Impact
  { impAt :: Int64 -- ^ microseconds
  , impPreset :: Preset
  , impIntensity :: Double
  , impLength :: Double
  , impCenter :: (Double, Double)
  }
  deriving (Eq, Show)

-- | A validated request: every rule of the contract's validation table holds.
data Request = Request
  { reqFrameTimes :: [Int64] -- ^ microseconds, strictly increasing, first is 0
  , reqDuration :: Int64 -- ^ microseconds, beyond the last frame time
  , reqLoops :: Bool
  , reqSeed :: Word32
  , reqIntense :: Bool
  , reqImpacts :: [Impact]
  }
  deriving (Eq, Show)

data LinesParams = LinesParams
  { linesKind :: LinesKind
  , linesCenter :: (Double, Double)
  , linesAmount :: Double
  , linesPhase :: Double
  , linesSeed :: Word32
  }
  deriving (Eq, Show)

-- | Everything the shader needs to draw one frame.
data FrameParams = FrameParams
  { frameFlash :: FlashStyle
  , frameLines :: LinesParams
  , frameShake :: (Double, Double)
  , frameZoom :: Double
  }
  deriving (Eq, Show)

data ErrorCode = BadJson | BadVersion | BadValue | UnknownPreset
  deriving (Eq, Show)

data ContractError = ContractError
  { errCode :: ErrorCode
  , errPath :: Text
  , errMessage :: Text -- ^ for people; tests compare code and path only
  }
  deriving (Eq, Show)

-- | Either the frames and the sorted indices of limited impacts, or an error.
data Result
  = ResultOk [FrameParams] [Int]
  | ResultError ContractError
  deriving (Eq, Show)

errorCodeText :: ErrorCode -> Text
errorCodeText BadJson = "badJson"
errorCodeText BadVersion = "badVersion"
errorCodeText BadValue = "badValue"
errorCodeText UnknownPreset = "unknownPreset"

instance ToJSON FlashStyle where
  toJSON FlashNone = "none"
  toJSON FlashInvert = "invert"
  toJSON FlashHighContrast = "highContrast"

instance ToJSON LinesKind where
  toJSON LinesNone = "none"
  toJSON LinesFocus = "focus"

instance ToJSON LinesParams where
  toJSON l =
    object
      [ "kind" .= linesKind l
      , "center" .= linesCenter l
      , "amount" .= linesAmount l
      , "phase" .= linesPhase l
      , "seed" .= linesSeed l
      ]

instance ToJSON FrameParams where
  toJSON f =
    object
      [ "flash" .= frameFlash f
      , "lines" .= frameLines f
      , "shake" .= frameShake f
      , "zoom" .= frameZoom f
      ]

instance ToJSON Result where
  toJSON (ResultOk frames limited) =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "frames" .= frames
      , "limited" .= [object ["impact" .= k, "reason" .= ("flashLimit" :: Text)] | k <- limited]
      ]
  toJSON (ResultError e) =
    object
      [ "ok" .= False
      , "error" .= object ["code" .= errorCodeText (errCode e), "path" .= errPath e, "message" .= errMessage e]
      ]
