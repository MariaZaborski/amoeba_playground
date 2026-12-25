{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Living Tachie: where a variant (差分) differs from the base portrait ("Tachie" in contract/README.md). The page
-- lays the variant over the base through the mask this gives, so the two drawings meet without a seam, and closes
-- an eye part-way within the parts this finds. Pictures are straight RGBA, top row first; so is the mask.
module Amoeba.Tachie.Diff
  ( DiffRequest (..)
  , Diff (..)
  , Part (..)
  , parseDiffRequest
  , diffMask
  , threshold
  , reach
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, safeInt)
import Amoeba.Plate.Distance (grow, nearest, squaredDistance)
import Amoeba.Plate.Grid (Mask (..), partAt, partCount, parts)
import Control.Monad (forM_, unless, when)
import Data.Aeson (ToJSON (..), object, withObject, (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import qualified Data.IntMap.Strict as IM
import Data.List (sortOn)
import Foreign.Storable (pokeByteOff)
import Data.Word (Word8)

data DiffRequest = DiffRequest
  { reqWidth :: Int
  , reqHeight :: Int
  }
  deriving (Eq, Show)

-- | A connected piece of the change, such as one eye: its box in pixels (first column, first row, width, height)
-- and the row its lids or lips close on.
data Part = Part
  { partBox :: (Int, Int, Int, Int)
  , partLine :: Double
  }
  deriving (Eq, Show)

data Diff = Diff
  { diffParts :: [Part] -- ^ from left to right
  , diffChanged :: Double -- ^ the share of the picture's visible pixels that changed
  , diffMaskBytes :: B.ByteString -- ^ one byte per pixel: how much of the variant shows
  }
  deriving (Eq, Show)

maxSide :: Int
maxSide = 1920

-- | Two pixels are the same when no channel, with color multiplied by alpha, differs by more than this.
threshold :: Int
threshold = 10

-- | How far apart, in pixels, changes may be and still belong to one part.
reach :: DiffRequest -> Int
reach (DiffRequest w h) = max 1 (max w h `div` 150)

-- | How many changed pixels a part needs. Fewer are specks: compression noise, or a stray dot.
speck :: DiffRequest -> Int
speck (DiffRequest w h) = max 1 ((max w h * max w h) `div` 90000)

parseDiffRequest :: BL.ByteString -> Either ContractError DiffRequest
parseDiffRequest bytes = do
  (version, width, height) <- decodeWith parser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  let side n = n >= 1 && n <= fromIntegral maxSide
  unless (side width) $ badValue "width" "width must be from 1 to 1920"
  unless (side height) $ badValue "height" "height must be from 1 to 1920"
  pure (DiffRequest (fromIntegral width) (fromIntegral height))
  where
    parser = withObject "DiffRequest" $ \o ->
      (,,) <$> explicitParseField safeInt o "version" <*> explicitParseField safeInt o "width" <*> explicitParseField safeInt o "height"

-- | Compares the base with one variant.
diffMask :: DiffRequest -> B.ByteString -> B.ByteString -> Either ContractError Diff
diffMask r@(DiffRequest w h) base variant
  | B.length base /= 4 * w * h = badValue "base" "base must have width × height RGBA pixels"
  | B.length variant /= 4 * w * h = badValue "variant" "variant must have width × height RGBA pixels"
  | otherwise =
      Right
        Diff
          { diffParts = sortOn partBox [toPart p | p <- IM.elems kept]
          , diffChanged = fromIntegral (sum (map tCount (IM.elems kept))) / fromIntegral (max 1 visible)
          , diffMaskBytes = if IM.null kept then B.replicate (w * h) 0 else soft
          }
  where
    channel :: B.ByteString -> Int -> Int -> Int
    channel picture k c =
      let a = fromIntegral (BU.unsafeIndex picture (4 * k + 3)) :: Int
       in if c == 3 then a else (fromIntegral (BU.unsafeIndex picture (4 * k + c)) * a + 127) `div` 255
    differs k = any (\c -> abs (channel base k c - channel variant k c) > threshold) [0 .. 3]
    changed = Mask w h (fromTest differs)
    visible = B.foldl' (\n b -> if b /= 0 then n + 1 else n) (0 :: Int) (fromTest (\k -> channel base k 3 > 0 || channel variant k 3 > 0))
    -- Changes within reach of each other hang together, then each piece is weighed by its own changed pixels.
    pieces = parts (grow (fromIntegral (reach r) / 2) changed)
    label k = partAt pieces k
    tallies = foldl' weigh IM.empty (filter isChanged [0 .. w * h - 1])
    isChanged k = BU.unsafeIndex (maskCells changed) k /= 0
    weigh !m k = IM.insertWith merge (label k) (tally variant k) m
    tally picture k = let (y, x) = k `quotRem` w in Tally 1 x x y y (dark picture k) (dark picture k * fromIntegral y)
    merge a b =
      Tally (tCount a + tCount b) (min (tX0 a) (tX0 b)) (max (tX1 a) (tX1 b)) (min (tY0 a) (tY0 b)) (max (tY1 a) (tY1 b))
        (tDark a + tDark b) (tDarkY a + tDarkY b)
    kept
      | partCount pieces == 0 = IM.empty
      | otherwise = IM.filter ((>= speck r) . tCount) tallies
    -- How much darker than mid grey a pixel is, squared: a closed lid or closed lips are the darkest line of their
    -- part, and lighter skin around them hardly counts.
    dark picture k =
      let light = sum (map (channel picture k) [0 .. 2]) `div` 3
          d = fromIntegral (max 0 (140 - light)) :: Double
       in if channel picture k 3 < 128 then 0 else d * d
    toPart t =
      Part
        { partBox = (tX0 t, tY0 t, tX1 t - tX0 t + 1, tY1 t - tY0 t + 1)
        , partLine =
            if tDark t > 0
              then tDarkY t / tDark t + 0.5
              else fromIntegral (tY0 t) + 0.65 * fromIntegral (tY1 t - tY0 t + 1)
        }
    keptMask = Mask w h (fromTest (\k -> isChanged k && IM.member (label k) kept))
    distances = nearest keptMask
    -- Whole on every changed pixel and its neighbours, then gone within two more pixels.
    soft = fromBytes $ \k ->
      let (y, x) = k `quotRem` w
          d = sqrt (fromIntegral (squaredDistance distances x y)) :: Double
       in round (255 * max 0 (min 1 ((3.5 - d) / 2)))
    fromTest test = fromBytes (\k -> if test k then 1 else 0)
    fromBytes :: (Int -> Word8) -> B.ByteString
    fromBytes f = BI.unsafeCreate (w * h) $ \p -> forM_ [0 .. w * h - 1] $ \k -> pokeByteOff p k (f k)
    {-# INLINE fromBytes #-}

data Tally = Tally
  { tCount :: !Int
  , tX0 :: !Int
  , tX1 :: !Int
  , tY0 :: !Int
  , tY1 :: !Int
  , tDark :: !Double
  , tDarkY :: !Double
  }

instance ToJSON Diff where
  toJSON d =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "changed" .= diffChanged d
      , "parts" .= [object ["box" .= [x, y, w, h], "line" .= partLine p] | p <- diffParts d, let (x, y, w, h) = partBox p]
      ]
