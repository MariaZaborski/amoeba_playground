{-# LANGUAGE OverloadedStrings #-}

module BarrierSpec (spec) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Watercolor.Barrier
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Word (Word8)
import Test.Hspec
import Test.QuickCheck

-- | Black lineart on a transparent background; the test gives each pixel's alpha.
inAlpha :: Int -> Int -> (Int -> Int -> Word8) -> B.ByteString
inAlpha w h f = B.pack (concat [[0, 0, 0, f x y] | y <- [0 .. h - 1], x <- [0 .. w - 1]])

-- | Opaque lineart; the test gives each pixel's grey.
inGrey :: Int -> Int -> (Int -> Int -> Word8) -> B.ByteString
inGrey w h f = B.pack (concat [let g = f x y in [g, g, g, 255] | y <- [0 .. h - 1], x <- [0 .. w - 1]])

barrier :: BarrierRequest -> B.ByteString -> Barrier
barrier r bytes = either (error . show) id (waterBarrier r bytes)

wallAt :: BarrierRequest -> Barrier -> Int -> Int -> Word8
wallAt r b cx cy = B.index (barrierBytes b) (cy * brCellsX r + cx)

failsAt :: BarrierRequest -> B.ByteString -> (ErrorCode, String)
failsAt r bytes = case waterBarrier r bytes of
  Left e -> (errCode e, show (errPath e))
  Right _ -> error "expected an error"

-- | A 40 × 40 square outline, one pixel thick, with a gap of @gap@ pixels in its top side.
square :: Int -> B.ByteString
square gap = inAlpha 40 40 $ \x y ->
  let onSide = (x == 5 || x == 34) && y >= 5 && y <= 34 || (y == 5 || y == 34) && x >= 5 && x <= 34
      inGap = y == 5 && x >= 19 && x < 19 + gap
   in if onSide && not inGap then 255 else 0

-- | The cells water gets to from one, at full barrier.
reached :: BarrierRequest -> Barrier -> (Int, Int) -> [(Int, Int)]
reached r b from = go [from] []
  where
    go [] seen = seen
    go ((x, y) : rest) seen
      | x < 0 || y < 0 || x >= brCellsX r || y >= brCellsY r || (x, y) `elem` seen || wallAt r b x y == 255 = go rest seen
      | otherwise = go ((x - 1, y) : (x + 1, y) : (x, y - 1) : (x, y + 1) : rest) ((x, y) : seen)

-- | Small random requests and lineart, mostly empty so that lines and gaps both happen.
genCase :: Gen (BarrierRequest, B.ByteString)
genCase = do
  w <- chooseInt (1, 24)
  h <- chooseInt (1, 24)
  cw <- chooseInt (1, 24)
  ch <- chooseInt (1, 24)
  leak <- oneof [pure 0, pure 1, choose (0, 1)]
  reading <- elements [ByAlpha, ByLuminance]
  bytes <- vectorOf (4 * w * h) (frequency [(3, pure 0), (1, arbitrary)])
  pure (BarrierRequest w h cw ch leak reading, B.pack bytes)

spec :: Spec
spec = describe "Watercolor.Barrier" $ do
  it "has no walls for a transparent picture" $ do
    let r = BarrierRequest 40 40 20 20 0 ByAlpha
        b = barrier r (inAlpha 40 40 (\_ _ -> 0))
    barrierWalls b `shouldBe` 0
    B.all (== 0) (barrierBytes b) `shouldBe` True

  it "keeps a 1 px line as a wall on a grid four times smaller" $ do
    let r = BarrierRequest 64 64 16 16 0 ByAlpha
        b = barrier r (inAlpha 64 64 (\x _ -> if x == 33 then 255 else 0))
    [wallAt r b 8 cy | cy <- [0 .. 15]] `shouldBe` replicate 16 255
    [wallAt r b 0 cy | cy <- [0 .. 15]] `shouldBe` replicate 16 0

  it "reads a light grey line on white by darkness, and ignores near-white" $ do
    let r = BarrierRequest 20 20 20 20 0 ByLuminance
        grey = barrier r (inGrey 20 20 (\x _ -> if x == 10 then 128 else 255))
        faint = barrier r (inGrey 20 20 (\x _ -> if x == 10 then 230 else 255))
    wallAt r grey 10 3 `shouldBe` 255
    barrierWalls faint `shouldBe` 0

  it "holds a light line that falls half on one pixel and half on the next" $ do
    -- 1 px of 184 on paper of 255 or 240, moved half a pixel: as a drawing app smooths it.
    let r = BarrierRequest 20 20 20 20 0 ByLuminance
        soft paper line = barrier r (inGrey 20 20 (\x _ -> if x == 10 || x == 11 then line else paper))
        down = barrier r (inGrey 20 20 (\_ y -> if y == 10 || y == 11 then 220 else 255))
    [wallAt r (soft 255 220) 10 y | y <- [0 .. 19]] `shouldBe` replicate 20 255
    [wallAt r (soft 240 205) 10 y | y <- [0 .. 19]] `shouldBe` replicate 20 255
    [wallAt r down x 10 | x <- [0 .. 19]] `shouldBe` replicate 20 255
    barrierWalls (soft 255 220) `shouldBe` 40
    -- Where a slanted line touches three pixels, two of them hold less of it.
    [wallAt r (soft 255 226) 10 y | y <- [0 .. 19]] `shouldBe` replicate 20 255
    barrierWalls (soft 255 235) `shouldBe` 0

  it "takes no grey paper for lines, however it is speckled" $ do
    let r = BarrierRequest 20 20 20 20 0 ByLuminance
        speckled = inGrey 20 20 (\x y -> 205 + fromIntegral ((7 * x + 13 * y) `mod` 11))
    barrierWalls (barrier r (inGrey 20 20 (\_ _ -> 201))) `shouldBe` 0
    barrierWalls (barrier r speckled) `shouldBe` 0

  it "takes no shadow on the paper for lines, nor the edge of a pale tone" $ do
    let r = BarrierRequest 60 20 60 20 0 ByLuminance
    barrierWalls (barrier r (inGrey 60 20 (\x y -> 250 - fromIntegral (x `div` 2) - fromIntegral ((7 * x + 13 * y) `mod` 9)))) `shouldBe` 0
    barrierWalls (barrier r (inGrey 60 20 (\x _ -> if x < 45 then 255 else 200))) `shouldBe` 0

  it "does not make a dark line's smoothed edge part of the wall" $ do
    let r = BarrierRequest 20 20 20 20 0 ByLuminance
        b = barrier r (inGrey 20 20 (\x _ -> if x == 10 then 20 else if x == 11 then 200 else 255))
    [wallAt r b x 5 | x <- [9 .. 12]] `shouldBe` [0, 255, 0, 0]

  it "closes a 2 px gap at full barrier and opens it when realistic" $ do
    let full = BarrierRequest 40 40 40 40 0 ByAlpha
        real = full {brLeak = 1}
    [wallAt full (barrier full (square 2)) x 5 | x <- [19, 20]] `shouldBe` [255, 255]
    [wallAt real (barrier real (square 2)) x 5 | x <- [19, 20]] `shouldBe` [0, 0]

  it "keeps water in through a gap of up to 2 px, and only through those" $ do
    let r = BarrierRequest 40 40 40 40 0 ByAlpha
        escapes gap = (0, 0) `elem` reached r (barrier r (square gap)) (20, 20)
    map escapes [0, 1, 2, 4] `shouldBe` [False, False, False, True]

  it "leaves narrow spaces between lines open to paint" $ do
    let r = BarrierRequest 30 20 30 20 0 ByAlpha
        b = barrier r (inAlpha 30 20 (\x _ -> if x `elem` [6, 8, 11, 15] then 255 else 0))
    [x | x <- [0 .. 29], wallAt r b x 10 == 255] `shouldBe` [6, 8, 11, 15]

  it "reads pencil on the shaded paper of a photo" $ do
    -- Paper from 205 down to 145, pencil 35 darker, a little grain.
    let r = BarrierRequest 400 200 200 100 0 ByLuminance
        paper x y = 205 - (60 * x) `div` 400 + (7 * x + 13 * y) `mod` 7
        b = barrier r (inGrey 400 200 (\x y -> fromIntegral (paper x y - (if x `mod` 100 `elem` [50, 51] then 35 else 0))))
    [x | x <- [0 .. 199], wallAt r b x 50 == 255] `shouldBe` [25, 75, 125, 175]

  it "takes no lone speck on grey paper for a line" $ do
    let r = BarrierRequest 200 200 100 100 0 ByLuminance
        b = barrier r (inGrey 200 200 (\x y -> if x `mod` 20 == 7 && y `mod` 20 == 7 then 165 else 205))
    barrierWalls b `shouldBe` 0

  it "leaves a 4 px gap open" $ do
    let r = BarrierRequest 40 40 40 40 0 ByAlpha
    [wallAt r (barrier r (square 4)) x 5 | x <- [20, 21]] `shouldBe` [0, 0]

  it "refuses requests that do not match their picture" $ do
    let r = BarrierRequest 4 4 2 2 0 ByAlpha
        picture = inAlpha 4 4 (\_ _ -> 0)
    failsAt r (B.drop 1 picture) `shouldBe` (BadValue, show "lineart")
    failsAt r {brLeak = 1.5} picture `shouldBe` (BadValue, show "leak")
    failsAt r {brLeak = 0 / 0} picture `shouldBe` (BadValue, show "leak")
    failsAt r {brWidth = 0} picture `shouldBe` (BadValue, show "width")
    failsAt r {brCellsX = 0} picture `shouldBe` (BadValue, show "cells")

  it "reads a request, and names the field that is wrong" $ do
    let request version width cells reading =
          "{\"version\":" <> version <> ",\"width\":" <> width <> ",\"height\":30,\"cells\":" <> cells <> ",\"leak\":0.25,\"reading\":" <> reading <> "}" :: BL.ByteString
        failure text = either (\e -> Just (errCode e, show (errPath e))) (const Nothing) (parseBarrierRequest text)
    parseBarrierRequest (request "1" "40" "[20,15]" "\"luminance\"") `shouldBe` Right (BarrierRequest 40 30 20 15 0.25 ByLuminance)
    failure (request "2" "40" "[20,15]" "\"alpha\"") `shouldBe` Just (BadVersion, show "version")
    failure (request "1" "40" "[20,15]" "\"red\"") `shouldBe` Just (BadValue, show "reading")
    failure (request "1" "40" "[20]" "\"alpha\"") `shouldBe` Just (BadJson, show "")
    -- 2^32 + 4 would wrap to 4 in wasm's 32-bit integers.
    (parseBarrierRequest (request "1" "4294967300" "[20,15]" "\"alpha\"") >>= \r -> waterBarrier r "") `shouldSatisfy` either ((== "width") . errPath) (const False)

  it "makes everything a wall when an opaque picture's background is dark" $ do
    let r = BarrierRequest 8 8 4 4 0 ByLuminance
    barrierWalls (barrier r (inGrey 8 8 (\_ _ -> 110))) `shouldBe` 16
    barrierWalls (barrier r (inGrey 8 8 (\_ _ -> 130))) `shouldBe` 0

  it "gives one byte per cell" $
    forAll genCase $ \(r, bytes) ->
      B.length (barrierBytes (barrier r bytes)) === brCellsX r * brCellsY r

  it "makes every line pixel's cell a full wall at full barrier" $
    forAll genCase $ \(r0, bytes) ->
      let r = r0 {brLeak = 0}
          b = barrier r bytes
          w = brWidth r
          -- Dark enough beside any paper there can be.
          linePixels = [(x, y) | y <- [0 .. brHeight r - 1], x <- [0 .. w - 1], lineStrength (brReading r) bytes (y * w + x) >= darkestPaper + lineThreshold]
       in conjoin
            [ counterexample (show (x, y)) (wallAt r b (cellOf w (brCellsX r) x) (cellOf (brHeight r) (brCellsY r) y) === 255)
            | (x, y) <- linePixels
            ]

  it "never adds a wall when the leak grows" $
    forAll genCase $ \(r, bytes) ->
      forAll (choose (0, 1)) $ \a ->
        forAll (choose (0, 1)) $ \c ->
          let lower = barrier r {brLeak = min a c} bytes
              higher = barrier r {brLeak = max a c} bytes
           in and (B.zipWith (>=) (barrierBytes lower) (barrierBytes higher))
