{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Watercolor's simulation on the CPU: the passes of the page's shaders (web/src/tools/watercolor/sim), in the same
-- order and with the same equations. It checks the shaders and helps to choose the numbers of
-- contract/watercolor/parameters.json; the page never runs it. What the numbers mean is in contract/README.md,
-- "Watercolor".
--
-- A cell holds water on the paper @w@, water in the paper (damp) @s@, and the paint in the water and on the paper, each
-- as seven sums: K and S for red, green and blue, and the grain. The paper gives its height @h@, its capacity @c@, its
-- broad unevenness @e@ and its wall @b@ (0 to 1). A coarse cell covers @flow.cell@ cells each way and holds a velocity
-- @v@ and the water around it.
--
-- Once per paper, each coarse cell gets its gates: the share of its cells that are open, the mean of @1 - b@; and how
-- freely water crosses it sideways, the mean over its rows of the least @1 - b@ in the row, and up and down, the same
-- over its columns.
--
-- A brush or a run reaches a cell as far as it is open on the straight way there from its own cell: its share there is
-- multiplied by the least @1 - b@ on that way, both ends included. The way has as many moves as the longer of its two
-- sides, rounded to cells, halves away from the middle; a diagonal move also counts the opener of the two cells it
-- passes between. Outside the grid all is open.
--
-- One step, after the events before it:
--
-- 1. Coarse: the level is the mean @w@ of the wet cells (@w > 0@), 0 where none is; the wet share is how many of the
--    cells are wet; and the mean water is over all of them. Dry cells do not lower the level, since they may lie beyond
--    a line.
-- 2. Coarse: the mean water and the wet and open shares are blurred across, with weights @exp(-(k / sigma)^2 / 2)@ for
--    @k@ up to the reach (@edgeReach / cell@, at least 0.5, rounded up, at most 16), where sigma is half the reach.
--    Outside the grid its border repeats.
-- 3. Coarse: all three are blurred down in the same way. The share from here on is the wet one over the open one, 1
--    where nothing is open, and the water around is the blurred water over the open share, 0 where nothing is open.
--    Where a coarse cell has any wet cell,
--    @v = gate * limited (v * (1 - drag) + viscosity * (the four neighbours' v - 4 * v) - slope)@, each axis from -0.2
--    to 0.2. The slope is, over @2 * cell@: pressure times the sum of the two rises of the level, from the cell before
--    to this one and from this one to the next, each times the smaller gate of the two cells; less tension times the
--    rise of the water around, as the step before left it, from the cell before to the next. Elsewhere @v@ is 0.
-- 4. Every cell exchanges with its four neighbours, all from the state before the pass. Through the face from @a@ to
--    @b@, with @open = (1 - wall a) * (1 - wall b)@ and @both = min 1 (min (w a) (w b) / film)@:
--
--    * @u = v + level * (w a - w b) + pull * run@, from -0.2 to 0.2, with @v@ and the share read between the coarse
--      cells at the face's middle. The pull is @gravity * sine@ of the tilt along this axis, and
--      @run = w^2 / (0.35 + 0.5 * w^2)@ of the cell it pulls water out of.
--      Then @u@ is multiplied by @min 1 (2 / w)@ and by the freed share, both of the cell the water leaves. The first
--      lets a deep pool pass on no more than one 2 deep, or it would overshoot and break into a chequered pattern. With
--      @wet = min 1 (w / film + s / threshold)@, @h@ and @e@ of the cell it enters,
--      @held = hold * (0.8 + 0.2 * h) * (0.6 + 0.8 * e) * (from tip to notch, by smoothstep 0.15 0.6 share) * (1 - wet)@,
--      and the freed share is @1 - held / w@, at least 0.
--    * Water: @open * u * w@ of the cell it leaves.
--    * Paint: @open * (p * that of the cell it leaves + both * mixing * (the difference))@, where
--      @p = u + both * slope * (h a - h b) * grain@, from -0.2 to 0.2, with the grain of both cells' paint together.
--    * Damp, from the damper cell if it has more than @minimum@: @open * spread * min (difference) (c - s)@ of the
--      drier one.
--
--    A cell on the sheet's low rim then loses the share @drip * pull@ of its water and carried paint.
--    The paper drinks @min absorption w ((c - s) / swell)@, and @swell@ times that becomes damp. Water loses that,
--    @evaporation@ and @edgeEvaporation * edge@, where @edge = 2 * (1 - share)@ from 0 to 1, with the share read between
--    the coarse cells. A cell that is still wet settles and lifts paint by the contract's formulas; in one that is dry
--    the damp loses @evaporation@ and all the paint settles.
-- 5. The runs pass over, one after the other: each draws from its spring, lays its film, and leaves its water where it
--    ends.
module Amoeba.Watercolor.Model
  ( -- * What a painting is made of
    Parameters (..)
  , Pigment (..)
  , Paper (..)
  , Recording (..)
  , Event (..)
  , Action (..)
  , Touch (..)
  , parseParameters
  , parsePigments
  , parseRecording
  , scaled
    -- * The simulation
  , Plane (..)
  , plane
  , at
  , Sheet (..)
  , Painting (..)
  , Board (..)
  , flat
  , sheetOf
  , blank
  , toothAt
  , dab
  , step
  , run
  , paint
    -- * The picture
  , picture
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith)
import Amoeba.Hash (hash32)
import Amoeba.Watercolor.Runs
import Control.Monad (forM_, unless)
import Data.Aeson (FromJSON (..), Value, withObject, (.:))
import Data.Aeson.Types (Parser)
import Data.Bits (shiftR)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Lazy as BL
import Data.List (transpose)
import qualified Data.Map.Strict as M
import Data.Text (Text)
import qualified Data.Text as T
import Data.Word (Word32, Word8)
import Foreign.ForeignPtr (withForeignPtr)
import Foreign.Ptr (castPtr)
import Foreign.Storable (peekElemOff, pokeElemOff)

-- What a painting is made of ------------------------------------------------

data Paper = Paper {paGrain, paDepth, paFibre, paCapacityMin, paCapacityMax :: Double}
  deriving (Eq, Show)

data Parameters = Parameters
  { pCell :: Int
  , pPressure, pTension, pViscosity, pDrag, pLevel, pFilm, pGravity, pDrip :: Double
  , pHold, pTip, pNotch :: Double
  , pEvaporation, pEdgeEvaporation, pEdgeReach, pDryer :: Double
  , pAbsorption, pSwell, pSpread, pMinimum, pThreshold :: Double
  , pSettle, pLift, pSlope, pMixing, pRim :: Double
  , pStaining, pStays :: (Double, Double) -- ^ over the grain; 'pStays' is the contract's @spread@
  , pDepth :: (Double, Double, Double)
  , pFill, pFeed, pMost, pLeave :: Double
  , pDry :: (Double, Double, Double)
  , pWets :: Double
  , pBrushLift, pInk, pLean :: (Double, Double)
  , pTowel :: Double
  , pRuns :: RunParameters
  , pPapers :: M.Map Text Paper
  }
  deriving (Eq, Show)

data Pigment = Pigment
  { piKey :: Text
  , piAbsorption, piScattering :: [Double]
  , piGranulation :: Double
  }
  deriving (Eq, Show)

-- | An oval touch of a tool: how far its long side is turned from the right towards down, in radians.
data Touch = Touch {toAt :: (Double, Double), toRadius, toLean, toTurn :: Double}
  deriving (Eq, Show)

data Action
  = Brush Touch Double Double (M.Map Text Double) -- ^ water, pigment, and the parts of each pigment
  | Water Touch Double
  | Towel Touch
  | Tilt (Double, Double)
  | Dryer Bool
  | Starts Start
  deriving (Eq, Show)

data Event = Event {evStep :: Int, evAction :: Action}
  deriving (Eq, Show)

data Recording = Recording
  { reCells :: (Int, Int)
  , reScale :: Double
  , reSeed :: Word32
  , rePaper :: Text
  , reWalls :: [(Int, Int, Int, Int)]
  , reSteps :: Int
  , reEvents :: [Event]
  }
  deriving (Eq, Show)

instance FromJSON Paper where
  parseJSON = withObject "Paper" $ \o -> Paper <$> o .: "grain" <*> o .: "depth" <*> o .: "fibre" <*> o .: "capacityMin" <*> o .: "capacityMax"

instance FromJSON Parameters where
  parseJSON = withObject "Parameters" $ \o -> do
    flow <- o .: "flow"
    edge <- o .: "edge"
    water <- o .: "water"
    capillary <- o .: "capillary"
    pigment <- o .: "pigment"
    brush <- o .: "brush"
    Parameters
      <$> flow .: "cell"
      <*> flow .: "pressure" <*> flow .: "tension" <*> flow .: "viscosity" <*> flow .: "drag" <*> flow .: "level" <*> flow .: "film" <*> flow .: "gravity" <*> flow .: "drip"
      <*> edge .: "hold" <*> edge .: "tip" <*> edge .: "notch"
      <*> water .: "evaporation" <*> water .: "edgeEvaporation" <*> water .: "edgeReach" <*> water .: "dryer"
      <*> capillary .: "absorption" <*> capillary .: "swell" <*> capillary .: "spread" <*> capillary .: "minimum" <*> capillary .: "threshold"
      <*> pigment .: "settle" <*> pigment .: "lift" <*> pigment .: "slope" <*> pigment .: "mixing" <*> pigment .: "rim"
      <*> pigment .: "staining" <*> pigment .: "spread"
      <*> brush .: "depth"
      <*> brush .: "fill" <*> brush .: "feed" <*> brush .: "most" <*> brush .: "leave"
      <*> brush .: "dry"
      <*> brush .: "wets"
      <*> brush .: "lift" <*> brush .: "ink" <*> brush .: "lean"
      <*> brush .: "towel"
      <*> o .: "runs"
      <*> o .: "papers"

instance FromJSON Pigment where
  parseJSON = withObject "Pigment" $ \o -> Pigment <$> o .: "key" <*> o .: "absorption" <*> o .: "scattering" <*> o .: "granulation"

instance FromJSON Event where
  parseJSON = withObject "Event" $ \o -> do
    kind <- o .: "kind" :: Parser Text
    let touch = Touch <$> o .: "at" <*> o .: "radius" <*> o .: "lean" <*> o .: "turn"
    Event <$> o .: "step" <*> case kind of
      "brush" -> Brush <$> touch <*> o .: "water" <*> o .: "pigment" <*> o .: "mix"
      "water" -> Water <$> touch <*> o .: "water"
      "towel" -> Towel <$> touch
      "tilt" -> Tilt <$> o .: "tilt"
      "dryer" -> Dryer <$> o .: "on"
      "run" -> Starts <$> (Start <$> o .: "at" <*> o .: "depth" <*> o .: "ink" <*> o .: "seed")
      _ -> fail ("no such kind of event: " ++ T.unpack kind)

instance FromJSON Recording where
  parseJSON = withObject "Recording" $ \o ->
    Recording <$> o .: "cells" <*> o .: "scale" <*> o .: "seed" <*> o .: "paper" <*> o .: "walls" <*> o .: "steps" <*> o .: "events"

-- | A recording of the first release: a palette of pigments by slot, round dabs, and 60 steps a second instead of 120.
firstRelease :: Value -> Parser Recording
firstRelease = withObject "Recording" $ \o -> do
  palette <- o .: "palette" :: Parser [Text]
  let event = withObject "Event" $ \e -> do
        touch <- (\p r -> Touch p r 0 0) <$> e .: "at" <*> e .: "radius"
        amount <- e .: "amount"
        kind <- e .: "kind" :: Parser Text
        when' <- e .: "step"
        slot <- e .: "slot" :: Parser (Maybe Int)
        Event (2 * when') <$> case (kind, slot) of
          ("water", Nothing) -> pure (Water touch 0.8)
          (_, Just i) | kind `elem` ["drop", "brush"], key : _ <- drop i palette, i >= 0 -> pure (Brush touch (if kind == "drop" then 1 else 0.6) (0.6 * amount) (M.singleton key 1))
          _ -> fail "an event of another kind, or with a slot outside the palette"
  Recording <$> o .: "cells" <*> o .: "scale" <*> o .: "seed" <*> o .: "paper" <*> o .: "walls" <*> ((2 *) <$> o .: "steps") <*> (o .: "events" >>= mapM event)

parseParameters :: BL.ByteString -> Either ContractError Parameters
parseParameters = decodeWith parseJSON

parsePigments :: BL.ByteString -> Either ContractError [Pigment]
parsePigments = decodeWith parseJSON

-- | Reads a recording and checks what the simulation relies on.
parseRecording :: BL.ByteString -> Either ContractError Recording
parseRecording bytes = do
  version <- decodeWith (withObject "Recording" (.: "version")) bytes
  r <- case version :: Int of
    1 -> decodeWith firstRelease bytes
    2 -> decodeWith parseJSON bytes
    _ -> Left (ContractError BadVersion "version" "expected version 1 or 2")
  let side n = n >= 1 && n <= 2048
      (width, height) = reCells r
      share v = v >= 0 && v <= 1
      finite v = not (isNaN v || isInfinite v)
      touches t = toRadius t >= 0.5 && toRadius t <= 1024 && share (toLean t) && finite (toTurn t) && finite (fst (toAt t)) && finite (snd (toAt t))
      sound a = case a of
        Brush t water pigment mix -> touches t && share water && share pigment && all (>= 1) (M.elems mix) && not (M.null mix) && sum (M.elems mix) <= 8
        Water t water -> touches t && share water
        Towel t -> touches t
        Tilt (x, y) -> x * x + y * y <= 80.01 * 80.01
        Dryer _ -> True
        Starts s -> length (stInk s) == 7 && all (\v -> v >= 0 && finite v) (stDepth s : stInk s) && finite (fst (stAt s)) && finite (snd (stAt s))
      steps = map evStep (reEvents r)
  unless (side width && side height) $ badValue "cells" "cells must be from 1 to 2048"
  unless (reScale r >= 0.25 && reScale r <= 4) $ badValue "scale" "scale must be from 0.25 to 4"
  unless (rePaper r `elem` ["smooth", "medium", "rough"]) $ badValue "paper" "paper must be \"smooth\", \"medium\" or \"rough\""
  unless (reSteps r >= 1 && reSteps r <= 1000000) $ badValue "steps" "steps must be from 1 to 1000000"
  unless (all (sound . evAction) (reEvents r) && all (\n -> n >= 0 && n < reSteps r) steps && and (zipWith (<=) steps (drop 1 steps))) $ badValue "events" "an event is out of range or out of order"
  pure r

-- | The parameters on a grid of another scale: the contract's "Scale". Runs and papers keep to cells of scale 1.
scaled :: Double -> Parameters -> Parameters
scaled scale p =
  p
    { pViscosity = min 0.2 (pViscosity p * scale)
    , pDrag = pDrag p / scale
    , pLevel = min 0.12 (pLevel p * scale)
    , pDrip = pDrip p / scale
    , pEvaporation = pEvaporation p / scale
    , pEdgeEvaporation = pEdgeEvaporation p / scale
    , pEdgeReach = pEdgeReach p * scale
    , pAbsorption = pAbsorption p / scale
    , pSpread = min 0.2 (pSpread p * scale)
    , pSettle = pSettle p / scale
    , pLift = pLift p / scale
    , pSlope = pSlope p * scale
    , pMixing = min 0.05 (pMixing p * scale)
    }

-- Grids ---------------------------------------------------------------------

-- | One number per cell, top row first. The bytes are doubles.
data Plane = Plane {plWidth, plHeight :: !Int, plBytes :: !B.ByteString}
  deriving (Eq)

at :: Plane -> Int -> Int -> Double
at (Plane w _ (BI.BS p _)) x y = BI.accursedUnutterablePerformIO (withForeignPtr p (\q -> peekElemOff (castPtr q) (y * w + x)))
{-# INLINE at #-}

plane :: Int -> Int -> (Int -> Int -> Double) -> Plane
plane w h f = Plane w h (BI.unsafeCreate (8 * w * h) (\p -> forM_ [0 .. h - 1] (\y -> forM_ [0 .. w - 1] (\x -> pokeElemOff (castPtr p) (y * w + x) (f x y)))))
{-# INLINE plane #-}

-- | The value at a point between the middles of the cells, as a texture gives it.
between :: Plane -> Double -> Double -> Double
between p@(Plane w h _) x y =
  mixed (mixed (from x0 y0) (from (x0 + 1) y0) fx) (mixed (from x0 (y0 + 1)) (from (x0 + 1) (y0 + 1)) fx) fy
  where
    (x0, y0) = (floor (x - 0.5), floor (y - 0.5)) :: (Int, Int)
    (fx, fy) = (x - 0.5 - fromIntegral x0, y - 0.5 - fromIntegral y0)
    from i j = at p (max 0 (min (w - 1) i)) (max 0 (min (h - 1) j))
{-# INLINE between #-}

-- The simulation -------------------------------------------------------------

-- | The paper: its height, the water it holds, its broad unevenness, the walls, and the coarse cells' gates.
data Sheet = Sheet
  { shHeight, shCapacity, shBroad, shWall :: !Plane
  , shOpen, shSideways, shDown :: !Plane -- ^ coarse
  }

-- | Paint is seven planes: K for red, green and blue, S for the same, and the grain.
data Painting = Painting
  { paWater, paDamp :: !Plane
  , paCarried, paSettled :: ![Plane]
  , paFlowX, paFlowY, paAround :: !Plane -- ^ coarse
  }
  deriving (Eq)

-- | How the board lies: its tilt to the right and down in degrees, whether the dryer is on, and the runs on their way.
data Board = Board {boTilt :: (Double, Double), boDrying :: Bool, boRuns :: [Run]}

flat :: Board
flat = Board (0, 0) False []

smoothstep :: Double -> Double -> Double -> Double
smoothstep lo hi v = t * t * (3 - 2 * t)
  where t = max 0 (min 1 ((v - lo) / (hi - lo)))

mixed :: Double -> Double -> Double -> Double
mixed a b t = a + t * (b - a)

-- | Noise of one octave, from 0 to 1.
noise :: Word32 -> Word32 -> (Double, Double) -> Double
noise seed o (x, y) = mixed (mixed (corner m n) (corner (m + 1) n) u) (mixed (corner m (n + 1)) (corner (m + 1) (n + 1)) u) v
  where
    (m, n) = (floor x, floor y) :: (Int, Int)
    smooth t = t * t * (3 - 2 * t)
    (u, v) = (smooth (x - fromIntegral m), smooth (y - fromIntegral n))
    corner i j = fromIntegral (hash32 seed o (fromIntegral i) (fromIntegral j) `shiftR` 8) / 16777216

-- | The sheet's height, from 0 to 1, at a place in cells of a grid of scale 1.
toothAt :: Paper -> Word32 -> (Double, Double) -> Double
toothAt paper seed (x, y) = max 0 (min 1 (0.5 + 1.7 * paDepth paper * (bumps - 0.5) + paFibre paper * (fibre - 0.5)))
  where
    rough o = noise seed o
    (ax, ay) = (x / paGrain paper, y / paGrain paper)
    bent o v = v + 0.55 * (rough o (0.9 * ax, 0.9 * ay) - 0.5)
    (qx, qy) = (bent 3 ax, bent 4 ay)
    bumps = 0.46 * rough 0 (qx, qy) + 0.34 * rough 1 (1.9 * (0.8 * qx - 0.6 * qy), 1.9 * (0.6 * qx + 0.8 * qy)) + 0.2 * rough 2 (4.1 * qx, 4.1 * qy)
    fibre = rough 5 (0.18 * x + 3 * rough 6 (0.1 * x, 0.1 * y), y)

broadAt :: Word32 -> (Double, Double) -> Double
broadAt seed (x, y) = 0.65 * noise seed 7 (x / 48, y / 48) + 0.35 * noise seed 8 (x / 19, y / 19)

sheetOf :: Parameters -> Recording -> Sheet
sheetOf p r = Sheet heights (plane w h (\x y -> mixed (paCapacityMin paper) (paCapacityMax paper) (at heights x y))) (plane w h (\x y -> broadAt (reSeed r) (place x y))) walls (gate (\xs ys -> mean [open x y | y <- ys, x <- xs])) (gate (\xs ys -> mean [minimum [open x y | x <- xs] | y <- ys])) (gate (\xs ys -> mean [minimum [open x y | y <- ys] | x <- xs]))
  where
    gate f = plane (coarse p w) (coarse p h) (\i j -> f (within p w i) (within p h j))
    open x y = 1 - at walls x y
    mean xs = sum xs / fromIntegral (length xs)
    (w, h) = reCells r
    paper = M.findWithDefault (Paper 4 0 0 1 1) (rePaper r) (pPapers p)
    place x y = ((fromIntegral x + 0.5) / reScale r, (fromIntegral y + 0.5) / reScale r)
    heights = plane w h (\x y -> toothAt paper (reSeed r) (place x y))
    walls = plane w h $ \x y -> if any (\(x0, y0, bw, bh) -> x >= x0 && x < x0 + bw && y >= y0 && y < y0 + bh) (reWalls r) then 1 else 0

-- | How many coarse cells lie along a side of n cells, and the cells that one of them covers.
coarse :: Parameters -> Int -> Int
coarse p n = (n + pCell p - 1) `div` pCell p

within :: Parameters -> Int -> Int -> [Int]
within p n i = [i * pCell p .. min n ((i + 1) * pCell p) - 1]

-- | A dry, clean sheet.
blank :: Parameters -> Recording -> Painting
blank p r = Painting none none paints paints still still still
  where
    (w, h) = reCells r
    none = plane w h (\_ _ -> 0)
    paints = replicate 7 none
    still = plane (coarse p w) (coarse p h) (\_ _ -> 0)

-- | The sum of the three planes for red, green and blue that come first.
meanK :: [Plane] -> Int -> Int -> Double
meanK (r : g : b : _) x y = (at r x y + at g x y + at b x y) / 3
meanK _ _ _ = 0
{-# INLINE meanK #-}

grainOf :: Double -> Double -> Double
grainOf k grain = if k > 1e-6 then max 0 (min 1 (grain / k)) else 0
{-# INLINE grainOf #-}

-- | How open the straight way between two cells is.
seen :: Sheet -> (Int, Int) -> Int -> Int -> Double
seen sheet (mx, my) x y = go 0 mx my 1
  where
    (across, down) = (x - mx, y - my)
    far = max 1 (max (abs across) (abs down))
    go i ax ay least
      | i > far || least <= 0 = least
      | otherwise =
          let (bx, by) = (mx + along across i, my + along down i)
              corner = if bx /= ax && by /= ay then max (clear bx ay) (clear ax by) else 1
           in go (i + 1) bx by (min least (min corner (clear bx by)))
    along d i = signum d * ((2 * abs d * i + far) `div` (2 * far))
    clear i j = if i < 0 || j < 0 || i >= plWidth (shWall sheet) || j >= plHeight (shWall sheet) then 1 else 1 - at (shWall sheet) i j :: Double

cellAt :: (Double, Double) -> (Int, Int)
cellAt (x, y) = (floor x, floor y)

-- | What a tool does where it touches; nothing for the other actions.
dab :: Parameters -> [Pigment] -> Sheet -> Action -> Painting -> Painting
dab p pigments sheet action s = case action of
  Brush t water pigment mix -> brushed t water (ink pigment mix) (fst (pBrushLift p)) (1 - smoothstep dryLow dryHigh water)
  Water t water -> brushed t water (replicate 7 0) (snd (pBrushLift p)) 0
  Towel t -> wiped t
  _ -> s
  where
    Plane w h _ = paWater s
    (dryLow, dryHigh, dryLeaves) = pDry p
    change f = plane w h f
    ink pigment mix = map ((* (fst (pInk p) * pigment ** snd (pInk p) / sum (M.elems mix))) . sum) (transpose [map (* parts) (sums k) | (key, parts) <- M.toList mix, k <- pigments, piKey k == key])
    sums k = piAbsorption k ++ piScattering k ++ [sum (piAbsorption k) / 3 * piGranulation k]
    share t x y =
      let (dx, dy) = (fromIntegral x + 0.5 - fst (toAt t), fromIntegral y + 0.5 - snd (toAt t))
          (c, n) = (cos (toTurn t), sin (toTurn t))
          long = (c * dx + n * dy) / (toRadius t * (1 + fst (pLean p) * toLean t))
          short = (c * dy - n * dx) / (toRadius t * (1 - snd (pLean p) * toLean t))
          m = 1 - smoothstep 0.8 1 (sqrt (long * long + short * short) + 0.12 * (at (shHeight sheet) x y - 0.5))
       in if m > 0 then m * seen sheet (cellAt (toAt t)) x y else 0
    wiped t =
      let !k = change (\x y -> pTowel p * share t x y)
          !rub = change (\x y -> at k x y * (0.05 + 0.3 * min 1 (3 * (at (paWater s) x y + at (paDamp s) x y))))
       in s { paWater = change (\x y -> at (paWater s) x y * (1 - at k x y))
            , paDamp = change (\x y -> at (paDamp s) x y * (1 - 0.4 * at k x y))
            , paCarried = [change (\x y -> at q x y * (1 - at k x y)) | q <- paCarried s]
            , paSettled = [change (\x y -> at q x y * (1 - at rub x y)) | q <- paSettled s]
            }
    brushed t water paints lifts dry =
      let (d0, d1, d2) = pDepth p
          depth = d0 + d1 * water + d2 * water * water
          !m = change (\x y -> share t x y * mixed 1 (smoothstep 0.5 0.62 (at (shHeight sheet) x y)) dry)
          !add = change (\x y -> let had = at (paWater s) x y in at m x y * (pFill p * max 0 (depth - had) + pFeed p * max 0 (pMost p * depth - had)))
          left x y = at add x y + at m x y * (pLeave p * depth + dryLeaves * dry)
       in s { paWater = change (\x y -> at (paWater s) x y + at add x y)
            , paDamp = change (\x y -> let had = at (paDamp s) x y in max had (min (at (shCapacity sheet) x y) (had + pWets p * at add x y)))
            , paCarried = [change (\x y -> at g x y + left x y * i + lifts * at m x y * at d x y) | (i, g, d) <- zip3 paints (paCarried s) (paSettled s)]
            , paSettled = [change (\x y -> at d x y * (1 - lifts * at m x y)) | d <- paSettled s]
            }

-- | One step with parameters already at the painting's scale.
step :: Parameters -> Sheet -> Board -> [Trace] -> Painting -> Painting
step p sheet board traces s = foldl' (flip (runOver p sheet)) stepped traces
  where
    stepped =
      Painting
        { paWater = water
        , paDamp = plane w h $ \x y -> let v = damp1 x y + pSwell p * drunk x y in if at water x y > 0 then v else max 0 (v - evaporation)
        , paCarried = [plane w h (\x y -> if wetAt x y then at g x y + at up x y * at d x y - at down x y * at g x y else 0) | (g, d) <- paints]
        , paSettled = [plane w h (\x y -> if wetAt x y then at d x y - at up x y * at d x y + at down x y * at g x y else at d x y + at g x y) | (g, d) <- paints]
        , paFlowX = flowX
        , paFlowY = flowY
        , paAround = around
        }
    Plane w h _ = paWater s
    Plane cw ch _ = paFlowX s
    cell = pCell p
    dries = if boDrying board then pDryer p else 1
    (evaporation, edgeEvaporation) = (dries * pEvaporation p, dries * pEdgeEvaporation p)
    (sine, (downX, downY)) = slopeOf (boTilt board)
    (pullX, pullY) = (pGravity p * sine * downX, pGravity p * sine * downY)

    -- Pass 1
    overCells f i j = sum [f x y | y <- within p h j, x <- within p w i]
    covered = plane cw ch (overCells (\_ _ -> 1))
    wetCells = plane cw ch (overCells (\x y -> if at (paWater s) x y > 0 then 1 else 0))
    sums = plane cw ch (overCells (at (paWater s)))
    level = plane cw ch $ \i j -> if at wetCells i j > 0 then at sums i j / at wetCells i j else 0
    over q = plane cw ch $ \i j -> at q i j / at covered i j

    -- Passes 2 and 3
    reach = max 0.5 (pEdgeReach p / fromIntegral cell)
    far = min 16 (ceiling reach) :: Int
    weights = [(k, exp (-0.5 * (fromIntegral k / (0.5 * reach)) ^ (2 :: Int))) | k <- [-far .. far]]
    whole = sum (map snd weights)
    inX i = max 0 (min (cw - 1) i)
    inY j = max 0 (min (ch - 1) j)
    blurred q = let across = plane cw ch $ \i j -> sum [weight * at q (inX (i + k)) j | (k, weight) <- weights] / whole
                 in plane cw ch $ \i j -> sum [weight * at across i (inY (j + k)) | (k, weight) <- weights]
    (wetNear, openNear, waterNear) = (blurred (over wetCells), blurred (shOpen sheet), blurred (over sums))
    shareNear = plane cw ch $ \i j -> if at openNear i j > 0 then at wetNear i j / at openNear i j else 1
    around = plane cw ch $ \i j -> if at openNear i j > 0 then at waterNear i j / at openNear i j else 0
    faster old gates (dx, dy) = plane cw ch $ \i j ->
      if at level i j <= 0
        then 0
        else
          let v = at old i j
              neighbours = at old (inX (i + 1)) j + at old (inX (i - 1)) j + at old i (inY (j + 1)) + at old i (inY (j - 1)) - 4 * v
              here = at gates i j
              near q k = at q (inX (i + k * dx)) (inY (j + k * dy))
              rises = (near level 1 - at level i j) * min here (near gates 1) + (at level i j - near level (-1)) * min here (near gates (-1))
              slope = (pPressure p * rises - pTension p * (near (paAround s) 1 - near (paAround s) (-1))) / (2 * fromIntegral cell)
           in here * limited (v * (1 - pDrag p) + pViscosity p * neighbours - slope)
    flowX = faster (paFlowX s) (shSideways sheet) (1, 0)
    flowY = faster (paFlowY s) (shDown sheet) (0, 1)
    coarsely q x y = between q (x / fromIntegral cell) (y / fromIntegral cell)

    -- Pass 4. A face's grid holds what passes from the cell before it (to the left, or above) to the cell itself.
    limited = max (-0.2) . min 0.2
    facesX f = plane w h $ \x y -> if x == 0 then 0 else f (x - 1) y x y
    facesY f = plane w h $ \x y -> if y == 0 then 0 else f x (y - 1) x y
    open ax ay bx by = (1 - at (shWall sheet) ax ay) * (1 - at (shWall sheet) bx by)
    runs depth = depth * depth / (0.35 + 0.5 * depth * depth)
    speed v share pull ax ay bx by = u * (if u > 0 then shallow wa * freed share ax ay bx by else shallow wb * freed share bx by ax ay)
      where
        (wa, wb) = (at (paWater s) ax ay, at (paWater s) bx by)
        u = limited (v + pLevel p * (wa - wb) + pull * runs (if pull > 0 then wa else wb))
    shallow depth = 2 / max 2 depth
    freed share ax ay bx by = if wa > held then 1 - held / wa else 0
      where
        wa = at (paWater s) ax ay
        wet = min 1 (at (paWater s) bx by / pFilm p + at (paDamp s) bx by / pThreshold p)
        held = pHold p * (0.8 + 0.2 * at (shHeight sheet) bx by) * (0.6 + 0.8 * at (shBroad sheet) bx by) * mixed (pTip p) (pNotch p) (smoothstep 0.15 0.6 share) * (1 - wet)
    atFaceX f ax ay bx by = let (x, y) = (fromIntegral bx, fromIntegral by + 0.5) in f (coarsely flowX x y) (coarsely shareNear x y) pullX ax ay bx by
    atFaceY f ax ay bx by = let (x, y) = (fromIntegral bx + 0.5, fromIntegral by) in f (coarsely flowY x y) (coarsely shareNear x y) pullY ax ay bx by
    !speedX = facesX (atFaceX speed)
    !speedY = facesY (atFaceY speed)
    leaving u q ax ay bx by = if u > 0 then u * at q ax ay else u * at q bx by
    waterFace u ax ay bx by = open ax ay bx by * leaving (at u bx by) (paWater s) ax ay bx by
    dampFace ax ay bx by
      | sa > sb = if sa > pMinimum p then passed sa sb bx by else 0
      | sb > pMinimum p = negate (passed sb sa ax ay)
      | otherwise = 0
      where
        (sa, sb) = (at (paDamp s) ax ay, at (paDamp s) bx by)
        passed more less x y = open ax ay bx by * pSpread p * max 0 (min (more - less) (at (shCapacity sheet) x y - less))
    film ax ay bx by = min 1 (min (at (paWater s) ax ay) (at (paWater s) bx by) / pFilm p)
    !meanCarried = plane w h (meanK (paCarried s))
    carriedGrain = last (paCarried s)
    paintSpeed u ax ay bx by = limited (at u bx by + film ax ay bx by * pSlope p * (at (shHeight sheet) ax ay - at (shHeight sheet) bx by) * grainOf (at meanCarried ax ay + at meanCarried bx by) (at carriedGrain ax ay + at carriedGrain bx by))
    !paintX = facesX (paintSpeed speedX)
    !paintY = facesY (paintSpeed speedY)
    paintFace v q ax ay bx by = open ax ay bx by * (leaving (at v bx by) q ax ay bx by + film ax ay bx by * pMixing p * (at q ax ay - at q bx by))
    moved q fx fy = plane w h $ \x y ->
      max 0 (at q x y + at fx x y - (if x + 1 < w then at fx (x + 1) y else 0) + at fy x y - (if y + 1 < h then at fy x (y + 1) else 0))

    -- Over the low rim of the sheet it drips off.
    stays x y = 1 - min 1 (pDrip p * ((if x == 0 then max 0 (-pullX) else 0) + (if x == w - 1 then max 0 pullX else 0) + (if y == 0 then max 0 (-pullY) else 0) + (if y == h - 1 then max 0 pullY else 0)))
    !water1 = let q = moved (paWater s) (facesX (waterFace speedX)) (facesY (waterFace speedY)) in plane w h (\x y -> stays x y * at q x y)
    !damp = moved (paDamp s) (facesX dampFace) (facesY dampFace)
    damp1 = at damp
    drunk x y = min (min (pAbsorption p) (at water1 x y)) (max 0 (at (shCapacity sheet) x y - at damp x y) / pSwell p)
    !edges = plane w h $ \x y -> max 0 (min 1 (2 * (1 - coarsely shareNear (fromIntegral x + 0.5) (fromIntegral y + 0.5))))
    !water = plane w h $ \x y -> max 0 (at water1 x y - drunk x y - evaporation - edgeEvaporation * at edges x y)
    wetAt x y = at water x y > 0

    !carried1 = [let !q' = moved q (facesX (paintFace paintX q)) (facesY (paintFace paintY q)) in plane w h (\x y -> stays x y * at q' x y) | q <- paCarried s]
    paints = zip carried1 (paSettled s)
    !down = plane w h $ \x y ->
      let g = grainOf (meanK carried1 x y) (at (last carried1) x y)
          rim = 1 + pRim p * at edges x y ^ (3 :: Int) * (1 - smoothstep 0.04 0.16 (at water x y))
       in min 0.5 (pSettle p * rim * (1 + g * (0.5 - at (shHeight sheet) x y)) * (1 - (fst (pStays p) + snd (pStays p) * g)))
    !up = plane w h $ \x y ->
      let g = grainOf (meanK (paSettled s) x y) (at (last (paSettled s)) x y)
       in pLift p * (1 + g * (at (shHeight sheet) x y - 0.5)) * (1 - (fst (pStaining p) + snd (pStaining p) * g))

-- | What one step of one run does.
runOver :: Parameters -> Sheet -> Trace -> Painting -> Painting
runOver p sheet t s =
  s
    { paWater = plane w h (\x y -> at water x y + at add x y)
    , paDamp = plane w h (\x y -> let had = at (paDamp s) x y in if at film x y > 0 then max had (min (at (shCapacity sheet) x y) (0.5 * at film x y)) else had)
    , paCarried = [plane w h (\x y -> at g x y * (1 - at drawn x y) + at add x y * i) | (g, i) <- zip (paCarried s) (trInk t)]
    }
  where
    Plane w h _ = paWater s
    ((fx, fy), (tx, ty), (sx, sy), r) = (trFrom t, trTo t, trSpring t, trRadius t)
    (wx, wy) = (tx - fx, ty - fy)
    far x y = sqrt (x * x + y * y)
    !drawn = plane w h $ \x y ->
      let q = far (fromIntegral x + 0.5 - sx) (fromIntegral y + 0.5 - sy) / trFeed t
       in if trDraws t > 0 && q < 1 then trDraws t * (1 - q * q) * seen sheet (cellAt (sx, sy)) x y else 0
    !water = plane w h (\x y -> at (paWater s) x y * (1 - at drawn x y))
    clear = seen sheet (cellAt (fx, fy))
    away x y =
      let (ax, ay) = (fromIntegral x + 0.5 - fx, fromIntegral y + 0.5 - fy)
          k = max 0 (min 1 ((ax * wx + ay * wy) / max 1e-5 (wx * wx + wy * wy)))
       in far (ax - k * wx) (ay - k * wy)
    !film = plane w h $ \x y -> let d = away x y in if d < r then clear x y * (1 - smoothstep 0.55 1 (d / (r * (0.72 + 0.25 * at (shBroad sheet) x y)))) else 0
    !add = plane w h $ \x y ->
      let q = far (fromIntegral x + 0.5 - tx) (fromIntegral y + 0.5 - ty) / r
       in max 0 (rpFilm (pRuns p) * at film x y - at water x y) + (if trLeaves t > 0 && q < 1 then clear x y * trLeaves t * (1 - q * q) else 0)

-- | The whole recording. The parameters are the contract's, at scale 1.
run :: Parameters -> [Pigment] -> Recording -> Either ContractError Painting
run parameters pigments r = do
  let keys = concat [M.keys mix | Event _ (Brush _ _ _ mix) <- reEvents r]
  unless (all (`elem` map piKey pigments) keys) $ badValue "events" "no such pigment"
  let p = scaled (reScale r) parameters
      sheet = sheetOf p r
      wall x y = if x < 0 || y < 0 || x >= fst (reCells r) || y >= snd (reCells r) then 0 else at (shWall sheet) x y
      one (s, board, events) n =
        let (now, later) = span ((== n) . evStep) events
            !painted = foldl' (flip (dab p pigments sheet . evAction)) s now
            set = foldl' (turned (reScale r)) board (map evAction now)
            (runs, traces) = moveRuns (pRuns p) (reScale r) (boTilt set) wall (reCells r) (boRuns set)
            !next = step p sheet set {boRuns = runs} traces painted
         in (next, set {boRuns = runs}, later)
      (end, _, _) = foldl' one (blank p r, flat, reEvents r) [0 .. reSteps r - 1]
  pure end
  where
    turned scale board action = case action of
      Tilt t -> board {boTilt = t}
      Dryer on -> board {boDrying = on}
      Starts s -> board {boRuns = boRuns board ++ [startRun (pRuns parameters) scale s]}
      _ -> board

-- The picture ----------------------------------------------------------------

-- | All the paint of a cell's seven sums, in the water and on the paper.
paint :: Painting -> [Plane]
paint s = zipWith (\g d -> plane (plWidth g) (plHeight g) (\x y -> at g x y + at d x y)) (paCarried s) (paSettled s)

-- | The painting on white paper, straight RGBA, one pixel per cell. Walls are drawn dark.
picture :: Recording -> Sheet -> Painting -> B.ByteString
picture r sheet s = B.pack (concat [pixel x y | y <- [0 .. h - 1], x <- [0 .. w - 1]])
  where
    (w, h) = reCells r
    sums = paint s
    pixel x y = map (byte . (* (1 - 0.8 * at (shWall sheet) x y)) . encoded) (zipWith layer (take 3 here) (take 3 (drop 3 here))) ++ [255]
      where here = map (\q -> at q x y) sums
    layer k s' = if k < 1e-6 then 1 else let a = 1 + k / max 1e-5 s'
                                             b = sqrt (a * a - 1)
                                             q = min 20 (b * max 1e-5 s')
                                             d = a * sinh q + b * cosh q
                                          in sinh q / d + (b / d) ^ (2 :: Int) / (1 - sinh q / d)
    encoded v = if v <= 0.0031308 then 12.92 * v else 1.055 * v ** (1 / 2.4) - 0.055
    byte v = round (255 * max 0 (min 1 v)) :: Word8
