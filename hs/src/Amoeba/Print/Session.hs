{-# LANGUAGE OverloadedStrings #-}

-- | Making a kit ("Print kits" in contract/README.md): the job and a small copy of the picture (its alpha for
-- acsta, RGBA for riso) give a plan at once, and the pictures' own pixels then give the files.
module Amoeba.Print.Session
  ( Plan
  , bookAnswer
  , planJob
  , planAnswer
  , planFiles
  , planError
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..), Result (..))
import Amoeba.Contract.Validate (decodeWith)
import Amoeba.Print.Acsta (AcstaJob (..), acstaKit, parseAcstaJob, planAcsta)
import Amoeba.Print.Book (Book (..), bookParser, bookSides, checkBook)
import Amoeba.Print.Image (Image, fromBytes)
import Amoeba.Print.Kit
import Amoeba.Print.Riso (RisoJob (..), RisoPage (..), parseRisoJob, planRiso, risoKit)
import Data.Aeson (encode, object, withObject, (.:), (.=))
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Text (Text)

data Plan = Plan
  { planPictures :: [(Int, Int, Int)] -- ^ the width, height and channels of each, in the order their pixels come
  , planKit :: [Image] -> Kit
  }

-- | The plan, from the job's JSON and the small copy.
planJob :: BL.ByteString -> B.ByteString -> Either ContractError Plan
planJob bytes small = do
  tool <- decodeWith (withObject "PrintJob" (.: "tool")) bytes
  case tool :: Text of
    "acsta" -> do
      job <- parseAcstaJob bytes
      Plan ([(w, h, 4) | Just (w, h) <- [Just (jobArt job), jobBack job, jobBaseArt job]] ++ [(w, h, 1) | Just (w, h) <- [jobMask job]]) . acstaKit job <$> planAcsta job small
    "riso" -> do
      job <- parseRisoJob bytes
      Plan [(w, h, 4) | Just RisoPage {pageArt = (w, h)} <- risoPages job] . risoKit job <$> planRiso job small
    _ -> Left (ContractError BadValue "tool" "tool must be \"acsta\" or \"riso\"")

-- | What the page shows before the files are made: their names, and what to look at first.
planAnswer :: Plan -> BL.ByteString
planAnswer plan = encode (object ["ok" .= True, "version" .= (1 :: Int), "files" .= map fst (kitFiles kit), "checks" .= kitChecks kit])
  where
    kit = planKit plan [fromBytes w h n B.empty | (w, h, n) <- planPictures plan] -- names and checks need no pixels

planError :: ContractError -> BL.ByteString
planError = encode . ResultError

-- | Which pages of a book lie on which of its sides, from left to right; null is a blank page. A job with a book is
-- about one of them.
bookAnswer :: BL.ByteString -> BL.ByteString
bookAnswer bytes = case decodeWith bookParser bytes >>= \book -> bookSides book <$ checkBook book {bookSide = 0} of
  Left e -> planError e
  Right sides -> encode (object ["ok" .= True, "sides" .= map snd sides])

-- | The files, from the pictures' pixels one after the other, top row first: RGBA, or one byte each for the picture of
-- where white may go. Nothing when there are not as many bytes as the job says.
planFiles :: Plan -> B.ByteString -> Maybe [KitFile]
planFiles plan bytes
  | B.length bytes /= last starts = Nothing
  | otherwise = Just (kitFiles (planKit plan [fromBytes w h n (B.drop start bytes) | (start, (w, h, n)) <- zip starts (planPictures plan)]))
  where
    starts = scanl (+) 0 [w * h * n | (w, h, n) <- planPictures plan]
