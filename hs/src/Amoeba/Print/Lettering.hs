-- | Letters as single lines, for sizes and marks in print files: no font to embed, and nothing for a shop to be
-- missing. Capitals, digits and a few signs on a grid 4 wide and 6 high.
module Amoeba.Print.Lettering
  ( lettering
  , letteringWidth
  ) where

import Amoeba.Print.Path (Point)
import Data.Char (digitToInt, toUpper)
import qualified Data.Map.Strict as M

-- | A line of text as runs of points: its lower left corner, and the height of a capital.
lettering :: Point -> Double -> String -> [[Point]]
lettering (x, y) size text = concat (zipWith letter [0 :: Int ..] text)
  where
    unit = size / 6
    letter i c = [[(x + (6 * fromIntegral i + a) * unit, y + b * unit) | (a, b) <- run] | run <- M.findWithDefault [] (toUpper c) letters]

letteringWidth :: Double -> String -> Double
letteringWidth size text = max 0 (6 * fromIntegral (length text) - 2) * size / 6

-- Each run is pairs of digits, across and up.
letters :: M.Map Char [[Point]]
letters =
  M.fromList
    [ (c, map points (words runs))
    | (c, runs) <-
        [ ('0', "1001051636454130 10 0145"), ('1', "15262620 1030"), ('2', "05163645430040"), ('3', "05163645443324 334241301001"), ('4', "3630 36024242"), ('5', "460604344341301001")
        , ('6', "3616050110304142331302"), ('7', "06464610"), ('8', "13040516364544331302011030414233"), ('9', "1030414536160504133344"), ('.', "2021"), (',', "2110"), ('-', "0343")
        , ('+', "0343 2125"), ('/', "0046"), (':', "2122 2425"), ('%', "0046 0516 3041"), ('(', "36242230"), (')', "16242210"), ('_', "0040"), ('#', "1016 3036 0242 0444"), ('=', "0242 0444")
        , ('A', "002640 1232"), ('B', "00063645443303 33424130 3000"), ('C', "4536160501103041"), ('D', "00062645412000"), ('E', "46060040 0333"), ('F', "460600 0333"), ('G', "4536160501103041 41432343")
        , ('H', "0006 4046 0343"), ('I', "1030 2026 1636"), ('J', "4641301001"), ('K', "0006 4603 1340"), ('L', "060040"), ('M', "0006234640"), ('N', "00064046"), ('O', "1001051636454130 3010")
        , ('P', "00063645443303"), ('Q', "1001051636454130 3010 2240"), ('R', "00063645443303 2340"), ('S', "45361605041333424130 301001"), ('T', "0646 2620"), ('U', "0601103041 4146"), ('V', "062046")
        , ('W', "0610233046"), ('X', "0046 0640"), ('Y', "062346 2320"), ('Z', "06460040")
        ]
    ]
  where
    points (a : b : rest) = (fromIntegral (digitToInt a), fromIntegral (digitToInt b)) : points rest
    points _ = []
