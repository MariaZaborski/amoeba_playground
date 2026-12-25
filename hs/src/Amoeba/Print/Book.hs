{-# LANGUAGE OverloadedStrings #-}

-- | Prints of more than one page ("Print kits" in contract/README.md): which pages lie on which side of which sheet.
module Amoeba.Print.Book
  ( Book (..)
  , bookParser
  , checkBook
  , bookSides
  , sideNames
  , sheetsOf
  ) where

import Amoeba.Contract (ContractError)
import Amoeba.Contract.Validate (badValue, safeInt)
import Control.Monad (unless)
import Data.Aeson (Value, withObject, (.:))
import Data.Aeson.Types (Parser, explicitParseField)
import Data.Maybe (isJust)
import Data.Text (Text)
import qualified Data.Text as T

data Book = Book
  { bookFolded :: Bool -- ^ two pages side by side on each side of a sheet, folded and stapled; otherwise one
  , bookPages :: Int
  , bookRightToLeft :: Bool
  , bookSide :: Int -- ^ the side a job is about, from 0
  }
  deriving (Eq, Show)

bookParser :: Value -> Parser Book
bookParser = withObject "Book" $ \o -> do
  kind <- o .: "kind"
  folded <- case kind :: Text of
    "booklet" -> pure True
    "sides" -> pure False
    _ -> fail "kind must be \"sides\" or \"booklet\""
  Book folded <$> (fromIntegral <$> explicitParseField safeInt o "pages") <*> o .: "rightToLeft" <*> (fromIntegral <$> explicitParseField safeInt o "side")

checkBook :: Book -> Either ContractError ()
checkBook b = do
  unless (bookPages b >= 2 && bookPages b <= 64) $ badValue "book.pages" "pages must be from 2 to 64"
  unless (bookSide b >= 0 && bookSide b < length (bookSides b)) $ badValue "book.side" "side must be one of the book's sides"

-- | Every side that has something on it, with its name and its pages from left to right; Nothing is a blank page.
bookSides :: Book -> [(Text, [Maybe Int])]
bookSides b = filter (any isJust . snd) (concat (zipWith sheet [0 ..] [1 .. sheetsOf b]))
  where
    n = 4 * sheetsOf b
    sheet s number =
      [ (T.pack (show (number :: Int)) <> "front", map there (front s))
      , (T.pack (show number) <> "back", map there (back s))
      ]
    -- Folded sheets lie in each other: the outer one has the cover, the last page beside it, and so on inwards.
    front s
      | bookFolded b = ordered [n - 1 - 2 * s, 2 * s]
      | otherwise = [2 * s]
    back s
      | bookFolded b = ordered [2 * s + 1, n - 2 - 2 * s]
      | otherwise = [2 * s + 1]
    ordered = if bookRightToLeft b then reverse else id
    there p = if p < bookPages b then Just p else Nothing

sideNames :: Book -> [Text]
sideNames = map fst . bookSides

sheetsOf :: Book -> Int
sheetsOf b = (bookPages b + each - 1) `div` each
  where
    each = if bookFolded b then 4 else 2
