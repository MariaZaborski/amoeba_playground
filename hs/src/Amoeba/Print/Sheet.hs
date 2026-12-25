-- | What a print file shows, whatever its format: a sheet with layers, bottom to top. Lengths are millimetres from
-- the sheet's lower left corner; pictures lie on whole pixels of the sheet's own grid.
module Amoeba.Print.Sheet
  ( Sheet (..)
  , Layer (..)
  , Content (..)
  , Ink (..)
  , InkSpace (..)
  , Stroke (..)
  , sheetWidth
  , sheetHeight
  , toPixels
  , strokeRuns
  ) where

import Amoeba.Print.Image (Image)
import Amoeba.Print.Path (Path, Point, flatten)
import Data.Text (Text)
import Data.Word (Word8)

data Sheet = Sheet
  { sheetDpi :: !Int
  , sheetPixels :: !(Int, Int)
  , sheetTrim :: !(Double, Double, Double, Double) -- ^ what is left once cut: left, bottom, right, top
  , sheetLayers :: [Layer]
  }

data Layer = Layer
  { layerName :: !Text
  , layerContent :: Content
  }

data Content
  = -- | A picture with its alpha last, at this column and row (from the top) of the sheet.
    Picture !(Int, Int) Image
  | -- | One ink, as much as each pixel's value says.
    Tint !(Int, Int) !Ink Image
  | -- | Lines in one ink.
    Lines !Stroke [Path]
  | -- | Open runs of points in one ink, such as dimension lines.
    Marks !Stroke [[Point]]

-- | What the pictures of a sheet are in. On a grey sheet every ink counts as black.
data InkSpace = Rgb | Cmyk | Grey
  deriving (Eq, Show)

-- | A process colour, given in CMYK and RGB, or a named spot ink that those two stand in for on a screen.
data Ink = Ink
  { inkSpot :: !(Maybe Text)
  , inkCmyk :: !(Word8, Word8, Word8, Word8) -- ^ 0 to 255
  , inkRgb :: !(Word8, Word8, Word8)
  }
  deriving (Eq, Show)

data Stroke = Stroke
  { strokeInk :: !Ink
  , strokeWidth :: !Double -- ^ millimetres
  }

perMm :: Sheet -> Double
perMm sheet = fromIntegral (sheetDpi sheet) / 25.4

sheetWidth, sheetHeight :: Sheet -> Double
sheetWidth sheet = fromIntegral (fst (sheetPixels sheet)) / perMm sheet
sheetHeight sheet = fromIntegral (snd (sheetPixels sheet)) / perMm sheet

-- | A point of the sheet in its pixels, y down.
toPixels :: Sheet -> Point -> Point
toPixels sheet (x, y) = (x * perMm sheet, fromIntegral (snd (sheetPixels sheet)) - y * perMm sheet)

-- | Paths as runs of points in pixels, closed by repeating the first.
strokeRuns :: Sheet -> [Path] -> [[Point]]
strokeRuns sheet = map (closed . map (toPixels sheet) . flatten 0.01)
  where
    closed ps = ps ++ take 1 ps
