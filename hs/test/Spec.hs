module Main (main) where

import qualified ApiSpec
import qualified BarrierSpec
import qualified CelSpec
import qualified ContractSpec
import qualified CurveSpec
import qualified EvalSpec
import qualified ExportSpec
import qualified FlashSpec
import qualified HashSpec
import qualified LinkSpec
import qualified PlateSpec
import qualified PrintSpec
import qualified RisoSpec
import qualified TachieSpec
import qualified TimelineSpec
import qualified PathSpec
import qualified WatercolorModelSpec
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
  PathSpec.spec
  ApiSpec.spec
  LinkSpec.spec
  ExportSpec.spec
  RisoSpec.spec
  PlateSpec.spec
  PrintSpec.spec
  TachieSpec.spec
  CelSpec.spec
  BarrierSpec.spec
  WatercolorModelSpec.spec
