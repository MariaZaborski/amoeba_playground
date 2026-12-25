{-# LANGUAGE OverloadedStrings #-}

-- | Cut lines on their own: SVG for drawing programs and DXF (R12, which every cutter's software reads).
module Amoeba.Print.Vector
  ( svgFile
  , dxfFile
  ) where

import Amoeba.Print.Path (Path (..), Point, Segment (..), flatten)
import qualified Data.ByteString as B
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Data.Word (Word8)
import Numeric (showFFloat, showHex)

-- | Named layers of closed paths on a page of this size in millimetres, all as lines of one colour and width.
svgFile :: (Double, Double) -> (Word8, Word8, Word8) -> Double -> [(Text, [Path])] -> B.ByteString
svgFile (w, h) (r, g, b) width layers = TE.encodeUtf8 (T.concat (open ++ concatMap layer (zip [1 :: Int ..] layers) ++ ["</svg>\n"]))
  where
    open =
      [ "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:inkscape=\"http://www.inkscape.org/namespaces/inkscape\" width=\""
      , num w, "mm\" height=\"", num h, "mm\" viewBox=\"0 0 ", num w, " ", num h, "\">\n"
      ]
    layer (i, (name, paths)) =
      ["  <g id=\"layer", T.pack (show i), "\" inkscape:groupmode=\"layer\" inkscape:label=\"", escaped name, "\" fill=\"none\" stroke=\"#", T.concat (map hex [r, g, b]), "\" stroke-width=\"", num width, "\">\n"]
        ++ concat [["    <path d=\"", T.concat (path p), "\"/>\n"] | p <- paths]
        ++ ["  </g>\n"]
    path (Path from segments) = ["M", point from] ++ concatMap segment segments ++ ["Z"]
    segment (Line p) = ["L", point p]
    segment (Curve a c p) = ["C", point a, " ", point c, " ", point p]
    point (x, y) = num x <> " " <> num (h - y)
    hex v = T.pack (if v < 16 then '0' : showHex v "" else showHex v "")
    escaped = T.replace "\"" "&quot;" . T.replace "<" "&lt;" . T.replace "&" "&amp;"

-- | Named layers of closed paths in millimetres, y up, as polylines within 0.01 mm of the curves.
dxfFile :: [(Text, [Path])] -> B.ByteString
dxfFile layers = TE.encodeUtf8 (T.concat (concatMap pair (header ++ tables ++ entities ++ [(0, "EOF")])))
  where
    pair (code, value) = [T.pack (show (code :: Int)), "\r\n", value, "\r\n"]
    header = [(0, "SECTION"), (2, "HEADER"), (9, "$ACADVER"), (1, "AC1009"), (9, "$INSUNITS"), (70, "4"), (9, "$MEASUREMENT"), (70, "1"), (0, "ENDSEC")]
    tables =
      [(0, "SECTION"), (2, "TABLES"), (0, "TABLE"), (2, "LAYER"), (70, T.pack (show (length layers)))]
        ++ concat [[(0, "LAYER"), (2, name), (70, "0"), (62, "1"), (6, "CONTINUOUS")] | (name, _) <- layers]
        ++ [(0, "ENDTAB"), (0, "ENDSEC")]
    entities = [(0, "SECTION"), (2, "ENTITIES")] ++ concat [polyline name p | (name, paths) <- layers, p <- paths] ++ [(0, "ENDSEC")]
    polyline name p =
      [(0, "POLYLINE"), (8, name), (66, "1"), (10, "0"), (20, "0"), (30, "0"), (70, "1")]
        ++ concat [vertex name q | q <- flatten 0.01 p]
        ++ [(0, "SEQEND"), (8, name)]
    vertex :: Text -> Point -> [(Int, Text)]
    vertex name (x, y) = [(0, "VERTEX"), (8, name), (10, num x), (20, num y), (30, "0")]

num :: Double -> Text
num v
  | abs v < 0.00005 = "0"
  | otherwise = T.dropWhileEnd (== '.') (T.dropWhileEnd (== '0') (T.pack (showFFloat (Just 4) v "")))
