{-# LANGUAGE OverloadedStrings #-}

-- | What the kits of all tools share: a plan the page can show before anything is made, files made lazily, and
-- the words and measures written into them.
module Amoeba.Print.Kit
  ( Kit (..)
  , KitFile
  , Check (..)
  , check
  , Tongue (..)
  , fileStem
  , num
  , said
  , sheetText
  , across
  , upward
  ) where

import Amoeba.Print.Lettering (lettering, letteringWidth)
import Amoeba.Print.Path (Point)
import Data.Aeson (ToJSON (..), object, (.=))
import qualified Data.ByteString as B
import Data.Char (isAscii, isAlphaNum)
import Data.List (find)
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Numeric (showFFloat)

-- | A file's name, and its bytes in pieces that are made when they are asked for.
type KitFile = (Text, [B.ByteString])

-- | Something a shop may refuse or the owner may regret, as a code the page has words for, and a number that says
-- how much of it there is.
data Check = Check
  { checkCode :: !Text
  , checkValue :: !Double
  , checkInk :: !(Maybe Text) -- ^ the ink it is about, as the job names it
  }
  deriving (Eq, Show)

check :: Text -> Double -> Check
check code value = Check code value Nothing

instance ToJSON Check where
  toJSON (Check code value ink) = object ["code" .= code, "value" .= value, "ink" .= ink]

data Kit = Kit
  { kitChecks :: [Check]
  , kitFiles :: [KitFile]
  }

-- | The language of layer names and of the sheet of facts.
data Tongue = En | Ja | Pt
  deriving (Eq, Show)

-- | A name that every shop's upload form takes: up to 20 plain letters, digits and dashes.
fileStem :: Text -> Text -> Text
fileStem fallback name = if T.null plain then fallback else plain
  where
    plain = T.dropAround (== '-') (T.take 20 (T.dropAround (== '-') (T.intercalate "-" (filter (not . T.null) (T.split (not . kept) (T.map bare name))))))
    -- Accents that Latin languages use go; other scripts leave nothing, and the fallback stands in.
    bare c = maybe c snd (find (T.elem c . fst) (zip ["ÁÀÂÃÄ", "áàâãä", "ÉÈÊË", "éèêë", "ÍÌÎÏ", "íìîï", "ÓÒÔÕÖ", "óòôõö", "ÚÙÛÜ", "úùûü", "Ç", "ç", "Ñ", "ñ"] "AaEeIiOoUuCcNn"))
    kept c = isAscii c && isAlphaNum c

-- | A number with up to this many decimals, without zeros at its end.
num :: Int -> Double -> Text
num places v
  | "." `T.isInfixOf` t = T.dropWhileEnd (== '.') (T.dropWhileEnd (== '0') t)
  | otherwise = t
  where
    t = T.pack (showFFloat (Just places) v "")

-- | The English or the Portuguese words. Japanese shops get the English sheet: nobody has checked Japanese ones.
said :: Tongue -> Text -> Text -> Text
said Pt _ pt = pt
said _ en _ = en

-- | A text file that Windows' Notepad and everything newer shows with its accents and line ends.
sheetText :: [Text] -> [B.ByteString]
sheetText ls = [B.pack [0xef, 0xbb, 0xbf], TE.encodeUtf8 (T.concat (map (<> "\r\n") ls))]

-- | A dimension line at a height, from one x to another, with its length written under it, in inches or millimetres.
across :: Bool -> Double -> Double -> Double -> [[Point]]
across inches y = dimension inches y (y - 4)

-- | The same at an x, from one y to another, with its length written upwards on its left.
upward :: Bool -> Double -> Double -> Double -> [[Point]]
upward inches x from to = map (map (\(a, b) -> (-b, a))) (dimension inches (-x) (1.6 - x) from to)

dimension :: Bool -> Double -> Double -> Double -> Double -> [[Point]]
dimension inches y baseline from to =
  [[(from, y), (to, y)], [(from, y - 1), (from, y + 1)], [(to, y - 1), (to, y + 1)]]
    ++ lettering ((from + to - letteringWidth 2.4 text) / 2, baseline) 2.4 text
  where
    text = T.unpack (if inches then num 2 ((to - from) / 25.4) <> " in" else num 1 (to - from) <> " mm")
