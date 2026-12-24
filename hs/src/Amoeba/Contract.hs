{-# LANGUAGE OverloadedStrings #-}

-- | The types of Contract v1 (contract/README.md). Reading JSON lives in
-- "Amoeba.Contract.Validate"; this module only defines the values and how a
-- 'Result' or a 'LinkFit' is written back out.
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
  , ShakeAxis (..)
  , ShakeSettings (..)
  , defaultShake
  , Impact (..)
  , Hold (..)
  , Request (..)
    -- * Links
  , Timing (..)
  , Link (..)
  , LinkFit (..)
    -- * Results
  , LinesParams (..)
  , SmearParams (..)
  , noSmear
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

-- | 'FlashLight' and 'FlashShadow' are the two monochrome frames lit from the
-- impact point: light on black, and shadow on white.
data FlashStyle = FlashNone | FlashInvert | FlashHighContrast | FlashLight | FlashShadow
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
  , presetLinesTravel :: Double -- ^ 0..4 picture heights moved over the span; 0 when absent
  , presetShakeAmount :: Curve
  , presetShakeAmplitude :: Double
  , presetZoomAmount :: Curve
  , presetZoomMax :: Double
  , presetSmearAmount :: Curve -- ^ @[(0, 0)]@ when the preset has no smear
  , presetSmearMax :: Double -- ^ 0..1; 0 when the preset has no smear
  }
  deriving (Eq, Show)

-- | A validated impact. It holds its preset itself, so code after validation
-- never has to handle an unknown preset id.
data ShakeAxis = ShakeBoth | ShakeX | ShakeY
  deriving (Eq, Show)

-- | How one impact's camera shake differs from its preset's.
data ShakeSettings = ShakeSettings
  { shakeStrength :: Double -- ^ 0..2, times the preset's amplitude
  , shakeLength :: Double -- ^ 0..1, share of the impact's span the shake lasts
  , shakeAxis :: ShakeAxis
  , shakeRate :: Int -- ^ 1..4, frames each shake position is held
  }
  deriving (Eq, Show)

-- | The preset's shake, unchanged: what an impact without @shake@ gets.
defaultShake :: ShakeSettings
defaultShake = ShakeSettings 1 1 ShakeBoth 1

data Impact = Impact
  { impAt :: Int64 -- ^ microseconds
  , impPreset :: Preset
  , impIntensity :: Double
  , impLength :: Double
  , impCenter :: (Double, Double) -- ^ the point on the impact's own frame
  , impShake :: ShakeSettings
  , impPath :: [(Int64, (Double, Double))] -- ^ later points, microseconds after 'impAt', strictly increasing; empty keeps the point fixed
  , impSmooth :: Bool -- ^ a smooth curve through the points instead of straight lines
  }
  deriving (Eq, Show)

-- | One source frame shown for longer: the output gets longer by about
-- 'holdDuration'.
data Hold = Hold
  { holdAt :: Int64 -- ^ microseconds; a frame time of the request
  , holdDuration :: Int64 -- ^ microseconds, 1..1000000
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
  , reqHolds :: [Hold] -- ^ in order of 'holdAt'; empty for loops
  }
  deriving (Eq, Show)

-- | The frames a link is read for: those of the picture or clip open now.
data Timing = Timing
  { timingFrameTimes :: [Int64] -- ^ microseconds, strictly increasing, first is 0
  , timingDuration :: Int64
  , timingLoops :: Bool
  }
  deriving (Eq, Show)

-- | The timeline part of a shared preset link, validated on its own: impacts
-- may lie anywhere in 0..61 s and holds anywhere in order, because the link
-- does not know the frames it will be opened on.
data Link = Link
  { linkIntense :: Bool -- ^ what the link asks for; the page decides whether to turn it on
  , linkImpacts :: [Impact]
  , linkHolds :: [Hold] -- ^ in order of 'holdAt'
  }
  deriving (Eq, Show)

-- | A link fitted to a 'Timing': what is kept, and the link indices of what
-- did not fit.
data LinkFit = LinkFit
  { fitIntense :: Bool
  , fitImpacts :: [Impact]
  , fitKeptImpacts :: [Int] -- ^ the link index of each impact in 'fitImpacts'
  , fitHolds :: [Hold]
  , fitDroppedHolds :: [Int]
  }
  deriving (Eq, Show)

data LinesParams = LinesParams
  { linesKind :: LinesKind
  , linesCenter :: (Double, Double)
  , linesAmount :: Double
  , linesPhase :: Double
  , linesSeed :: Word32 -- ^ new every 2 frames: lines redrawn on twos
  , linesTravel :: Double -- ^ picture heights moving lines (speed lines) have travelled since the impact began
  , linesSteadySeed :: Word32 -- ^ the same on every frame of an impact: lines that keep their shape while they move
  }
  deriving (Eq, Show)

-- | Streaks pulled outward from @smearCenter@; @smearAmount@ 0 is none.
data SmearParams = SmearParams
  { smearCenter :: (Double, Double)
  , smearAmount :: Double
  }
  deriving (Eq, Show)

noSmear :: SmearParams
noSmear = SmearParams (0.5, 0.5) 0

-- | Everything the shader needs to draw one frame. 'frameImpact' is the index
-- of the impact that owns the frame's flash, or -1 when the flash is none.
data FrameParams = FrameParams
  { frameFlash :: FlashStyle
  , frameImpact :: Int
  , frameLines :: LinesParams
  , frameSmear :: SmearParams
  , frameShake :: (Double, Double)
  , frameZoom :: Double
  , framePoint :: (Double, Double) -- ^ where light and shadow frames are lit from
  , frameSource :: Int -- ^ the index in 'reqFrameTimes' of the picture shown
  , frameTimeUs :: Int64 -- ^ when the frame starts in the output
  }
  deriving (Eq, Show)

data ErrorCode = BadJson | BadVersion | BadValue | UnknownPreset | EmptyDrawing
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
errorCodeText EmptyDrawing = "emptyDrawing"

instance ToJSON FlashStyle where
  toJSON FlashNone = "none"
  toJSON FlashInvert = "invert"
  toJSON FlashHighContrast = "highContrast"
  toJSON FlashLight = "light"
  toJSON FlashShadow = "shadow"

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
      , "travel" .= linesTravel l
      , "steadySeed" .= linesSteadySeed l
      ]

instance ToJSON SmearParams where
  toJSON m = object ["center" .= smearCenter m, "amount" .= smearAmount m]

instance ToJSON FrameParams where
  toJSON f =
    object
      [ "flash" .= frameFlash f
      , "impact" .= frameImpact f
      , "lines" .= frameLines f
      , "smear" .= frameSmear f
      , "shake" .= frameShake f
      , "zoom" .= frameZoom f
      , "point" .= framePoint f
      , "source" .= frameSource f
      , "timeUs" .= frameTimeUs f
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

instance ToJSON ShakeAxis where
  toJSON ShakeBoth = "both"
  toJSON ShakeX = "x"
  toJSON ShakeY = "y"

-- | The same fields as an impact of a request, with @shake@, @path@ and
-- @smooth@ always present.
instance ToJSON Impact where
  toJSON i =
    object
      [ "at" .= impAt i
      , "preset" .= presetId (impPreset i)
      , "sliders" .= object ["intensity" .= impIntensity i, "length" .= impLength i]
      , "center" .= impCenter i
      , "shake" .= object ["strength" .= shakeStrength s, "length" .= shakeLength s, "axis" .= shakeAxis s, "rate" .= shakeRate s]
      , "path" .= [object ["afterUs" .= after, "center" .= p] | (after, p) <- impPath i]
      , "smooth" .= impSmooth i
      ]
    where
      s = impShake i

instance ToJSON Hold where
  toJSON h = object ["at" .= holdAt h, "durationUs" .= holdDuration h]

instance ToJSON LinkFit where
  toJSON f =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "intense" .= fitIntense f
      , "impacts" .= fitImpacts f
      , "keptImpacts" .= fitKeptImpacts f
      , "holds" .= fitHolds f
      , "droppedHolds" .= fitDroppedHolds f
      ]
