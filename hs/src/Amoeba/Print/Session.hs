{-# LANGUAGE OverloadedStrings #-}

-- | Making a kit ("Print kits" in contract/README.md): the job and a small copy of the picture (its alpha for
-- acsta, RGBA for riso) give a plan at once, and the picture's own pixels then give the files.
module Amoeba.Print.Session
  ( Plan
  , planJob
  , planAnswer
  , planFiles
  , planError
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..), Result (..))
import Amoeba.Contract.Validate (decodeWith)
import Amoeba.Print.Acsta (acstaKit, jobArt, parseAcstaJob, planAcsta)
import Amoeba.Print.Image (Image, fromBytes)
import Amoeba.Print.Kit
import Amoeba.Print.Riso (parseRisoJob, planRiso, risoArt, risoKit)
import Data.Aeson (encode, object, withObject, (.:), (.=))
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Text (Text)

data Plan = Plan
  { planArt :: (Int, Int)
  , planKit :: Image -> Kit
  }

-- | The plan, from the job's JSON and the small copy.
planJob :: BL.ByteString -> B.ByteString -> Either ContractError Plan
planJob bytes small = do
  tool <- decodeWith (withObject "PrintJob" (.: "tool")) bytes
  case tool :: Text of
    "acsta" -> do
      job <- parseAcstaJob bytes
      Plan (jobArt job) . acstaKit job <$> planAcsta job small
    "riso" -> do
      job <- parseRisoJob bytes
      Plan (risoArt job) . risoKit job <$> planRiso job small
    _ -> Left (ContractError BadValue "tool" "tool must be \"acsta\" or \"riso\"")

-- | What the page shows before the files are made: their names, and what to look at first.
planAnswer :: Plan -> BL.ByteString
planAnswer plan = encode (object ["ok" .= True, "version" .= (1 :: Int), "files" .= map fst (kitFiles kit), "checks" .= kitChecks kit])
  where
    kit = planKit plan (fromBytes (fst (planArt plan)) (snd (planArt plan)) 4 B.empty) -- names and checks need no pixels

planError :: ContractError -> BL.ByteString
planError = encode . ResultError

-- | The files, from the drawing's RGBA, top row first. Nothing when there are not as many bytes as the job says.
planFiles :: Plan -> B.ByteString -> Maybe [KitFile]
planFiles plan rgba
  | B.length rgba /= 4 * w * h = Nothing
  | otherwise = Just (kitFiles (planKit plan (fromBytes w h 4 rgba)))
  where
    (w, h) = planArt plan
