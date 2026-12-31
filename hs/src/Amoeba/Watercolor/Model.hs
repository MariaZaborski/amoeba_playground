{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Watercolor's simulation on the CPU: the passes of the page's shaders (web/src/tools/watercolor/sim), in the same
-- order and with the same equations. It chooses the numbers of contract/watercolor/parameters.json and checks the
-- shaders; the page never runs it. What the numbers mean is in contract/README.md, "Watercolor".
--
-- A cell holds water on the paper @w@, water in the paper (damp) @s@, and for each pigment what the water carries @g@
-- and what has settled @d@. The paper gives its height @h@, its capacity @c@ and its wall @b@ (0 to 1). A coarse cell
-- covers @flow.cell@ cells each way and holds a velocity @v@.
--
-- Once per paper, each coarse cell gets its gates: the share of its cells that are open, the mean of @1 - b@; and how
-- freely water crosses it sideways, the mean over its rows of the least @1 - b@ in the row, and up and down, the same
-- over its columns.
--
-- A dab reaches a cell as far as it is open on the straight way there from the cell in the dab's middle: its share
-- there is multiplied by the least @1 - b@ on that way, both ends included. The way has as many moves as the longer of
-- its two sides, rounded to cells, halves away from the middle; a diagonal move also counts the opener of the two
-- cells it passes between. Outside the grid all is open.
--
-- One step, after the step's dabs:
--
-- 1. Coarse: the level is the mean @w@ of the wet cells (@w > 0@), 0 where none is, and the wet share is how many of
--    the cells are wet. Dry cells do not lower the level, since they may lie beyond a line.
-- 2. Coarse: the wet and the open shares are blurred across, with weights @exp(-(k / sigma)^2 / 2)@ for @k@ up to the
--    reach (@edgeReach / cell@, at least 0.5, rounded up, at most 16), where sigma is half the reach. Outside the grid
--    its border repeats.
-- 3. Coarse: both shares are blurred down in the same way, and the share from here on is the wet one over the open one,
--    1 where nothing is open. Where a coarse cell has any wet cell,
--    @v = gate * limited (v * (1 - drag) + viscosity * (the four neighbours' v - 4 * v) - pressure * slope)@, each
--    axis from -0.2 to 0.2. The slope is the sum of the two rises of the level, from the cell before to this one and
--    from this one to the next, each times the smaller gate of the two cells, over @2 * cell@. Elsewhere @v@ is 0.
-- 4. Every cell exchanges with its four neighbours, all from the state before the pass. Through the face from @a@ to
--    @b@, with @open = (1 - wall a) * (1 - wall b)@ and @both = min 1 (min (w a) (w b) / hold)@:
--
--    * @u = v + level * (w a - w b)@, from -0.2 to 0.2, with @v@ read between the coarse cells at the face's middle.
--      It is multiplied by the freed share of the cell the water leaves: with @wet = min 1 (w / hold + s / threshold)@
--      and @h@ of the cell it enters, @held = hold * (0.5 + h) * (1 - wet)@, and the share is @1 - held / w@, at
--      least 0.
--    * Water: @open * u * w@ of the cell it leaves.
--    * Pigment: @open * (p * g@ of the cell it leaves @+ both * mixing * (g a - g b))@, where
--      @p = u + both * slope * (h a - h b) * granulation@, from -0.2 to 0.2.
--    * Damp, from the damper cell if it has more than @minimum@: @open * spread * min (difference) (c - s)@ of the
--      drier one.
--
--    Then the paper drinks @min absorption w (c - s)@. Water loses that, @evaporation@ and @edgeEvaporation * edge@,
--    where @edge = 2 * (1 - share)@ from 0 to 1, with the share read between the coarse cells. A cell that is still
--    wet settles and lifts pigment by the contract's formulas; in one that is dry the damp loses @evaporation@ and
--    all the pigment settles.
module Amoeba.Watercolor.Model
  ( -- * What a painting is made of
    Parameters (..)
  , Pigment (..)
  , Brush (..)
  , Paper (..)
  , Recording (..)
  , Event (..)
  , parseParameters
  , parsePigments
  , parseRecording
  , scaled
    -- * The simulation
  , Plane (..)
  , at
  , Sheet (..)
  , Painting (..)
  , sheetOf
  , blank
  , dab
  , step
  , run
    -- * The picture
  , picture
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith)
import Amoeba.Hash (hash32, unit)
import Control.Monad (forM_, unless, when)
import Data.Aeson (FromJSON (..), withObject, (.:))
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Lazy as BL
import Data.List (find)
import qualified Data.Map.Strict as M
import Data.Text (Text)
import Data.Word (Word32, Word8)
import Foreign.ForeignPtr (withForeignPtr)
import Foreign.Ptr (castPtr)
import Foreign.Storable (peekElemOff, pokeElemOff)

-- What a painting is made of ------------------------------------------------

data Brush = Brush {brushWater, brushPigment :: Double}
  deriving (Eq, Show)

data Paper = Paper {paGrain, paDepth, paCapacityMin, paCapacityMax :: Double}
  deriving (Eq, Show)

data Parameters = Parameters
  { pStepsPerSecond :: Double
  , pCell :: Int
  , pPressure, pViscosity, pDrag, pLevel, pHold :: Double
  , pEvaporation, pEdgeEvaporation, pEdgeReach :: Double
  , pAbsorption, pSpread, pMinimum, pThreshold :: Double
  , pSettle, pLift, pSlope, pMixing :: Double
  , pBrushes :: M.Map Text Brush
  , pPapers :: M.Map Text Paper
  }
  deriving (Eq, Show)

data Pigment = Pigment
  { piKey :: Text
  , piAbsorption, piScattering :: [Double]
  , piGranulation, piStaining, piSpread :: Double
  }
  deriving (Eq, Show)

data Event = Event
  { evStep :: Int
  , evKind :: Text
  , evAt :: (Double, Double)
  , evRadius :: Double
  , evSlot :: Maybe Int
  , evAmount :: Double
  }
  deriving (Eq, Show)

data Recording = Recording
  { reCells :: (Int, Int)
  , reScale :: Double
  , reSeed :: Word32
  , rePaper :: Text
  , rePalette :: [Text]
  , reWalls :: [(Int, Int, Int, Int)]
  , reSteps :: Int
  , reEvents :: [Event]
  }
  deriving (Eq, Show)

instance FromJSON Brush where
  parseJSON = withObject "Brush" $ \o -> Brush <$> o .: "water" <*> o .: "pigment"

instance FromJSON Paper where
  parseJSON = withObject "Paper" $ \o -> Paper <$> o .: "grain" <*> o .: "depth" <*> o .: "capacityMin" <*> o .: "capacityMax"

instance FromJSON Parameters where
  parseJSON = withObject "Parameters" $ \o -> do
    flow <- o .: "flow"
    water <- o .: "water"
    capillary <- o .: "capillary"
    pigment <- o .: "pigment"
    Parameters
      <$> o .: "stepsPerSecond"
      <*> flow .: "cell"
      <*> flow .: "pressure"
      <*> flow .: "viscosity"
      <*> flow .: "drag"
      <*> flow .: "level"
      <*> flow .: "hold"
      <*> water .: "evaporation"
      <*> water .: "edgeEvaporation"
      <*> water .: "edgeReach"
      <*> capillary .: "absorption"
      <*> capillary .: "spread"
      <*> capillary .: "minimum"
      <*> capillary .: "threshold"
      <*> pigment .: "settle"
      <*> pigment .: "lift"
      <*> pigment .: "slope"
      <*> pigment .: "mixing"
      <*> o .: "brushes"
      <*> o .: "papers"

instance FromJSON Pigment where
  parseJSON = withObject "Pigment" $ \o ->
    Pigment <$> o .: "key" <*> o .: "absorption" <*> o .: "scattering" <*> o .: "granulation" <*> o .: "staining" <*> o .: "spread"

instance FromJSON Event where
  parseJSON = withObject "Event" $ \o ->
    Event <$> o .: "step" <*> o .: "kind" <*> o .: "at" <*> o .: "radius" <*> o .: "slot" <*> o .: "amount"

instance FromJSON Recording where
  parseJSON = withObject "Recording" $ \o ->
    Recording <$> o .: "cells" <*> o .: "scale" <*> o .: "seed" <*> o .: "paper" <*> o .: "palette" <*> o .: "walls" <*> o .: "steps" <*> o .: "events"

parseParameters :: BL.ByteString -> Either ContractError Parameters
parseParameters = decodeWith parseJSON

parsePigments :: BL.ByteString -> Either ContractError [Pigment]
parsePigments = decodeWith parseJSON

-- | Reads a recording and checks what the simulation relies on.
parseRecording :: BL.ByteString -> Either ContractError Recording
parseRecording bytes = do
  version <- decodeWith (withObject "Recording" (.: "version")) bytes
  when (version /= (1 :: Int)) $ Left (ContractError BadVersion "version" "expected version 1")
  r <- decodeWith parseJSON bytes
  let side n = n >= 1 && n <= 2048
      (width, height) = reCells r
      slots = length (rePalette r)
      sound e =
        evStep e >= 0 && evStep e < reSteps r && evRadius e >= 0.5 && evRadius e <= 1024 && evAmount e >= 0 && evAmount e <= 1
          && maybe (evKind e == "water") (\s -> evKind e `elem` ["drop", "brush"] && s >= 0 && s < slots) (evSlot e)
  unless (side width && side height) $ badValue "cells" "cells must be from 1 to 2048"
  unless (reScale r >= 0.25 && reScale r <= 4) $ badValue "scale" "scale must be from 0.25 to 4"
  unless (rePaper r `elem` ["smooth", "medium", "rough"]) $ badValue "paper" "paper must be \"smooth\", \"medium\" or \"rough\""
  unless (slots >= 1 && slots <= 4) $ badValue "palette" "palette must have 1 to 4 pigments"
  unless (reSteps r >= 1 && reSteps r <= 1000000) $ badValue "steps" "steps must be from 1 to 1000000"
  unless (all sound (reEvents r) && and (zipWith (<=) steps' (drop 1 steps'))) $ badValue "events" "an event is out of range or out of order"
  pure r
  where
    steps' = either (const []) (map evStep . reEvents) (decodeWith parseJSON bytes)

-- | The parameters on a grid of another scale: the contract's "Scale".
scaled :: Double -> Parameters -> Parameters
scaled scale p =
  p
    { pStepsPerSecond = pStepsPerSecond p * scale
    , pViscosity = min 0.2 (pViscosity p * scale)
    , pDrag = pDrag p / scale
    , pLevel = min 0.12 (pLevel p * scale)
    , pEvaporation = pEvaporation p / scale
    , pEdgeEvaporation = pEdgeEvaporation p / scale
    , pEdgeReach = pEdgeReach p * scale
    , pAbsorption = pAbsorption p / scale
    , pSpread = min 0.2 (pSpread p * scale)
    , pSettle = pSettle p / scale
    , pLift = pLift p / scale
    , pSlope = pSlope p * scale
    , pMixing = min 0.05 (pMixing p * scale)
    , pPapers = M.map (\q -> q {paGrain = paGrain q * scale}) (pPapers p)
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
  mixed fy (mixed fx (from x0 y0) (from (x0 + 1) y0)) (mixed fx (from x0 (y0 + 1)) (from (x0 + 1) (y0 + 1)))
  where
    (x0, y0) = (floor (x - 0.5), floor (y - 0.5)) :: (Int, Int)
    (fx, fy) = (x - 0.5 - fromIntegral x0, y - 0.5 - fromIntegral y0)
    from i j = at p (max 0 (min (w - 1) i)) (max 0 (min (h - 1) j))
    mixed t a b = a + t * (b - a)
{-# INLINE between #-}

-- The simulation -------------------------------------------------------------

-- | The paper: its height, the water it holds, the walls, and the coarse cells' gates.
data Sheet = Sheet
  { shHeight, shCapacity, shWall :: !Plane
  , shOpen, shSideways, shDown :: !Plane -- ^ coarse
  }

data Painting = Painting
  { paWater, paDamp :: !Plane
  , paCarried, paSettled :: ![Plane] -- ^ one of each per pigment of the palette
  , paFlowX, paFlowY :: !Plane -- ^ coarse
  }
  deriving (Eq)

sheetOf :: Parameters -> Recording -> Sheet
sheetOf p r = Sheet heights (plane w h (\x y -> paCapacityMin paper + at heights x y * (paCapacityMax paper - paCapacityMin paper))) walls (gate (\xs ys -> mean [open x y | y <- ys, x <- xs])) (gate (\xs ys -> mean [minimum [open x y | x <- xs] | y <- ys])) (gate (\xs ys -> mean [minimum [open x y | y <- ys] | x <- xs]))
  where
    gate f = plane (coarse p w) (coarse p h) (\i j -> f (within p w i) (within p h j))
    open x y = 1 - at walls x y
    mean xs = sum xs / fromIntegral (length xs)
    (w, h) = reCells r
    paper = M.findWithDefault (Paper 6 0 0.5 0.5) (rePaper r) (pPapers p)
    heights = plane w h $ \x y -> 0.5 + paDepth paper * ((4 * noise 0 x y + 2 * noise 1 x y + noise 2 x y) / 7 - 0.5)
    walls = plane w h $ \x y -> if any (\(x0, y0, bw, bh) -> x >= x0 && x < x0 + bw && y >= y0 && y < y0 + bh) (reWalls r) then 1 else 0
    noise o x y =
      let side = paGrain paper / 2 ^ o
          (qx, qy) = (fromIntegral x / side, fromIntegral y / side) :: (Double, Double)
          (m, n) = (floor qx, floor qy) :: (Word32, Word32)
          smooth t = t * t * (3 - 2 * t)
          (u, v) = (smooth (qx - fromIntegral m), smooth (qy - fromIntegral n))
          corner i j = unit (hash32 (reSeed r) (fromIntegral (o :: Int)) i j)
          mixed t a b = a + t * (b - a)
       in mixed v (mixed u (corner m n) (corner (m + 1) n)) (mixed u (corner m (n + 1)) (corner (m + 1) (n + 1)))

-- | How many coarse cells lie along a side of n cells, and the cells that one of them covers.
coarse :: Parameters -> Int -> Int
coarse p n = (n + pCell p - 1) `div` pCell p

within :: Parameters -> Int -> Int -> [Int]
within p n i = [i * pCell p .. min n ((i + 1) * pCell p) - 1]

-- | Dry, white paper.
blank :: Parameters -> Recording -> Painting
blank p r = Painting none none slots slots still still
  where
    (w, h) = reCells r
    none = plane w h (\_ _ -> 0)
    slots = map (const none) (rePalette r)
    still = plane (coarse p w) (coarse p h) (\_ _ -> 0)

dab :: Parameters -> Sheet -> Event -> Painting -> Painting
dab p sheet e s =
  s
    { paWater = add 2 (brushWater brush) (paWater s)
    , paCarried = zipWith (\slot g -> if Just slot == evSlot e then add 4 (brushPigment brush) g else g) [0 ..] (paCarried s)
    }
  where
    brush = M.findWithDefault (Brush 0 0) (evKind e) (pBrushes p)
    (cx, cy) = evAt e
    add most share old = plane (plWidth old) (plHeight old) $ \x y ->
      let (dx, dy) = ((fromIntegral x + 0.5 - cx) / evRadius e, (fromIntegral y + 0.5 - cy) / evRadius e)
          inside = max 0 (1 - dx * dx - dy * dy)
       in if inside > 0 then min most (at old x y + inside * inside * seen x y * evAmount e * share) else at old x y
    -- The least open of the cells on the straight way from the middle's cell to this one.
    (mx, my) = (floor cx, floor cy) :: (Int, Int)
    seen x y = go 0 mx my 1
      where
        (across, down) = (x - mx, y - my)
        far = max 1 (max (abs across) (abs down))
        go i ax ay least
          | i > far || least <= 0 = least
          | otherwise =
              let (bx, by) = (mx + along across i far, my + along down i far)
                  corner = if bx /= ax && by /= ay then max (clear bx ay) (clear ax by) else 1
               in go (i + 1) bx by (min least (min corner (clear bx by)))
    along d i far = signum d * ((2 * abs d * i + far) `div` (2 * far))
    clear x y = if x < 0 || y < 0 || x >= plWidth (shWall sheet) || y >= plHeight (shWall sheet) then 1 else 1 - at (shWall sheet) x y :: Double

-- | One step with parameters already at the painting's scale.
step :: Parameters -> [Pigment] -> Sheet -> Painting -> Painting
step p palette sheet s =
  Painting
    { paWater = water
    , paDamp = plane w h $ \x y -> let v = damp1 x y + drunk x y in if at water x y > 0 then v else max 0 (v - pEvaporation p)
    , paCarried = map fst pigments
    , paSettled = map snd pigments
    , paFlowX = flowX
    , paFlowY = flowY
    }
  where
    Plane w h _ = paWater s
    Plane cw ch _ = paFlowX s
    cell = pCell p

    -- Pass 1
    overCells f i j = sum [f x y | y <- within p h j, x <- within p w i]
    wetCells = overCells (\x y -> if at (paWater s) x y > 0 then 1 else 0)
    level = plane cw ch $ \i j -> let wet = wetCells i j in if wet > 0 then overCells (at (paWater s)) i j / wet else 0
    share = plane cw ch $ \i j -> wetCells i j / overCells (\_ _ -> 1) i j

    -- Passes 2 and 3
    reach = max 0.5 (pEdgeReach p / fromIntegral cell)
    far = min 16 (ceiling reach) :: Int
    weights = [(k, exp (-0.5 * (fromIntegral k / (0.5 * reach)) ^ (2 :: Int))) | k <- [-far .. far]]
    inX i = max 0 (min (cw - 1) i)
    inY j = max 0 (min (ch - 1) j)
    blurred q = let across = plane cw ch $ \i j -> sum [weight * at q (inX (i + k)) j | (k, weight) <- weights]
                 in plane cw ch $ \i j -> sum [weight * at across i (inY (j + k)) | (k, weight) <- weights]
    (wetNear, openNear) = (blurred share, blurred (shOpen sheet))
    shareNear = plane cw ch $ \i j -> if at openNear i j > 0 then at wetNear i j / at openNear i j else 1
    faster old gates (dx, dy) = plane cw ch $ \i j ->
      if at share i j <= 0
        then 0
        else
          let v = at old i j
              around = at old (inX (i + 1)) j + at old (inX (i - 1)) j + at old i (inY (j + 1)) + at old i (inY (j - 1)) - 4 * v
              here = at gates i j
              near q k = at q (inX (i + k * dx)) (inY (j + k * dy))
              rises = (near level 1 - at level i j) * min here (near gates 1) + (at level i j - near level (-1)) * min here (near gates (-1))
           in here * limited (v * (1 - pDrag p) + pViscosity p * around - pPressure p * rises / (2 * fromIntegral cell))
    flowX = faster (paFlowX s) (shSideways sheet) (1, 0)
    flowY = faster (paFlowY s) (shDown sheet) (0, 1)
    coarsely q x y = between q (x / fromIntegral cell) (y / fromIntegral cell)

    -- Pass 4. A face's grid holds what passes from the cell before it (to the left, or above) to the cell itself.
    limited = max (-0.2) . min 0.2
    facesX f = plane w h $ \x y -> if x == 0 then 0 else f (x - 1) y x y
    facesY f = plane w h $ \x y -> if y == 0 then 0 else f x (y - 1) x y
    open ax ay bx by = (1 - at (shWall sheet) ax ay) * (1 - at (shWall sheet) bx by)
    speed v ax ay bx by = u * (if u > 0 then freed ax ay bx by else freed bx by ax ay)
      where u = limited (v + pLevel p * (at (paWater s) ax ay - at (paWater s) bx by))
    freed ax ay bx by = if wa > held then 1 - held / wa else 0
      where
        wa = at (paWater s) ax ay
        wet = min 1 (at (paWater s) bx by / pHold p + at (paDamp s) bx by / pThreshold p)
        held = pHold p * (0.5 + at (shHeight sheet) bx by) * (1 - wet)
    speedX = facesX $ \ax ay bx by -> speed (coarsely flowX (fromIntegral bx) (fromIntegral by + 0.5)) ax ay bx by
    speedY = facesY $ \ax ay bx by -> speed (coarsely flowY (fromIntegral bx + 0.5) (fromIntegral by)) ax ay bx by
    leaving u q ax ay bx by = if u > 0 then u * at q ax ay else u * at q bx by
    waterFace u ax ay bx by = open ax ay bx by * leaving (at u bx by) (paWater s) ax ay bx by
    dampFace ax ay bx by
      | sa > sb = if sa > pMinimum p then passed sa sb bx by else 0
      | sb > pMinimum p = negate (passed sb sa ax ay)
      | otherwise = 0
      where
        (sa, sb) = (at (paDamp s) ax ay, at (paDamp s) bx by)
        passed more less x y = open ax ay bx by * pSpread p * max 0 (min (more - less) (at (shCapacity sheet) x y - less))
    pigmentFace u granulation g ax ay bx by =
      open ax ay bx by * (leaving (limited (at u bx by + both * pSlope p * (at (shHeight sheet) ax ay - at (shHeight sheet) bx by) * granulation)) g ax ay bx by + both * pMixing p * (at g ax ay - at g bx by))
      where both = min 1 (min (at (paWater s) ax ay) (at (paWater s) bx by) / pHold p)
    moved q fx fy = plane w h $ \x y ->
      max 0 (at q x y + at fx x y - (if x + 1 < w then at fx (x + 1) y else 0) + at fy x y - (if y + 1 < h then at fy x (y + 1) else 0))

    water1 = moved (paWater s) (facesX (waterFace speedX)) (facesY (waterFace speedY))
    !damp = moved (paDamp s) (facesX dampFace) (facesY dampFace)
    damp1 = at damp
    drunk x y = min (min (pAbsorption p) (at water1 x y)) (max 0 (at (shCapacity sheet) x y - at damp x y))
    water = plane w h $ \x y ->
      let edge = max 0 (min 1 (2 * (1 - coarsely shareNear (fromIntegral x + 0.5) (fromIntegral y + 0.5))))
       in max 0 (at water1 x y - drunk x y - pEvaporation p - pEdgeEvaporation p * edge)

    pigments = zipWith3 pigmentStep palette (paCarried s) (paSettled s)
    pigmentStep k g d = (plane w h (\x y -> if wetAt x y then at g1 x y + change x y else 0), plane w h (\x y -> if wetAt x y then at d x y - change x y else at d x y + at g1 x y))
      where
        !g1 = moved g (facesX (pigmentFace speedX (piGranulation k) g)) (facesY (pigmentFace speedY (piGranulation k) g))
        wetAt x y = at water x y > 0
        change x y =
          let height = at (shHeight sheet) x y
              down = at g1 x y * (1 - height * piGranulation k) * pSettle p * (1 - piSpread k)
              up = at d x y * (1 + (height - 1) * piGranulation k) * pLift p * (1 - piStaining k)
           in up - down

-- | The whole recording. The parameters are the contract's, at scale 1.
run :: Parameters -> [Pigment] -> Recording -> Either ContractError Painting
run parameters pigments r = do
  palette <- mapM (\key -> maybe (badValue "palette" "no such pigment") Right (find ((== key) . piKey) pigments)) (rePalette r)
  let p = scaled (reScale r) parameters
      sheet = sheetOf p r
      one (s, events) n =
        let (now, later) = span ((== n) . evStep) events
            !next = step p palette sheet (foldl' (flip (dab p sheet)) s now)
         in (next, later)
  pure (fst (foldl' one (blank p r, reEvents r) [0 .. reSteps r - 1]))

-- The picture ----------------------------------------------------------------

-- | The painting on white paper, straight RGBA, one pixel per cell. Walls are drawn dark.
picture :: [Pigment] -> Recording -> Sheet -> Painting -> B.ByteString
picture pigments r sheet s = B.pack (concat [pixel x y | y <- [0 .. h - 1], x <- [0 .. w - 1]])
  where
    (w, h) = reCells r
    palette = [k | key <- rePalette r, Just k <- [find ((== key) . piKey) pigments]]
    pixel x y = map (byte . (* (1 - 0.8 * at (shWall sheet) x y)) . encoded . channel) [0, 1, 2] ++ [255]
      where
        amounts = zipWith (\g d -> at g x y + at d x y) (paCarried s) (paSettled s)
        channel c = layer (sum (zipWith (\x' k -> x' * piAbsorption k !! c) amounts palette)) (sum (zipWith (\x' k -> x' * piScattering k !! c) amounts palette))
    layer k s' = if s' < 1e-6 then 1 else let a = 1 + k / s'
                                              b = sqrt (a * a - 1)
                                              q = min 20 (b * s')
                                              d = a * sinh q + b * cosh q
                                           in sinh q / d + (b / d) ^ (2 :: Int) / (1 - sinh q / d)
    encoded v = if v <= 0.0031308 then 12.92 * v else 1.055 * v ** (1 / 2.4) - 0.055
    byte v = round (255 * max 0 (min 1 v)) :: Word8
