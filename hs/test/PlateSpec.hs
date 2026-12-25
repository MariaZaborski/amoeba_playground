{-# LANGUAGE OverloadedStrings #-}

module PlateSpec (spec, Drawing (..), genDrawing) where

import Amoeba.Api (cutPlateJson)
import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Plate
import Amoeba.Plate.Distance (nearest, nearestCell, squaredDistance)
import Amoeba.Plate.Grid (Mask, fieldAt, fieldHeight, fieldWidth, inMask, maskFromBytes)
import Data.Aeson (Value, decode)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.Map.Strict as M
import Data.Maybe (isJust)
import Test.Hspec
import Test.QuickCheck

type Point = (Double, Double)

-- | A request with the drawing's alpha.
data Drawing = Drawing PlateRequest B.ByteString

instance Show Drawing where
  show (Drawing r alpha) = unlines (show r : [concatMap ink (B.unpack row) | row <- rowsOf (reqWidth r) alpha])
    where
      ink a = if a >= 26 then "#" else "."
      rowsOf w bytes
        | B.null bytes = []
        | otherwise = let (a, b) = B.splitAt w bytes in a : rowsOf w b

data Blot = Disc Double Double Double | Block Int Int Int Int

genDrawing :: Gen Drawing
genDrawing = do
  w <- chooseInt (1, 48)
  h <- chooseInt (1, 48)
  blots <- chooseInt (1, 6) >>= \n -> vectorOf n (genBlot w h)
  x <- chooseInt (0, w - 1)
  y <- chooseInt (0, h - 1)
  cell <- choose (0.2, 0.35)
  margin <- choose (1, 6)
  hole <- oneof [pure Nothing, Just <$> (Hole <$> choose (0, 1) <*> choose (2, 6))]
  let inked i j = (i, j) == (x, y) || any (covers i j) blots
      alpha = B.pack [if inked i j then 255 else 0 | j <- [0 .. h - 1], i <- [0 .. w - 1]]
  pure (Drawing (PlateRequest w h cell margin (maybe Standee Keychain hole) Nothing Nothing) alpha)
  where
    genBlot w h =
      oneof
        [ Disc <$> choose (0, fromIntegral w) <*> choose (0, fromIntegral h) <*> choose (0.5, 12)
        , Block <$> chooseInt (0, w) <*> chooseInt (0, h) <*> chooseInt (1, 20) <*> chooseInt (1, 20)
        ]
    covers i j (Disc x y r) = sq (fromIntegral i + 0.5 - x) + sq (fromIntegral j + 0.5 - y) <= r * r
    covers i j (Block x y w h) = i >= x && i < x + w && j >= y && j < y + h

sq :: Double -> Double
sq a = a * a

forPlates :: Testable p => (Drawing -> Plate -> p) -> Property
forPlates check = forAll genDrawing $ \d@(Drawing r alpha) -> either (\e -> counterexample (show e) False) (property . check d) (cutPlate r alpha)

-- | Centres of the inked cells, in the plate's millimetres.
inkCentres :: Drawing -> Plate -> [Point]
inkCentres (Drawing r alpha) p =
  [ (x0 + (fromIntegral i + 0.5) * cell, y0 + height - (fromIntegral j + 0.5) * cell)
  | (k, a) <- zip [0 ..] (B.unpack alpha)
  , a >= 26
  , let (j, i) = k `divMod` reqWidth r
  ]
  where
    (x0, y0, _, height) = plateDrawing p
    cell = reqMmPerCell r

distance :: Point -> Point -> Double
distance (ax, ay) (bx, by) = sqrt (sq (ax - bx) + sq (ay - by))

-- | The field's value in the cell that holds a point.
fieldNear :: PlateRequest -> Plate -> Point -> Double
fieldNear r p (x, y) = fieldAt (plateDistance p) (cellOf (x - x0)) (cellOf (y - y0))
  where
    (x0, y0, _, _) = plateBox p
    cellOf d = floor (d / reqMmPerCell r) :: Int

signedArea :: [Point] -> Double
signedArea ps = sum (zipWith (\(ax, ay) (bx, by) -> ax * by - bx * ay) ps (drop 1 ps ++ take 1 ps)) / 2

-- | Pairs of edges that touch without being neighbours. Every edge is shorter than two cells, so only edges
-- whose middles are close are compared.
crossings :: Double -> [Point] -> [((Point, Point), (Point, Point))]
crossings cell ps =
  [ (e, f)
  | (k, e) <- indexed
  , let (bx, by) = bucket e
  , (l, f) <- concat [M.findWithDefault [] (bx + dx, by + dy) buckets | dx <- [-1 .. 1], dy <- [-1 .. 1]]
  , l > k + 1
  , not (k == 0 && l == n - 1)
  , meet e f
  ]
  where
    n = length ps
    indexed = zip [0 :: Int ..] (zip ps (drop 1 ps ++ take 1 ps))
    bucket ((ax, ay), (bx, by)) = (floor ((ax + bx) / (4 * cell)), floor ((ay + by) / (4 * cell))) :: (Int, Int)
    buckets = M.fromListWith (++) [(bucket e, [(k, e)]) | (k, e) <- indexed]
    meet (a, b) (c, d) = overlap fst && overlap snd && side a b c * side a b d <= 0 && side c d a * side c d b <= 0
      where
        overlap axis = max (min (axis a) (axis b)) (min (axis c) (axis d)) <= min (max (axis a) (axis b)) (max (axis c) (axis d))
    side (ax, ay) (bx, by) (cx, cy) = signum ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))

genMask :: Gen (Int, Int, Mask)
genMask = do
  w <- chooseInt (1, 20)
  h <- chooseInt (1, 20)
  density <- elements [2, 10, 60 :: Int]
  bytes <- vectorOf (w * h) (frequency [(1, pure 1), (density, pure 0)])
  pure (w, h, maskFromBytes w h (B.pack bytes))

-- | A drawing from rows of text; every character but a dot is inked.
drawn :: PlatePiece -> [String] -> Drawing
drawn piece rows =
  Drawing
    (PlateRequest (maximum (map length rows)) (length rows) 0.5 2.8 piece Nothing Nothing)
    (B.pack [case c of '#' -> 255; '+' -> 60; _ -> 0 | row <- rows, c <- row])

cut :: Drawing -> Plate
cut (Drawing r alpha) = either (error . show) id (cutPlate r alpha)

spec :: Spec
spec = describe "cutPlate" $ do
  it "the distance transform equals brute force" $ forAllShow genMask (\(w, h, _) -> show (w, h)) $ \(w, h, mask) ->
    let near = nearest mask
        cells = [(i, j) | j <- [0 .. h - 1], i <- [0 .. w - 1]]
        set = [c | c@(i, j) <- cells, inMask mask i j]
        d2 (i, j) (k, l) = (i - k) * (i - k) + (j - l) * (j - l)
        closest i j = nearestCell near (j * w + i)
        cellAt k = (k `rem` w, k `quot` w)
     in conjoin
          [ if null set
              then closest i j === -1
              else
                (squaredDistance near i j === minimum (map (d2 (i, j)) set))
                  .&&. (d2 (i, j) (cellAt (closest i j)) === squaredDistance near i j)
                  .&&. (uncurry (inMask mask) (cellAt (closest i j)) === True)
          | (i, j) <- cells
          ]
  it "the outline is one simple loop" $ forPlates $ \(Drawing r _) p ->
    let ps = plateOutline p
     in (crossings (reqMmPerCell r) ps === []) .&&. (take 1 ps =/= take 1 (reverse ps)) .&&. (signedArea ps > 0)
  it "the clear margin holds" $ forPlates $ \d@(Drawing r _) p ->
    let inks = inkCentres d p
        least = minimum [distance a b | a <- plateOutline p, b <- inks]
     in all ((< 0) . fieldNear r p) inks .&&. counterexample (show (least, reqMargin r)) (least >= reqMargin r - 1.5 * reqMmPerCell r)
  it "the hole keeps its rim and stays off the drawing" $ forPlates $ \d@(Drawing r _) p -> case plateHole p of
    Nothing -> reqPiece r === Standee
    Just (centre, diameter) ->
      let rim = minimum (map (distance centre) (plateOutline p))
          ink = minimum (map (distance centre) (inkCentres d p))
          slack = 1.5 * reqMmPerCell r
       in counterexample (show (rim, ink)) (rim >= diameter / 2 + 2.5 - slack && ink >= diameter / 2 + reqMargin r - slack)
            .&&. (fieldNear r p centre > 0)
  it "the standee stands on its foot" $ forPlates $ \(Drawing r _) p -> case plateFootWidth p of
    Nothing -> reqPiece r =/= Standee
    Just foot ->
      let lowest = minimum (map snd (plateOutline p))
       in counterexample (show (lowest, foot)) (abs lowest <= reqMmPerCell r && foot >= 25)
  it "the same request gives the same bytes" $ forPlates $ \(Drawing r alpha) p ->
    (plateField <$> cutPlate r alpha) === Right (plateField p)
  it "the field has one value per cell" $ forPlates $ \_ p ->
    B.length (plateField p) === 4 * fieldWidth (plateDistance p) * fieldHeight (plateDistance p)

  it "joins 60 scattered dots with 59 bridges" $ do
    let p = cut (drawn Standee [[if x `mod` 40 == 20 && y `mod` 40 == 20 then '#' else '.' | x <- [0 .. 399 :: Int]] | y <- [0 .. 239 :: Int]])
    plateBridges p `shouldBe` 59
  it "stands on both of two legs" $ do
    let p = cut (drawn Standee ([replicate 60 '#' | _ <- [1 .. 22 :: Int]] ++ [[if (x >= 4 && x < 10) || (x >= 50 && x < 56) then '#' else '.' | x <- [0 .. 59 :: Int]] | _ <- [1 .. 28 :: Int]]))
    plateBridges p `shouldBe` 0
    plateFootWidth p `shouldSatisfy` maybe False (>= 25.5)
  it "keeps soft shadows on the plate" $ do
    let p@Plate {plateDrawing = (x0, y0, _, _)} = cut (drawn Standee [replicate 20 '#' ++ replicate 20 '+' | _ <- [1 .. 20 :: Int]])
    map (\x -> fieldNear (PlateRequest 40 20 0.5 2.8 Standee Nothing Nothing) p (x0 + x, y0 + 5)) [0.25, 19.75] `shouldSatisfy` all (< 0)
  it "fills the middle of a ring" $ do
    let away x y = sqrt (sq (fromIntegral x - 29.5) + sq (fromIntegral y - 29.5))
        p = cut (drawn (Keychain (Hole 0 3)) [[if away x y <= 30 && away x y >= 24 then '#' else '.' | x <- [0 .. 59 :: Int]] | y <- [0 .. 59 :: Int]])
    fieldNear (PlateRequest 60 60 0.5 2.8 Standee Nothing Nothing) p (0, 0) `shouldSatisfy` (< 0)
  it "puts the first hole at the middle of a flat top" $ do
    let p = cut (drawn (Keychain (Hole 0 3)) (replicate 20 (replicate 40 '#')))
    fmap (abs . fst . fst) (plateHole p) `shouldSatisfy` maybe False (< 0.5)
  it "refuses a drawing with nothing visible" $
    either errCode (const BadJson) (cutPlate (PlateRequest 2 1 0.5 2.8 Standee Nothing Nothing) (B.pack [0, 25])) `shouldBe` EmptyDrawing
  it "refuses alpha of the wrong size" $
    either (\e -> (errCode e, errPath e)) (const (BadJson, "")) (cutPlate (PlateRequest 2 1 0.5 2.8 Standee Nothing Nothing) (B.pack [255])) `shouldBe` (BadValue, "alpha")
  it "answers any bytes with JSON" $ property $ \request alpha ->
    let (result, field) = cutPlateJson (BL.pack request) (B.pack alpha)
     in isJust (decode result :: Maybe Value) .&&. B.null field
