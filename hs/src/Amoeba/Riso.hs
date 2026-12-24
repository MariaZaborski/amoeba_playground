{-# LANGUAGE OverloadedStrings #-}

-- | The Manga / Riso tool's random and geometric values ("Riso frames" in
-- contract/README.md): each ink's drift per frame of the boil, the grain
-- seeds, the fold lines and the torn corner. The page's shaders only draw
-- what this gives them.
module Amoeba.Riso
  ( RisoRequest (..)
  , RisoResult (..)
  , Plate (..)
  , Crease (..)
  , TornCorner (..)
  , parseRisoRequest
  , risoFrames
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, inUnit, maxSeed, safeInt)
import Amoeba.Hash (hash32, signed, unit)
import Control.Monad (unless, when)
import Data.Aeson (ToJSON (..), object, withObject, (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString.Lazy as BL
import Data.Word (Word32)

data RisoRequest = RisoRequest
  { reqSeed :: Word32
  , reqWearSeed :: Word32
  , reqFrames :: Int
  , reqMisregistration :: Double -- ^ reference pixels
  , reqFolds :: Double
  , reqTears :: Double
  , reqInks :: Int
  , reqLinePlate :: Int -- ^ -1 for none
  }
  deriving (Eq, Show)

data Plate = Plate
  { plateOffset :: (Double, Double) -- ^ reference pixels, y-down
  , plateRotation :: Double -- ^ radians
  , plateStretch :: Double
  , plateGrainSeed :: Word32
  }
  deriving (Eq, Show)

data Crease = Crease
  { creasePoint :: (Double, Double) -- ^ fractions of the page, y-down
  , creaseNormal :: (Double, Double)
  , creaseWeight :: Double
  }
  deriving (Eq, Show)

data TornCorner = TornCorner
  { cornerIndex :: Int -- ^ 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left
  , cornerSize :: Double -- ^ fraction of the page's short side
  }
  deriving (Eq, Show)

data RisoResult = RisoResult
  { resultFrames :: [[Plate]] -- ^ per frame, one plate per ink in ink order
  , resultCreases :: [Crease]
  , resultTornCorner :: Maybe TornCorner
  }
  deriving (Eq, Show)

-- Limits from the validation table.
maxFrames, maxInks :: Int
maxFrames = 8
maxInks = 4

maxMisregistration :: Double
maxMisregistration = 16

-- | Reads a request, checking the validation table in its order.
parseRisoRequest :: BL.ByteString -> Either ContractError RisoRequest
parseRisoRequest bytes = do
  (version, seed, wearSeed, frames, m, folds, tears, inks, linePlate) <- decodeWith requestParser bytes
  when (version /= 1) $
    Left (ContractError BadVersion "version" "expected version 1")
  let inSeedRange s = s >= 0 && s <= maxSeed
  unless (inSeedRange seed) $ badValue "seed" "seed must be an integer from 0 to 4294967295"
  unless (inSeedRange wearSeed) $ badValue "wearSeed" "wearSeed must be an integer from 0 to 4294967295"
  unless (frames >= 1 && frames <= fromIntegral maxFrames) $ badValue "frames" "frames must be from 1 to 8"
  unless (m >= 0 && m <= maxMisregistration) $ badValue "misregistration" "misregistration must be from 0 to 16"
  unless (inUnit folds) $ badValue "folds" "folds must be from 0 to 1"
  unless (inUnit tears) $ badValue "tears" "tears must be from 0 to 1"
  unless (inks >= 1 && inks <= fromIntegral maxInks) $ badValue "inks" "inks must be from 1 to 4"
  unless (linePlate >= -1 && linePlate < inks) $ badValue "linePlate" "linePlate must be -1 or one of the inks in use"
  pure
    RisoRequest
      { reqSeed = fromIntegral seed
      , reqWearSeed = fromIntegral wearSeed
      , reqFrames = fromIntegral frames
      , reqMisregistration = m
      , reqFolds = folds
      , reqTears = tears
      , reqInks = fromIntegral inks
      , reqLinePlate = fromIntegral linePlate
      }
  where
    requestParser = withObject "RisoRequest" $ \o ->
      (,,,,,,,,)
        <$> explicitParseField safeInt o "version"
        <*> explicitParseField safeInt o "seed"
        <*> explicitParseField safeInt o "wearSeed"
        <*> explicitParseField safeInt o "frames"
        <*> explicitParseField finiteNumber o "misregistration"
        <*> explicitParseField finiteNumber o "folds"
        <*> explicitParseField finiteNumber o "tears"
        <*> explicitParseField safeInt o "inks"
        <*> explicitParseField safeInt o "linePlate"

-- | The values for every frame, following the algorithm of the README.
risoFrames :: RisoRequest -> RisoResult
risoFrames r =
  RisoResult
    { resultFrames = [[plate i f | i <- [0 .. reqInks r - 1]] | f <- [0 .. reqFrames r - 1]]
    , resultCreases = [crease k th | (k, th) <- zip [0 ..] foldThresholds, reqFolds r > th]
    , resultTornCorner = tornCorner
    }
  where
    h s a b c = hash32 s a (fromIntegral b) (fromIntegral c)
    seed = reqSeed r
    wear = reqWearSeed r
    m = reqMisregistration r
    folds = reqFolds r
    anchor = max 0 (reqLinePlate r)
    drift = 2 * pi * unit (h seed 1 (0 :: Int) (0 :: Int))

    plate :: Int -> Int -> Plate
    plate i f
      | i == anchor = Plate (0, 0) 0 1 grainSeed
      | otherwise =
          Plate
            { plateOffset = (cos a * mag + jx, sin a * mag + jy)
            , plateRotation = 0.0004 * m * signed (h seed 4 i (0 :: Int))
            , plateStretch = 1 + 0.00025 * m * signed (h seed 5 i (0 :: Int))
            , plateGrainSeed = grainSeed
            }
      where
        grainSeed = h seed 8 i f
        a = drift + 0.55 * signed (h seed 2 i (0 :: Int))
        mag = m * (0.6 + 0.4 * unit (h seed 3 i (0 :: Int)))
        (jx, jy)
          | reqFrames r == 1 = (0, 0)
          | otherwise = (m * 0.09 * signed (h seed 6 i f), m * 0.09 * signed (h seed 7 i f))

    crease :: Int -> Double -> Crease
    crease k th = Crease point (cos angle, sin angle) weight
      where
        (point, angle) = case k of
          0 -> ((0.5 + 0.03 * signed (h wear 10 k (0 :: Int)), 0.5), 0.015 * signed (h wear 11 k (0 :: Int)))
          1 -> ((0.5, 0.5 + 0.04 * signed (h wear 10 k (0 :: Int))), pi / 2 + 0.02 * signed (h wear 11 k (0 :: Int)))
          _ ->
            ( (0.15 + 0.7 * unit (h wear 10 k (0 :: Int)), 0.15 + 0.7 * unit (h wear 12 k (0 :: Int)))
            , pi * unit (h wear 11 k (0 :: Int))
            )
        weight = min 1 ((folds - th) * 3 + 0.25) * sqrt folds

    tornCorner
      | reqTears r > 0.45 =
          Just (TornCorner (fromIntegral (h wear 13 (0 :: Int) (0 :: Int) `mod` 4)) ((reqTears r - 0.45) * 0.22))
      | otherwise = Nothing

-- | The fold lines' thresholds: a crease appears once folds pass its value.
foldThresholds :: [Double]
foldThresholds = [0, 0.35, 0.6, 0.8]

instance ToJSON RisoResult where
  toJSON res =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "frames" .= [object ["plates" .= map plateJson plates] | plates <- resultFrames res]
      , "creases" .= map creaseJson (resultCreases res)
      , "tornCorner" .= fmap cornerJson (resultTornCorner res)
      ]
    where
      pair (x, y) = [x, y]
      plateJson p =
        object
          [ "offset" .= pair (plateOffset p)
          , "rotation" .= plateRotation p
          , "stretch" .= plateStretch p
          , "grainSeed" .= plateGrainSeed p
          ]
      creaseJson c =
        object ["point" .= pair (creasePoint c), "normal" .= pair (creaseNormal c), "weight" .= creaseWeight c]
      cornerJson t = object ["corner" .= cornerIndex t, "size" .= cornerSize t]
