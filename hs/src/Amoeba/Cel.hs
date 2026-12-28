{-# LANGUAGE OverloadedStrings #-}

-- | Anime Cel's timeline ("Cel" in contract/README.md): which drawing is under the camera in every frame, where each
-- cel lands when it is swapped, how the film weaves, and every speck, hair and scratch. Marks belong to what they
-- sit on (background, cel or film), and stay as long as it does. The page's shaders only draw what this gives them.
module Amoeba.Cel
  ( CelRequest (..)
  , CelResult (..)
  , Cel (..)
  , CelFrame (..)
  , Mark (..)
  , MarkKind (..)
  , FilmScratch (..)
  , Light (..)
  , maxFlashes
  , parseCelRequest
  , celFrames
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, inUnit, maxSeed, safeInt)
import Amoeba.Hash (hash32, signed, unit)
import Control.Monad (forM_, unless, when)
import Data.Aeson (ToJSON (..), Value (..), object, withObject, (.!=), (.:?), (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import Data.List (tails)
import Data.Text (Text)
import Data.Word (Word32)

data CelRequest = CelRequest
  { reqSeed :: Word32
  , reqDrawings :: Int
  , reqHold :: Int -- ^ frames each drawing is held
  , reqLength :: Int -- ^ the least number of frames
  , reqWeave :: Double -- ^ root mean square, reference pixels
  , reqShift :: Double -- ^ reference pixels
  , reqCelDust :: Double
  , reqBackgroundDust :: Double
  , reqFilmDirt :: Double
  , reqLit :: [Double] -- ^ the share of the picture that transmitted light covers in each drawing; empty is no light
  }
  deriving (Eq, Show)

data MarkKind = Speck | Hair | Scratch
  deriving (Eq, Show)

data Mark = Mark
  { markKind :: MarkKind
  , markAt :: (Double, Double) -- ^ fractions of the picture, y-down
  , markSize :: Double -- ^ reference pixels: a speck's width, the length of the others
  , markAngle :: Double -- ^ radians, clockwise, of its length
  , markBend :: Double -- ^ -1 to 1
  , markLight :: Bool
  , markStrength :: Double
  , markSeed :: Word32
  }
  deriving (Eq, Show)

data Cel = Cel
  { celOffset :: (Double, Double) -- ^ reference pixels, y-down
  , celRotation :: Double -- ^ radians, clockwise, about the picture's center
  , celMarks :: [Mark]
  }
  deriving (Eq, Show)

-- | A line down the film, in the same place for many frames.
data FilmScratch = FilmScratch
  { scratchX :: Double
  , scratchLight :: Bool
  , scratchStrength :: Double
  }
  deriving (Eq, Show)

data CelFrame = CelFrame
  { cfTime :: Int64
  , cfDrawing :: Int
  , cfWeave :: (Double, Double) -- ^ reference pixels, y-down
  , cfGrainSeed :: Word32
  , cfMarks :: [Mark]
  , cfScratches :: [FilmScratch]
  }
  deriving (Eq, Show)

-- | What the transmitted light does over the loop.
data Light = Light
  { lightFlashes :: Int -- ^ the most in any second
  , lightAllowed :: Bool -- ^ whether it may be shown
  }
  deriving (Eq, Show)

data CelResult = CelResult
  { resDuration :: Int64
  , resBackground :: [Mark]
  , resCels :: [Cel]
  , resFrames :: [CelFrame]
  , resLight :: Light
  }
  deriving (Eq, Show)

-- | Film runs at 24 frames a second.
fps :: Int64
fps = 24

-- | Reads a request, checking the validation table in its order.
parseCelRequest :: BL.ByteString -> Either ContractError CelRequest
parseCelRequest bytes = do
  ((version, seed, drawings, hold, len), (weave, shift), amounts@(celDust, backgroundDust, filmDirt), lit) <- decodeWith parser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  unless (seed >= 0 && seed <= maxSeed) $ badValue "seed" "seed must be an integer from 0 to 4294967295"
  unless (drawings >= 1 && drawings <= 24) $ badValue "drawings" "drawings must be from 1 to 24"
  unless (hold >= 1 && hold <= 4) $ badValue "hold" "hold must be from 1 to 4"
  unless (len >= 24 && len <= 288) $ badValue "length" "length must be from 24 to 288"
  unless (weave >= 0 && weave <= 8) $ badValue "weave" "weave must be from 0 to 8"
  unless (shift >= 0 && shift <= 8) $ badValue "shift" "shift must be from 0 to 8"
  let named (a, b, c) = [("celDust", a), ("backgroundDust", b), ("filmDirt", c)]
  forM_ (named amounts) $ \(name, amount) -> unless (inUnit amount) $ badValue name (name <> " must be from 0 to 1")
  unless (null lit || length lit == fromIntegral drawings) $ badValue "lit" "lit must be empty or have one number for each drawing"
  unless (all inUnit lit) $ badValue "lit" "lit must be numbers from 0 to 1"
  pure (CelRequest (fromIntegral seed) (fromIntegral drawings) (fromIntegral hold) (fromIntegral len) weave shift celDust backgroundDust filmDirt lit)
  where
    parser = withObject "CelRequest" $ \o ->
      (,,,)
        <$> ( (,,,,)
                <$> explicitParseField safeInt o "version"
                <*> explicitParseField safeInt o "seed"
                <*> explicitParseField safeInt o "drawings"
                <*> explicitParseField safeInt o "hold"
                <*> explicitParseField safeInt o "length"
            )
        <*> ((,) <$> explicitParseField finiteNumber o "weave" <*> explicitParseField finiteNumber o "shift")
        <*> ( (,,)
                <$> explicitParseField finiteNumber o "celDust"
                <*> explicitParseField finiteNumber o "backgroundDust"
                <*> explicitParseField finiteNumber o "filmDirt"
            )
        <*> o .:? "lit" .!= []

celFrames :: CelRequest -> CelResult
celFrames r =
  CelResult
    { resDuration = timeOf count
    , resBackground = [mark background (h 70) 0 k | k <- upTo 24 (reqBackgroundDust r) (h 70 0)]
    , resCels = map cel [0 .. reqDrawings r - 1]
    , resFrames = zipWith3 frame [0 ..] (weaveAxis r 0 count) (weaveAxis r 1 count)
    , resLight = Light flashes (flashes <= maxFlashes)
    }
  where
    h a b c = hash32 (reqSeed r) a (fromIntegral (b :: Int)) (fromIntegral (c :: Int))
    timeOf i = round (fromIntegral i * 1000000 / fromIntegral fps :: Double)
    drawingAt i = (i `div` reqHold r) `mod` reqDrawings r
    flashes = if null (reqLit r) then 0 else mostFlashes [reqLit r !! drawingAt i | i <- [0 .. count - 1]]
    oneRound = if reqDrawings r == 1 then 1 else reqDrawings r * reqHold r
    count = oneRound * ((reqLength r + oneRound - 1) `div` oneRound)

    frame i x y =
      CelFrame
        { cfTime = timeOf i
        , cfDrawing = drawingAt i
        , cfWeave = (x, y)
        , cfGrainSeed = h 8 i 0
        , cfMarks = [mark film (h 90) i k | k <- [0 .. dirtIn i - 1]]
        , cfScratches = [s | (from, len, s) <- filmScratches, (i - from) `mod` count < len]
        }

    cel d =
      Cel
        { celOffset = if held then (0, 0) else (tidy (off * cos way), tidy (off * sin way))
        , celRotation = if held then 0 else tidy (reqShift r / 2 / halfWidth * signed (h 12 d 0))
        , celMarks =
            [mark dust (h 20) d k | k <- upTo 28 (reqCelDust r) (h 20 d)]
              ++ [mark scratch (h 40) d k | k <- upTo 8 (reqCelDust r) (h 40 d)]
        }
      where
        held = reqDrawings r == 1 -- a cel that is never swapped stays where it is
        off = reqShift r * sqrt (unit (h 10 d 0))
        way = 2 * pi * unit (h 11 d 0)

    -- Marks 0 to n - 1 whose own value the amount has passed.
    upTo n amount value = [k | k <- [0 .. n - 1], unit (value k) < amount]

    -- None in some frames, one to three in most others, and now and then a burst.
    dirtIn i
      | unit (h 80 i 0) >= reqFilmDirt r = 0
      | unit (h 81 i 0) < 1 / 16 = 8 + whole 14 (h 82 i 0)
      | otherwise = 1 + whole 3 (h 82 i 0)

    filmScratches =
      [ (whole count (h 60 k 1), 8 + whole 64 (h 60 k 2), FilmScratch (tidy (unit (h 60 k 3))) (unit (h 60 k 4) < 0.5) (tidy (0.2 + 0.6 * unit (h 60 k 5))))
      | k <- [0 .. 2]
      , unit (h 60 k 0) < reqFilmDirt r / 2
      ]

-- Light --------------------------------------------------------------------

-- | WCAG 2.3.1: no more than three flashes in any one second.
maxFlashes :: Int
maxFlashes = 3

-- | A light that grows or shrinks by less than this share of the picture is a glint, too small to count. WCAG's own
-- limit is about 2.8% of a screen; the glow reaches past the lit part, so ours is lower.
glint :: Double
glint = 0.01

-- | The most flashes in any second of a loop, given how much is lit in each frame. A flash is the light growing and
-- shrinking again, or the other way around.
mostFlashes :: [Double] -> Int
mostFlashes lit = maximum (0 : [length (takeWhile (< from + fromIntegral fps) later) `div` 2 | later@(from : _) <- tails turns])
  where
    -- The frames in which the light starts to go the other way. Twice around, so that the loop's end counts.
    turns = case lit of
      [] -> []
      first : rest -> go (1 :: Int) (0 :: Int) first (rest ++ lit)
    go _ _ _ [] = []
    go i way peak (x : xs)
      | way /= 0 && signum' (x - peak) == way = go (i + 1) way x xs
      | abs (x - peak) >= glint = i : go (i + 1) (signum' (x - peak)) x xs
      | otherwise = go (i + 1) way peak xs
    signum' d = if d > 0 then 1 else if d < 0 then -1 else 0

-- | Half of the reference width.
halfWidth :: Double
halfWidth = 720

-- | A whole number from 0 to n - 1.
whole :: Int -> Word32 -> Int
whole n x = min (n - 1) (floor (unit x * fromIntegral n))

-- | Six decimals: the same on every machine.
tidy :: Double -> Double
tidy x = fromIntegral (round (x * 1000000) :: Int64) / 1000000

-- Marks --------------------------------------------------------------------

-- | What lands on a surface: the share of hairs and of light marks, and the usual size of a speck.
data Surface = Surface {surfaceKind :: Maybe MarkKind, hairs :: Double, lights :: Double, speckSize :: Double}

background, dust, scratch, film :: Surface
background = Surface Nothing 0.2 0.35 4
-- Lit from both sides, dust on a cel shows light more often than dark.
dust = Surface Nothing 0.25 0.7 3.5
scratch = Surface (Just Scratch) 0 1 0
-- A print has dark dirt, and the negative's shows white.
film = Surface Nothing 0.12 0.45 6

-- | Mark k of an owner. `h` makes the first of ten hashes, whose neighbors 1 to 9 are the mark's own values.
mark :: Surface -> (Int -> Int -> Word32) -> Int -> Int -> Mark
mark s h owner k =
  Mark
    { markKind = kind
    , markAt = (tidy (unit (value 1)), tidy (unit (value 2)))
    , markSize = tidy $ case kind of
        Speck -> speckSize s * 2 ** (1.3 * signed (value 3))
        Hair -> 14 + 46 * unit (value 3) ** 2
        Scratch -> 24 + 190 * unit (value 3) ** 2
    , markAngle = tidy $ case kind of
        Scratch -> pi / 2 + 24 * pi / 180 * signed (value 4)
        _ -> pi * unit (value 4)
    , markBend = tidy (signed (value 5) * (if kind == Hair then 1 else 0.12))
    , markLight = unit (value 6) < lights s
    , markStrength = tidy (0.35 + 0.65 * unit (value 7))
    , markSeed = value 8
    }
  where
    kind = case surfaceKind s of
      Just one -> one
      Nothing -> if unit (value 9) < hairs s then Hair else Speck
    -- Marks of one owner are 1000 apart, past any owner's own number of marks.
    value :: Int -> Word32
    value field = h owner (1000 * field + k)

-- Weave --------------------------------------------------------------------

-- | One axis of the weave: whole cycles of the loop with random strengths and phases, most of the power below 2 Hz.
-- Whole cycles close the loop, average 0, and add up in power, so the root mean square comes out as asked.
weaveAxis :: CelRequest -> Int -> Int -> [Double]
weaveAxis r axis count = [tidy (sum [a * sin (2 * pi * fromIntegral (k * i `mod` count) / fromIntegral count + p) | (k, a, p) <- waves]) | i <- [0 .. count - 1]]
  where
    h a k = hash32 (reqSeed r) a (fromIntegral axis) (fromIntegral (k :: Int))
    hertz k = fromIntegral k * fromIntegral fps / fromIntegral count :: Double
    (slow, fast) = span ((< 2) . hertz) (takeWhile ((<= 6) . hertz) [1 ..])
    waves = band 0.8 slow ++ band 0.2 fast
    band share ks =
      let power k = (0.25 + 0.75 * unit (h 5 k)) / (1 + (hertz k / 0.8) ^ (2 :: Int))
          total = sum (map power ks)
       in [(k, reqWeave r * sqrt (2 * share * power k / total), 2 * pi * unit (h 6 k)) | k <- ks]

-- JSON ---------------------------------------------------------------------

instance ToJSON MarkKind where
  toJSON k = toJSON (case k of Speck -> "speck"; Hair -> "hair"; Scratch -> "scratch" :: Text)

instance ToJSON Mark where
  toJSON m =
    object
      [ "kind" .= markKind m
      , "at" .= pair (markAt m)
      , "size" .= decimal (markSize m)
      , "angle" .= decimal (markAngle m)
      , "bend" .= decimal (markBend m)
      , "light" .= markLight m
      , "strength" .= decimal (markStrength m)
      , "seed" .= markSeed m
      ]

instance ToJSON CelResult where
  toJSON res =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "duration" .= resDuration res
      , "background" .= resBackground res
      , "cels" .= [object ["offset" .= pair (celOffset c), "rotation" .= decimal (celRotation c), "marks" .= celMarks c] | c <- resCels res]
      , "frames"
          .= [ object
                 [ "timeUs" .= cfTime f
                 , "drawing" .= cfDrawing f
                 , "weave" .= pair (cfWeave f)
                 , "grainSeed" .= cfGrainSeed f
                 , "marks" .= cfMarks f
                 , "scratches" .= [object ["x" .= decimal (scratchX s), "light" .= scratchLight s, "strength" .= decimal (scratchStrength s)] | s <- cfScratches f]
                 ]
             | f <- resFrames res
             ]
      , "light" .= object ["flashes" .= lightFlashes (resLight res), "allowed" .= lightAllowed (resLight res)]
      ]

pair :: (Double, Double) -> [Value]
pair (x, y) = [decimal x, decimal y]

-- | A 'tidy' number by its count of millionths. aeson's own way, by the shortest digits that name a Double, is slow
-- in wasm, and the page asks again at every step of a slider.
decimal :: Double -> Value
decimal x = Number (fromInteger (round (x * 1000000)) * 1e-6)
