{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Acsta studio's acrylic plate, cut from a drawing's alpha ("Plate" in contract/README.md): the outline of the
-- cut, the foot of a standee or the hole of a keychain, and the distance field the page's renderer follows light
-- with. Lengths are millimetres, y up; masks and fields work in cells, bottom row first.
module Amoeba.Plate
  ( PlateRequest (..)
  , PlatePiece (..)
  , Hole (..)
  , Stand (..)
  , Plate (..)
  , Box
  , parsePlateRequest
  , cutPlate
  , plateField
  , baseCorner
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, inUnit, safeInt)
import Amoeba.Plate.Distance (grow, nearest, nearestCell, shrink, signedDistance)
import Amoeba.Plate.Grid
import Amoeba.Plate.Outline (Point, along, outline)
import Control.Monad (unless, when)
import Data.Aeson (ToJSON (..), Value (Null), object, withObject, (.:), (.=))
import Data.Aeson.Types (explicitParseField, explicitParseFieldMaybe, parseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.IntMap.Strict as IM
import Data.List (maximumBy, sortOn)
import qualified Data.Map.Strict as M
import Data.Ord (comparing)
import Data.Text (Text)

data PlatePiece = Standee | Keychain Hole
  deriving (Eq, Show)

data Hole = Hole
  { holeAt :: Double -- ^ 0 to 1 along the outline
  , holeDiameter :: Double
  }
  deriving (Eq, Show)

data PlateRequest = PlateRequest
  { reqWidth :: Int
  , reqHeight :: Int
  , reqMmPerCell :: Double
  , reqMargin :: Double
  , reqPiece :: PlatePiece
  , reqTab :: Maybe Double -- ^ how wide a standee's tab is, when the shop says so
  , reqBase :: Maybe (Double, Double) -- ^ its base's width and depth, likewise
  }
  deriving (Eq, Show)

-- | Lower left corner, width and height.
type Box = (Double, Double, Double, Double)

data Plate = Plate
  { plateBox :: Box -- ^ what the field covers
  , plateDrawing :: Box -- ^ where the alpha grid lies
  , plateOutline :: [Point] -- ^ counterclockwise, without the hole
  , plateBridges :: Int
  , plateFootWidth :: Maybe Double
  , plateStand :: Maybe Stand
  , plateHole :: Maybe (Point, Double) -- ^ centre and diameter
  , plateDistance :: Field -- ^ to the nearest cut, negative inside
  }

-- | How a standee stands: the tab under the middle of its foot is as deep as the base is thick, and goes through a
-- slot in the middle of the base.
data Stand = Stand
  { standTab :: Double -- ^ its width
  , standBase :: (Double, Double) -- ^ width and depth
  }
  deriving (Eq, Show)

-- | How far the foot reaches past its tab on both sides together, so that the piece rests on the base.
shoulders :: Double
shoulders = 6

-- | The corners of a rounded base.
baseCorner :: Double
baseCorner = 8

-- | The radius notches are filled to: a cutter cannot follow narrower ones, and they snap.
close :: Double
close = 4.5

-- | Half the width of a bridge, and the least clear acrylic around a hole.
halfBridge, rim :: Double
halfBridge = 2.5
rim = 2.5

maxSide :: Int
maxSide = 440

-- | Reads a request, checking the validation table in its order.
parsePlateRequest :: BL.ByteString -> Either ContractError PlateRequest
parsePlateRequest bytes = do
  ((version, piece, width, height, cell, margin, hole), (tab, base)) <- decodeWith requestParser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  unless (piece `elem` ["standee", "keychain" :: Text]) $ badValue "piece" "piece must be \"standee\" or \"keychain\""
  let side n = n >= 1 && n <= fromIntegral maxSide
  unless (side width) $ badValue "width" "width must be from 1 to 440"
  unless (side height) $ badValue "height" "height must be from 1 to 440"
  unless (cell >= 0.05 && cell <= 0.5) $ badValue "mmPerCell" "mmPerCell must be from 0.05 to 0.5"
  unless (margin >= 1 && margin <= 6) $ badValue "margin" "margin must be from 1 to 6"
  kind <- case (piece == "keychain", hole) of
    (False, Nothing) -> pure Standee
    (True, Just (at, diameter)) -> do
      unless (inUnit at) $ badValue "hole.at" "at must be from 0 to 1"
      unless (diameter >= 2 && diameter <= 6) $ badValue "hole.diameter" "diameter must be from 2 to 6"
      pure (Keychain (Hole at diameter))
    _ -> badValue "hole" "a keychain has a hole and a standee has none"
  unless (all (\t -> t >= 5 && t <= 40) tab) $ badValue "tab" "tab must be from 5 to 40"
  unless (all (\(w, d) -> all (\v -> v >= 20 && v <= 200) [w, d]) base) $ badValue "base" "base must be from 20 to 200 wide and deep"
  pure (PlateRequest (fromIntegral width) (fromIntegral height) cell margin kind tab base)
  where
    requestParser = withObject "PlateRequest" $ \o ->
      (,)
        <$> ( (,,,,,,)
                <$> explicitParseField safeInt o "version"
                <*> o .: "piece"
                <*> explicitParseField safeInt o "width"
                <*> explicitParseField safeInt o "height"
                <*> explicitParseField finiteNumber o "mmPerCell"
                <*> explicitParseField finiteNumber o "margin"
                <*> (parseField o "hole" >>= holeParser)
            )
        <*> ((,) <$> optional finiteNumber o "tab" <*> optional (withObject "Base" (\b -> (,) <$> explicitParseField finiteNumber b "width" <*> explicitParseField finiteNumber b "depth")) o "base")
    optional = explicitParseFieldMaybe
    holeParser Null = pure Nothing
    holeParser v = Just <$> withObject "Hole" (\o -> (,) <$> explicitParseField finiteNumber o "at" <*> explicitParseField finiteNumber o "diameter") v

-- | Cuts the plate, following the numbered steps of the README. The alpha is one byte per cell, top row first.
cutPlate :: PlateRequest -> B.ByteString -> Either ContractError Plate
cutPlate r alpha
  | B.length alpha /= reqWidth r * reqHeight r = badValue "alpha" "expected one alpha byte per cell"
  | otherwise = case inkedRows of
      [] -> Left (ContractError EmptyDrawing "alpha" "nothing in the drawing is visible")
      (lowest, _) : _ -> Right (shape lowest)
  where
    cell = reqMmPerCell r
    mm = (/ cell)
    -- Room for the margin, a closing, and the foot or the hole's tab.
    pad = ceiling (mm (reqMargin r + close + 12)) :: Int
    width = reqWidth r + 2 * pad
    height = reqHeight r + 2 * pad
    closing = shrink (mm close) . grow (mm close)

    -- Step 1. Rows from the bottom, 1 for ink.
    rows = [B.map (\a -> if a >= 26 then 1 else 0) (B.take (reqWidth r) (B.drop (j * reqWidth r) alpha)) | j <- [reqHeight r - 1, reqHeight r - 2 .. 0]]
    inkedRows = filter (B.elem 1 . snd) (zip [pad ..] rows)
    side = B.replicate pad 0
    ends = B.replicate (pad * width) 0
    ink = maskFromBytes width height (B.concat (ends : concat [[side, row, side] | row <- rows] ++ [ends]))

    -- Steps 2 and 3.
    (bridges, joined) = joinParts (mm halfBridge) (shrink (mm close) (grow (mm (reqMargin r + close)) ink))
    body = if bridges > 0 then closing joined else joined

    shape lowest = case reqPiece r of
      Standee ->
        let foot = maximum [25, maybe 0 (+ shoulders) (reqTab r), cell * fromIntegral (right - left)]
            place = Place cell (cell * fromIntegral (left + right) / (-2)) (reqMargin r + 1 - cell * fromIntegral lowest)
            inFoot (x, y) = abs x <= foot / 2 && y >= 0 && y <= reqMargin r + 5
         in plate place (paintNear place (0, reqMargin r / 2) (foot + 12) inFoot body) (Just (foot, standFor foot)) Nothing
      Keychain hole ->
        let place = Place cell (cell * fromIntegral width / (-2)) (cell * fromIntegral height / (-2))
            centre = holeCentre place hole (softened (fillGaps body))
            tab = holeDiameter hole / 2 + rim
         in plate place (paintNear place centre tab (\p -> squared p centre <= tab * tab) body) Nothing (Just (centre, holeDiameter hole))
      where
        standFor foot = Stand (maybe (min (foot - shoulders) usual) id (reqTab r)) (maybe (usualBase foot) id (reqBase r))
        -- The pairs of tab and size that one large shop sells (docs/research/2026-12-24-acrylic-print-shops.md).
        usual
          | longer <= 70 = 10
          | longer <= 100 = 18
          | otherwise = 25
        longer = cell * fromIntegral (max (reqWidth r) (reqHeight r))
        usualBase foot = let across = maximum [foot + 10, 0.6 * cell * fromIntegral (reqWidth r), 45] in (across, min 60 (max 30 (0.6 * across)))
        feet = map snd (take (max 1 (length inkedRows * 8 `div` 100)) inkedRows)
        left = pad + minimum (map (B.length . B.takeWhile (== 0)) feet)
        right = pad + maximum (map (B.length . B.dropWhileEnd (== 0)) feet)

    -- Steps 5 to 8.
    plate place mask foot hole =
      Plate
        { plateBox = boxOf place 0 0 width height
        , plateDrawing = boxOf place pad pad (reqWidth r) (reqHeight r)
        , plateOutline = map (tenThousandth . toMm place) (outline field)
        , plateBridges = bridges
        , plateFootWidth = fst <$> foot
        , plateStand = snd <$> foot
        , plateHole = hole
        , plateDistance = maybe id (drill place) hole (mapField (\_ _ d -> d * cell) field)
        }
      where
        field = softened (fillGaps (closing mask))
    drill place (centre, diameter) = mapField $ \i j d ->
      max d (diameter / 2 - sqrt (squared (toMm place (fromIntegral i + 0.5, fromIntegral j + 0.5)) centre))
    tenThousandth (x, y) = (short x, short y)
    short x = fromIntegral (round (x * 10000) :: Int) / 10000

-- | The signed distance in cells, with the steps of the grid smoothed away.
softened :: Mask -> Field
softened = blur 2 . blur 2 . signedDistance

-- | Where the grid lies: millimetres per cell, and the grid's lower left corner.
data Place = Place Double Double Double

toMm :: Place -> Point -> Point
toMm (Place cell x0 y0) (x, y) = (x0 + cell * x, y0 + cell * y)

boxOf :: Place -> Int -> Int -> Int -> Int -> Box
boxOf place@(Place cell _ _) i j w h = (x, y, cell * fromIntegral w, cell * fromIntegral h)
  where
    (x, y) = toMm place (fromIntegral i, fromIntegral j)

squared :: Point -> Point -> Double
squared (ax, ay) (bx, by) = (ax - bx) * (ax - bx) + (ay - by) * (ay - by)

-- | Adds the cells whose centres pass a test in millimetres, looking only within a distance of a point.
paintNear :: Place -> Point -> Double -> (Point -> Bool) -> Mask -> Mask
paintNear place@(Place cell x0 y0) (x, y) reach test = paint (range x x0) (range y y0) (\i j -> test (toMm place (fromIntegral i + 0.5, fromIntegral j + 0.5)))
  where
    range v v0 = (floor ((v - reach - v0) / cell), ceiling ((v + reach - v0) / cell))

-- | Step 3: the mask with its loose parts joined by bridges, and how many it took. The candidates are the pairs
-- of parts that own neighbouring cells, each owned by the nearest part; the shortest ones that join
-- everything are kept (Kruskal), which costs the same for two parts as for two hundred.
joinParts :: Double -> Mask -> (Int, Mask)
joinParts half mask
  | partCount split < 2 = (0, mask)
  | otherwise = (length kept, foldl' bridge mask kept)
  where
    split = parts mask
    near = nearest mask
    w = maskWidth mask
    h = maskHeight mask
    -- Two parts or more, so every cell has a nearest one.
    candidates = M.toList (foldl' (\found (ends, shortest) -> M.insertWith min ends shortest found) M.empty (links 0))
    links k
      | k >= w * h = []
      | k `rem` w < w - 1, k `quot` w < h - 1 = link k (k + 1) (link k (k + w) (links (k + 1)))
      | k `rem` w < w - 1 = link k (k + 1) (links (k + 1))
      | k `quot` w < h - 1 = link k (k + w) (links (k + 1))
      | otherwise = links (k + 1)
    link k l rest
      | a == b = rest
      | a < b = ((a, b), (apart p q, p, q)) : rest
      | otherwise = ((b, a), (apart p q, q, p)) : rest
      where
        (m, n) = (nearestCell near k, nearestCell near l)
        (a, b) = (partAt split m, partAt split n)
        (p, q) = (cellAt m, cellAt n)
    cellAt k = let (j, i) = k `quotRem` w in (i, j)
    apart (a, b) (c, d) = (a - c) * (a - c) + (b - d) * (b - d) :: Int
    kept = go IM.empty (sortOn (\(ends, (d, _, _)) -> (d, ends)) candidates)
    go _ [] = []
    go roots (((a, b), (_, p, q)) : rest)
      | ra == rb = go roots rest
      | otherwise = (p, q) : go (IM.insert rb ra roots) rest
      where
        ra = root roots a
        rb = root roots b
    root roots a = maybe a (root roots) (IM.lookup a roots)
    bridge m ((a, b), (c, d)) = paint (min a c - reach, max a c + reach) (min b d - reach, max b d + reach) (\i j -> besides (int i, int j) <= half * half) m
      where
        reach = ceiling half
        int = fromIntegral :: Int -> Double
        (ax, ay) = (int a, int b)
        (dx, dy) = (int c - ax, int d - ay)
        besides (x, y) = squared (x, y) (ax + dx * t, ay + dy * t)
          where
            t = max 0 (min 1 (((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))

-- | Step 4, keychain: the point at the hole's fraction of the outline, clockwise from the middle of its top,
-- moved out by the hole's radius.
holeCentre :: Place -> Hole -> Field -> Point
holeCentre place hole field = (x + gx * out, y + gy * out)
  where
    clockwise = reverse (outline field)
    fromTop = rotated (fst (maximumBy (comparing (\(_, (px, py)) -> (py, negate px))) (zip [0 ..] clockwise))) clockwise
    flat = length (takeWhile ((>= maximum (map snd clockwise) - 1e-6) . snd) fromTop)
    p@(u, v) = along (holeAt hole) (rotated (flat `div` 2) fromTop)
    rotated n loop = let (before, after) = splitAt n loop in after ++ before
    (x, y) = toMm place p
    slope du dv = sample field (u + du) (v + dv) - sample field (u - du) (v - dv)
    (sx, sy) = (slope 1 0, slope 0 1)
    steep = sqrt (sx * sx + sy * sy)
    (gx, gy) = if steep > 0 then (sx / steep, sy / steep) else (0, 1)
    out = holeDiameter hole / 2

-- | The field between cell centres.
sample :: Field -> Double -> Double -> Double
sample field x y = mix (mix (at 0 0) (at 1 0) fx) (mix (at 0 1) (at 1 1) fx) fy
  where
    i = floor (x - 0.5) :: Int
    j = floor (y - 0.5) :: Int
    fx = x - 0.5 - fromIntegral i
    fy = y - 0.5 - fromIntegral j
    at di dj = fieldAt field (i + di) (j + dj)
    mix a b t = a + (b - a) * t

-- | The distance field as the page reads it: 32-bit floats in millimetres, bottom row first.
plateField :: Plate -> B.ByteString
plateField = fieldBytes . plateDistance

instance ToJSON Plate where
  toJSON p =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "grid" .= [fieldWidth (plateDistance p), fieldHeight (plateDistance p)]
      , "box" .= plateBox p
      , "drawing" .= plateDrawing p
      , "outline" .= plateOutline p
      , "bridges" .= plateBridges p
      , "footWidth" .= plateFootWidth p
      , "stand" .= fmap (\(Stand tab (across, deep)) -> object ["tab" .= tab, "base" .= object ["width" .= across, "depth" .= deep, "corner" .= baseCorner]]) (plateStand p)
      , "hole" .= fmap (\(centre, diameter) -> object ["center" .= centre, "diameter" .= diameter]) (plateHole p)
      ]
