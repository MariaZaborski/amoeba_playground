{-# OPTIONS_GHC -O2 #-}

-- | Closed paths for cutters and drawing programs: lines and cubic Bézier curves, in millimetres, y up. The plate's
-- outline is a loop of about a thousand short lines; 'smoothLoop' turns it into the few curves a person would draw
-- (Schneider, "An Algorithm for Automatically Fitting Digitized Curves", 1990).
module Amoeba.Print.Path
  ( Point
  , Path (..)
  , Segment (..)
  , smoothLoop
  , polygon
  , roundedBox
  , ellipse
  , circle
  , flatten
  , mapPath
  , pathBounds
  , segmentCount
  ) where

import Amoeba.Plate.Outline (Point)
import qualified Data.IntMap.Strict as IM

-- | A closed path: where it starts, and what follows. The last segment ends where the path starts.
data Path = Path Point [Segment]
  deriving (Eq, Show)

data Segment
  = Line Point
  | Curve Point Point Point -- ^ two control points and the end
  deriving (Eq, Show)

mapPath :: (Point -> Point) -> Path -> Path
mapPath f (Path from segments) = Path (f from) (map segment segments)
  where
    segment (Line p) = Line (f p)
    segment (Curve a b p) = Curve (f a) (f b) (f p)

segmentCount :: Path -> Int
segmentCount (Path _ segments) = length segments

-- | Left, bottom, right and top of a path, to a hundredth of a millimetre.
pathBounds :: Path -> (Double, Double, Double, Double)
pathBounds path = (minimum xs, minimum ys, maximum xs, maximum ys)
  where
    (xs, ys) = unzip (flatten 0.01 path)

polygon :: [Point] -> Path
polygon [] = Path (0, 0) []
polygon ps@(p : rest) = Path p (map Line (rest ++ take 1 ps))

-- | How far a quarter circle's control points lie from its ends, for a radius of 1.
quarter :: Double
quarter = 0.5522847498307936

ellipse :: Point -> Double -> Double -> Path
ellipse (x, y) a b =
  Path
    (x + a, y)
    [ Curve (x + a, y + kb) (x + ka, y + b) (x, y + b)
    , Curve (x - ka, y + b) (x - a, y + kb) (x - a, y)
    , Curve (x - a, y - kb) (x - ka, y - b) (x, y - b)
    , Curve (x + ka, y - b) (x + a, y - kb) (x + a, y)
    ]
  where
    (ka, kb) = (quarter * a, quarter * b)

circle :: Point -> Double -> Path
circle centre r = ellipse centre r r

-- | A box by its centre, size and corner radius, 0 for square corners.
roundedBox :: Point -> (Double, Double) -> Double -> Path
roundedBox (x, y) (w, h) r
  | r <= 0 = polygon [(x - a, y - b), (x + a, y - b), (x + a, y + b), (x - a, y + b)]
  | otherwise =
      Path
        (x - a + r, y - b)
        [ Line (x + a - r, y - b)
        , Curve (x + a - k, y - b) (x + a, y - b + k) (x + a, y - b + r)
        , Line (x + a, y + b - r)
        , Curve (x + a, y + b - k) (x + a - k, y + b) (x + a - r, y + b)
        , Line (x - a + r, y + b)
        , Curve (x - a + k, y + b) (x - a, y + b - k) (x - a, y + b - r)
        , Line (x - a, y - b + r)
        , Curve (x - a, y - b + k) (x - a + k, y - b) (x - a + r, y - b)
        ]
  where
    (a, b) = (w / 2, h / 2)
    k = r * (1 - quarter)

-- | The path as points no farther than about `tolerance` from it, without repeating the first.
flatten :: Double -> Path -> [Point]
flatten tolerance (Path from segments) = dropEnd (go from segments)
  where
    go p [] = [p]
    go p (Line q : rest) = p : go q rest
    go p (Curve a b q : rest) = p : [cubicAt (p, a, b, q) (fromIntegral i / fromIntegral n) | i <- [1 .. n - 1]] ++ go q rest
      where
        -- The error of n chords is at most the largest second difference over n².
        bend = max (norm (p .-. 2 *. a .+. b)) (norm (a .-. 2 *. b .+. q))
        n = max 1 (ceiling (sqrt (0.75 * bend / tolerance))) :: Int
    dropEnd ps = take (length ps - 1) ps

infixl 6 .+., .-.
infixl 7 *.

(.+.), (.-.) :: Point -> Point -> Point
(ax, ay) .+. (bx, by) = (ax + bx, ay + by)
(ax, ay) .-. (bx, by) = (ax - bx, ay - by)

(*.) :: Double -> Point -> Point
k *. (x, y) = (k * x, k * y)

dot :: Point -> Point -> Double
dot (ax, ay) (bx, by) = ax * bx + ay * by

norm :: Point -> Double
norm p = sqrt (dot p p)

unit :: Point -> Point
unit p = let l = norm p in if l < 1e-12 then (0, 0) else (1 / l) *. p

type Cubic = (Point, Point, Point, Point)

cubicAt :: Cubic -> Double -> Point
cubicAt (a, b, c, d) t = (s * s * s) *. a .+. (3 * s * s * t) *. b .+. (3 * s * t * t) *. c .+. (t * t * t) *. d
  where
    s = 1 - t

-- | A closed loop of points as curves that stay within `tolerance` of every point. Corners stay corners: points
-- where the loop turns by more than 40° over a stretch of about `reach` on both sides.
smoothLoop :: Double -> Double -> [Point] -> Path
smoothLoop tolerance reach loop
  | n < 8 = polygon loop
  | otherwise = Path (at first) (concat (zipWith piece breaks (drop 1 breaks ++ [first + n])))
  where
    n = length loop
    points = IM.fromDistinctAscList (zip [0 ..] loop)
    at i = points IM.! (i `mod` n)
    -- The direction from a point to the one `reach` away along the loop, in steps of +1 or -1.
    towards step i = unit (go (1 :: Int) .-. at i)
      where
        go k
          | k * 4 >= n || norm (at (i + step * k) .-. at i) >= reach = at (i + step * k)
          | otherwise = go (k + 1)
    turning = IM.fromDistinctAscList [(i, dot (towards 1 i) ((-1) *. towards (-1) i)) | i <- [0 .. n - 1]]
    sharpness i = turning IM.! (i `mod` n)
    -- The sharpest point of each run of sharp ones.
    corners = [i | i <- [0 .. n - 1], sharpness i < cos (40 * pi / 180), all (\k -> sharpness i < sharpness (i - k) && sharpness i <= sharpness (i + k)) [1 .. run]]
    run = max 1 (min (n `div` 4) (ceiling (reach / spacing)))
    spacing = sum (zipWith (\p q -> norm (q .-. p)) loop (drop 1 loop)) / fromIntegral (n - 1)
    (breaks, isCorner) = case corners of
      [] -> ([0], False)
      _ -> (corners, True)
    first = case breaks of
      b : _ -> b
      [] -> 0
    piece i j = fitCubics tolerance [at k | k <- [i .. j]] (tangent 1 i) (tangent (-1) j)
    tangent step i
      | isCorner = towards step i
      | otherwise = unit (fromIntegral step *. (at (i + run) .-. at (i - run)))

-- | Curves through the ends of a run of points, leaving and arriving along the given directions.
fitCubics :: Double -> [Point] -> Point -> Point -> [Segment]
fitCubics tolerance ps from to = go (IM.fromDistinctAscList (zip [0 ..] ps)) 0 (length ps - 1) from to
  where
    go points i j leave arrive
      | j - i < 2 = [Line q]
      | worst <= tolerance = [Curve b c q]
      | otherwise =
          let turn = unit (points IM.! max i (split - 2) .-. points IM.! min j (split + 2))
           in go points i split leave turn ++ go points split j ((-1) *. turn) arrive
      where
        q = points IM.! j
        run = [points IM.! k | k <- [i .. j]]
        ((_, b, c, _), worst, at) = refine (4 :: Int) (chordLengths run)
        split = i + max 1 (min (j - i - 1) at)
        refine left ts
          | e <= tolerance || left == 0 = (curve, e, k)
          | otherwise = refine (left - 1) (zipWith (closer curve) run ts)
          where
            curve = leastSquares run ts leave arrive
            (e, k) = maximum (zip (zipWith (\p t -> norm (cubicAt curve t .-. p)) run ts) [0 ..])

-- | Each point's share of the way along the points.
chordLengths :: [Point] -> [Double]
chordLengths ps = map (/ max 1e-12 (last lengths)) lengths
  where
    lengths = scanl (+) 0 (zipWith (\p q -> norm (q .-. p)) ps (drop 1 ps))

-- | The cubic with the given end directions that lies closest to the points at their parameters.
leastSquares :: [Point] -> [Double] -> Point -> Point -> Cubic
leastSquares ps ts leave arrive = (p, p .+. alpha *. leave, q .+. beta *. arrive, q)
  where
    (p, q) = (head' ps, last ps)
    head' xs = case xs of
      x : _ -> x
      [] -> (0, 0)
    rows =
      [ (a1, a2, rest)
      | (d, t) <- zip ps ts
      , let s = 1 - t
            (b0, b1, b2, b3) = (s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t)
            a1 = b1 *. leave
            a2 = b2 *. arrive
            rest = d .-. ((b0 + b1) *. p .+. (b2 + b3) *. q)
      ]
    total f = foldl' (\acc r -> acc + f r) 0 rows
    c00 = total (\(a, _, _) -> dot a a)
    c01 = total (\(a, b, _) -> dot a b)
    c11 = total (\(_, b, _) -> dot b b)
    x0 = total (\(a, _, r) -> dot a r)
    x1 = total (\(_, b, r) -> dot b r)
    det = c00 * c11 - c01 * c01
    third = norm (q .-. p) / 3
    (alpha, beta)
      | abs det < 1e-12 || a < 1e-3 * third || b < 1e-3 * third = (third, third)
      | otherwise = (a, b)
      where
        a = (x0 * c11 - x1 * c01) / det
        b = (c00 * x1 - c01 * x0) / det

-- | One step of Newton's method towards the parameter of the curve's nearest point.
closer :: Cubic -> Point -> Double -> Double
closer curve@(a, b, c, d) p t
  | abs below < 1e-12 = t
  | otherwise = max 0 (min 1 (t - dot off d1 / below))
  where
    off = cubicAt curve t .-. p
    s = 1 - t
    d1 = 3 *. ((s * s) *. (b .-. a) .+. (2 * s * t) *. (c .-. b) .+. (t * t) *. (d .-. c))
    d2 = 6 *. (s *. (c .-. 2 *. b .+. a) .+. t *. (d .-. 2 *. c .+. b))
    below = dot d1 d1 + dot off d2
