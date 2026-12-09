module Main (main) where

import qualified ContractSpec
import qualified HashSpec
import Test.Hspec (hspec)

-- Each *Spec module is listed by hand; there is no discovery tool.
main :: IO ()
main = hspec $ do
  HashSpec.spec
  ContractSpec.spec
