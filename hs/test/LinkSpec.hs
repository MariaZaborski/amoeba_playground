{-# LANGUAGE OverloadedStrings #-}

module LinkSpec (spec) where

import Amoeba.Api (readLinkJson)
import Amoeba.Contract
import Amoeba.Contract.Validate (errCode, errPath, parseLink, parseTiming)
import Amoeba.Link (fitLink)
import Data.Aeson (Value (..), encode, object, (.=))
import qualified Data.Aeson.KeyMap as KM
import qualified Data.ByteString.Lazy as BL
import Data.Text (Text)
import Gen (genPreset, genRequest)
import Test.Hspec
import Test.QuickCheck (forAll, property)

spec :: Spec
spec = describe "preset links" $ do
  it "a link made from a request reads back the same impacts and holds on the same frames" $
    property $ forAll genPreset $ \preset -> forAll (genRequest [preset]) $ \request ->
      let timing = Timing (reqFrameTimes request) (reqDuration request) (reqLoops request)
          link = object ["version" .= (1 :: Int), "intense" .= True, "impacts" .= reqImpacts request, "holds" .= reqHolds request]
       in fmap (fitLink timing) (parseLink [preset] (encode link))
            `shouldBe` Right (LinkFit True (reqImpacts request) [0 .. length (reqImpacts request) - 1] (reqHolds request) [])

  it "reads the version first, so a later link is a badVersion even when the rest does not parse" $
    errorOf (parseLink [punch] "{\"version\":2,\"impacts\":\"later\"}") `shouldBe` Just (BadVersion, "version")

  it "rejects a link that is not JSON, or has no version" $ do
    errorOf (parseLink [punch] "#p=") `shouldBe` Just (BadJson, "")
    errorOf (parseLink [punch] "{\"intense\":false,\"impacts\":[]}") `shouldBe` Just (BadJson, "")

  it "checks impacts as a request does, except where they fall" $ do
    errorOf (parseLink [punch] (linkWith [impact 40000000 "punch"] [])) `shouldBe` Nothing
    errorOf (parseLink [punch] (linkWith [impact 62000000 "punch"] [])) `shouldBe` Just (BadValue, "impacts[0].at")
    errorOf (parseLink [punch] (linkWith [impact 0 "nope"] [])) `shouldBe` Just (UnknownPreset, "impacts[0].preset")

  it "checks holds are in order and at most 3" $ do
    errorOf (parseLink [punch] (linkWith [] [hold 50000, hold 50000])) `shouldBe` Just (BadValue, "holds[1].at")
    errorOf (parseLink [punch] (linkWith [] (map hold [1, 2, 3, 4]))) `shouldBe` Just (BadValue, "holds")

  it "drops impacts after the last frame and reports which it kept" $ do
    let fit = fitted clip [impact 0 "punch", impact 900000 "punch", impact 80000 "punch"] []
    fmap fitKeptImpacts fit `shouldBe` Right [0, 2]

  it "moves holds to the next frame time on a clip, and drops those that do not fit" $ do
    let fit = fitted clip [] [hold 30000, hold 35000, hold 900000]
    fmap (\f -> (map holdAt (fitHolds f), fitDroppedHolds f)) fit `shouldBe` Right ([40000], [1, 2])

  it "drops every hold on a loop" $ do
    let fit = fitted clip {timingLoops = True} [] [hold 0]
    fmap (\f -> (fitHolds f, fitDroppedHolds f)) fit `shouldBe` Right ([], [0])

  it "keeps the intense flag as the link has it; the page decides" $
    fmap (fitIntense . fitLink clip) (parseLink [punch] "{\"version\":1,\"intense\":true,\"impacts\":[]}") `shouldBe` Right True

  it "puts timing errors under timing" $
    errorOf (parseTiming "{\"frameTimes\":[5],\"duration\":10,\"loops\":true}") `shouldBe` Just (BadValue, "timing.frameTimes[0]")

  it "never throws on arbitrary bytes" $ property $ \a b ->
    BL.length (readLinkJson (BL.pack a) "{}" (BL.pack b)) > 0
  where
    fitted timing impacts holds = fitLink timing <$> parseLink [punch] (linkWith impacts holds)

errorOf :: Either ContractError a -> Maybe (ErrorCode, Text)
errorOf = either (\e -> Just (errCode e, errPath e)) (const Nothing)

-- | Five frames 40 ms apart.
clip :: Timing
clip = Timing [0, 40000, 80000, 120000, 160000] 200000 False

punch :: Preset
punch = Preset "punch" 200000 400000 [] LinesFocus flat 0 0 flat 0 flat 0 flat 0
  where
    flat = curve [(0, 0)] Linear

linkWith :: [Value] -> [Value] -> BL.ByteString
linkWith impacts holds = encode (object ["version" .= (1 :: Int), "intense" .= False, "impacts" .= impacts, "holds" .= holds])

impact :: Int -> Text -> Value
impact at preset =
  object ["at" .= at, "preset" .= preset, "sliders" .= object ["intensity" .= (0.5 :: Double), "length" .= (0.5 :: Double)], "center" .= [0.5, 0.5 :: Double]]

hold :: Int -> Value
hold at = Object (KM.fromList [("at", toNumber at), ("durationUs", toNumber 100000)])
  where
    toNumber = Number . fromIntegral
