{-# LANGUAGE OverloadedStrings #-}

-- | Runs one recording through Watercolor's reference model with every combination of some parameters, and writes the
-- paintings side by side.
--
-- > watercolor-ref grid STROKES GRID OUT.png
--
-- STROKES is a file of contract/watercolor/strokes. GRID is a JSON list of parameters and the values to try, named by
-- their path in parameters.json:
--
-- > [{ "path": "flow.level", "values": [0.05, 0.1] }, { "path": "pigment.settle", "values": [0.001, 0.002, 0.004] }]
--
-- The last one runs across the sheet, the others down. Under each painting stand its values, one line each, in the
-- order of the list. An empty list gives the painting with the contract's own numbers. Run it from hs/.
module Main (main) where

import Amoeba.Contract (ContractError)
import Amoeba.Print.Image (Image (..))
import Amoeba.Print.Png (pngFile)
import Amoeba.Watercolor.Model
import Control.Monad (when)
import Data.Aeson (FromJSON (..), Value (..), eitherDecode, encode, withObject, (.:))
import qualified Data.Aeson.Key as K
import qualified Data.Aeson.KeyMap as KM
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.Text as T
import System.Environment (getArgs)
import System.Exit (die)

data Axis = Axis {axPath :: T.Text, axValues :: [Double]}

instance FromJSON Axis where
  parseJSON = withObject "Axis" $ \o -> Axis <$> o .: "path" <*> o .: "values"

main :: IO ()
main = do
  args <- getArgs
  case args of
    ["grid", strokes, grid, out] -> do
      recording <- BL.readFile strokes >>= sound . parseRecording
      pigments <- BL.readFile "../contract/watercolor/pigments.json" >>= sound . parsePigments
      numbers <- BL.readFile "../contract/watercolor/parameters.json" >>= either die pure . eitherDecode
      axes <- BL.readFile grid >>= either die pure . eitherDecode
      when (any (null . axValues) axes) $ die "a parameter has no values"
      tiles <- mapM (tile pigments numbers recording) (mapM (\a -> map ((,) (axPath a)) (axValues a)) axes)
      let across = if null axes then 1 else length (axValues (last axes))
          (width, height, pixels) = sheet across tiles
      B.writeFile out (B.concat (pngFile 144 (Image width height 4 (\y n -> B.take (n * 4 * width) (B.drop (y * 4 * width) pixels)))))
      putStrLn ("wrote " ++ show (length tiles) ++ " paintings; the values under each are " ++ show (map axPath axes))
    _ -> die "usage: watercolor-ref grid STROKES GRID OUT.png"

sound :: Either ContractError a -> IO a
sound = either (die . show) pure

-- | A picture as its width and its rows of RGBA.
type Tile = (Int, [B.ByteString])

tile :: [Pigment] -> Value -> Recording -> [(T.Text, Double)] -> IO Tile
tile pigments numbers recording values = do
  changed <- either die pure (foldl (\v (path, x) -> v >>= put (T.splitOn "." path) x) (Right numbers) values)
  parameters <- sound (parseParameters (encode changed))
  painting <- sound (run parameters pigments recording)
  let pixels = picture pigments recording (sheetOf (scaled (reScale recording) parameters) recording) painting
      width = max (fst (reCells recording)) (maximum (0 : map (B.length . foldr const B.empty) labels) `div` 4)
      labels = map (label . shown . snd) values
  pure (width, map (padded width) (rowsOf (fst (reCells recording)) pixels ++ concat labels ++ replicate 4 B.empty))
  where
    -- Up to six decimals, without the zeros at the end.
    shown x = let (whole, part) = (round (x * 1e6) :: Int) `divMod` 1000000
                  digits = reverse (dropWhile (== '0') (reverse (drop 1 (show (1000000 + part)))))
               in show whole ++ (if null digits then "" else '.' : digits)

-- | Sets the number at a path that already holds one.
put :: [T.Text] -> Double -> Value -> Either String Value
put [] x (Number _) = Right (toNumber x)
  where toNumber v = either (const Null) id (eitherDecode (encode v))
put (key : rest) x (Object o) | Just inner <- KM.lookup (K.fromText key) o = (\v -> Object (KM.insert (K.fromText key) v o)) <$> put rest x inner
put path _ _ = Left ("no such parameter: " ++ T.unpack (T.intercalate "." path))

rowsOf :: Int -> B.ByteString -> [B.ByteString]
rowsOf width pixels
  | B.null pixels = []
  | otherwise = let (row, rest) = B.splitAt (4 * width) pixels in row : rowsOf width rest

padded :: Int -> B.ByteString -> B.ByteString
padded width row = row <> B.replicate (4 * width - B.length row) 255

sheet :: Int -> [Tile] -> (Int, Int, B.ByteString)
sheet across tiles = (width, B.length pixels `div` (4 * width), pixels)
  where
    gap = B.replicate (4 * 6) 255
    lines' = chunksOf across tiles
    joined line = foldr (zipWith (\a b -> a <> gap <> b)) (repeat B.empty) (map snd line)
    width = sum (map ((+ 6) . fst) (foldr const [] lines'))
    pixels = B.concat (concatMap joined lines')
    chunksOf n xs = if null xs then [] else let (a, b) = splitAt n xs in a : chunksOf n b

-- | A number in digits of 3 by 5 squares, two pixels each.
label :: String -> [B.ByteString]
label text = [B.replicate 4 255, B.replicate 4 255, B.replicate 4 255] ++ concat [[row y, row y] | y <- [0 .. 4]]
  where
    row y = B.concat [square (glyph c !! y !! x) | c <- text, x <- [0 .. 3]]
    square on = B.concat (replicate 2 (if on == '#' then B.pack [40, 40, 40, 255] else B.pack [255, 255, 255, 255]))
    glyph c = map (++ ".") $ case c of
      '0' -> ["###", "#.#", "#.#", "#.#", "###"]
      '1' -> [".#.", "##.", ".#.", ".#.", "###"]
      '2' -> ["###", "..#", "###", "#..", "###"]
      '3' -> ["###", "..#", ".##", "..#", "###"]
      '4' -> ["#.#", "#.#", "###", "..#", "..#"]
      '5' -> ["###", "#..", "###", "..#", "###"]
      '6' -> ["###", "#..", "###", "#.#", "###"]
      '7' -> ["###", "..#", ".#.", ".#.", ".#."]
      '8' -> ["###", "#.#", "###", "#.#", "###"]
      '9' -> ["###", "#.#", "###", "..#", "###"]
      '-' -> ["...", "...", "###", "...", "..."]
      _ -> ["...", "...", "...", "...", ".#."]
