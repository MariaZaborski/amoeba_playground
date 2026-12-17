module Main (main) where

import qualified ApiSpec
import qualified ContractSpec
import qualified CurveSpec
import qualified EvalSpec
import qualified ExportSpec
import qualified FlashSpec
import qualified HashSpec
import qualified LinkSpec
import qualified RisoSpec
import qualified TimelineSpec
import Test.Hspec (hspec)

-- Each *Spec module is listed by hand; there is no discovery tool.
main :: IO ()
main = hspec $ do
  HashSpec.spec
  ContractSpec.spec
  CurveSpec.spec
  EvalSpec.spec
  FlashSpec.spec
  TimelineSpec.spec
  ApiSpec.spec
  LinkSpec.spec
  ExportSpec.spec
  RisoSpec.spec
