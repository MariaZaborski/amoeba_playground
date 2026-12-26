{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | Living Tachie's motion ("Tachie" in contract/README.md): how far the body has breathed, how far it leans, where
-- the hair's wave is and which eye and mouth drawings show, for every frame of a loop. Drawing changes and body poses
-- keep their own times, so a blink is quick however few poses the body has, and a frame lasts until something
-- changes. The loop starts, and ends, on the drawing as the artist made it.
module Amoeba.Tachie.Motion
  ( TachieRequest (..)
  , TachieFrame (..)
  , Lid (..)
  , parseTachieRequest
  , tachieFrames
  , TachieMotion (..)
  , tachieMotion
  , blinkOnsets
  , breathCurve
  , minGap
  , maxGap
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, inUnit, maxSeed, safeInt)
import Amoeba.Hash (hash32, unit)
import Control.Monad (unless, when)
import Data.Aeson (ToJSON (..), object, withObject, (.:), (.=))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString.Lazy as BL
import Data.Int (Int64)
import qualified Data.Map.Strict as M
import Data.Text (Text)
import Data.Word (Word32)

data TachieRequest = TachieRequest
  { reqDuration :: Int64 -- ^ of the loop, in microseconds
  , reqPoses :: Int -- ^ body poses a second, at most
  , reqHold :: Double -- ^ a pose stays until something has moved this far, in the units of 'travel'
  , reqSeed :: Word32
  , reqBreath :: Double -- ^ 0 to 1, how deep; 0 holds the body still
  , reqLean :: Double -- ^ 0 to 1
  , reqWave :: Double -- ^ 0 to 1, the painted hair and cloth
  , reqBlinks :: Bool
  , reqTalks :: Bool
  }
  deriving (Eq, Show)

-- | How far a lid, or a pair of lips, has moved from the base drawing to the variant.
data Lid = Rest | Half | Full
  deriving (Eq, Ord, Show, Enum, Bounded)

data TachieFrame = TachieFrame
  { frTime :: Int64
  , frBreath :: Double -- ^ 0 breathed out to 1 breathed in, times the request's depth
  , frHead :: Double -- ^ the same for the head, which follows a moment later
  , frLean :: Double -- ^ -1 to 1, times the request's lean
  , frWave :: Double -- ^ how far the wave is through its cycle, 0 to 1
  , frEyes :: Lid -- ^ Full is closed
  , frMouth :: Lid -- ^ Full is open
  }
  deriving (Eq, Show)

newtype TachieMotion = TachieMotion [TachieFrame]
  deriving (Eq, Show)

parseTachieRequest :: BL.ByteString -> Either ContractError TachieRequest
parseTachieRequest bytes = do
  ((version, duration, poses, hold, seed), (breath, lean, wave), (withBlinks, withSpeech)) <- decodeWith parser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  unless (duration >= 3000000 && duration <= 12000000) $ badValue "duration" "duration must be from 3000000 to 12000000"
  unless (poses >= 2 && poses <= 30) $ badValue "poses" "poses must be from 2 to 30"
  unless (hold >= 0 && hold <= 0.1) $ badValue "hold" "hold must be from 0 to 0.1"
  unless (seed >= 0 && seed <= maxSeed) $ badValue "seed" "seed must be an integer from 0 to 4294967295"
  unless (inUnit breath) $ badValue "breath" "breath must be from 0 to 1"
  unless (inUnit lean) $ badValue "lean" "lean must be from 0 to 1"
  unless (inUnit wave) $ badValue "wave" "wave must be from 0 to 1"
  pure (TachieRequest duration (fromIntegral poses) hold (fromIntegral seed) breath lean wave withBlinks withSpeech)
  where
    parser = withObject "TachieRequest" $ \o ->
      (,,)
        <$> ( (,,,,)
                <$> explicitParseField safeInt o "version"
                <*> explicitParseField safeInt o "duration"
                <*> explicitParseField safeInt o "poses"
                <*> explicitParseField finiteNumber o "hold"
                <*> explicitParseField safeInt o "seed"
            )
        <*> ( (,,)
                <$> explicitParseField finiteNumber o "breath"
                <*> explicitParseField finiteNumber o "lean"
                <*> explicitParseField finiteNumber o "wave"
            )
        <*> ((,) <$> o .: "blinks" <*> o .: "talks")

tachieMotion :: TachieRequest -> TachieMotion
tachieMotion = TachieMotion . tachieFrames

tachieFrames :: TachieRequest -> [TachieFrame]
tachieFrames r = merge [frameAt t | t <- M.keys times]
  where
    len = reqDuration r
    eyes = if reqBlinks r then lidTimes len (blinks r) else M.singleton 0 Rest
    mouth = if reqTalks r then M.fromList (speech r) else M.singleton 0 Rest
    moves = any (> 0) [reqBreath r, reqLean r, reqWave r]
    count = max 1 (fromIntegral (reqPoses r) * len `div` 1000000) :: Int64
    poseTimes = if moves then [k * len `div` count | k <- [0 .. count - 1]] else [0]
    poses = M.fromList (held [(t, bodyAt t) | t <- poseTimes])
    -- Leaves out the poses that nothing has moved far enough for.
    held ((t, a) : rest) = (t, a) : held (dropWhile (\(_, b) -> travel r a b < reqHold r) rest)
    held [] = []
    times = M.unions [() <$ poses, () <$ eyes, () <$ mouth]
    at m t = maybe Rest snd (M.lookupLE t m)
    -- Between two poses the body waits, also while an eye or the mouth changes.
    frameAt t =
      let Body chest headUp lean wave = maybe (bodyAt 0) snd (M.lookupLE t poses)
       in TachieFrame t chest headUp lean wave (at eyes t) (at mouth t)
    bodyAt t =
      let u = fromIntegral t / fromIntegral len :: Double
          breathAt lag = reqBreath r * breathCurve (wrap (fromIntegral breaths * u - lag))
       in Body
            (tidy (breathAt 0))
            (tidy (breathAt headLag))
            (tidy (reqLean r * sin (2 * pi * fromIntegral leans * u)))
            (if reqWave r > 0 then tidy (wrap (fromIntegral waves * u)) else 0)
    breaths = cycles breathUs len
    leans = cycles leanUs len
    waves = cycles waveUs len
    merge (a : b : rest)
      | a {frTime = 0} == b {frTime = 0} = merge (a : rest)
      | otherwise = a : merge (b : rest)
    merge fs = fs

-- | Breath, head, lean and wave, as in a frame.
data Body = Body !Double !Double !Double !Double

-- | How far the page moves the place that moves most from one pose to another, roughly: the tip of a lock of hair on
-- a head that rises and tilts. The unit is the page's too: a head, or a quarter of the figure if that is less.
travel :: TachieRequest -> Body -> Body -> Double
travel r (Body c h l w) (Body c' h' l' w') = 0.05 * max (abs (c - c')) (abs (h - h')) + 0.07 * abs (l - l') + 0.075 * reqWave r * abs (tip w - tip w')
  where
    tip x = sin (2 * pi * x - 2.4)

wrap :: Double -> Double
wrap x = x - fromIntegral (floor x :: Int)

-- | Six decimals: the same on every machine, and a held pose stays one frame.
tidy :: Double -> Double
tidy x = fromIntegral (round (x * 1000000) :: Int64) / 1000000

-- | One breath, one lean from side to side and one wave last about this long, as whole ones fit the loop.
breathUs, leanUs, waveUs :: Int64
breathUs = 3600000
leanUs = 6000000
waveUs = 3000000

cycles :: Int64 -> Int64 -> Int64
cycles one len = max 1 ((len + one `div` 2) `div` one)

-- | The head follows the chest by this share of a breath, less than the rest at the end of one.
headLag :: Double
headLag = 0.06

-- | How full the chest is through one breath: in, out more slowly, and a rest before the next.
breathCurve :: Double -> Double
breathCurve p
  | p < 0.38 = ease (p / 0.38)
  | p < 0.84 = 1 - ease ((p - 0.38) / 0.46)
  | otherwise = 0
  where
    ease x = (1 - cos (pi * x)) / 2

-- Blinks -------------------------------------------------------------------

-- | The least and the most time from one blink to the next, a double blink's second one apart.
minGap, maxGap :: Int64
minGap = 2000000
maxGap = 5200000

-- | When each blink starts, evenly random gaps that close the loop. The first keeps clear of the loop's start.
blinkOnsets :: TachieRequest -> [Int64]
blinkOnsets r = scanl (+) first (init gaps)
  where
    len = reqDuration r
    n = max 1 (fromIntegral ((len + 1600000) `div` 3200000)) :: Int
    h a b = unit (hash32 (reqSeed r) a (fromIntegral b) 0)
    gaps = share (0 :: Int) (len - fromIntegral n * minGap)
    -- Each gap takes a random part of the time left over, leaving the others no more than they may take.
    share k left
      | k >= n - 1 = [minGap + left]
      | otherwise =
          let most = maxGap - minGap
              low = max 0 (left - fromIntegral (n - 1 - k) * most)
              high = min most left
              x = low + round (h 20 k * fromIntegral (high - low))
           in minGap + x : share (k + 1) (left - x)
    first = 700000 + round (h 21 (0 :: Int) * fromIntegral (last gaps - 1400000))

-- | Every blink, with a second one right after one of them in about half of the seeds.
blinks :: TachieRequest -> [Int64]
blinks r = concat [if Just k == double then [t, t + 330000] else [t] | (k, t) <- zip [0 ..] onsets]
  where
    onsets = blinkOnsets r
    pick a = hash32 (reqSeed r) a 0 0
    k0 = fromIntegral (pick 23 `mod` fromIntegral (length onsets)) :: Int
    double = if length onsets > 1 && pick 22 `mod` 2 == 0 then Just k0 else Nothing

-- | The lids shut faster than they open.
lidTimes :: Int64 -> [Int64] -> M.Map Int64 Lid
lidTimes _ onsets = M.fromList ((0, Rest) : concat [[(t, Half), (t + 40000, Full), (t + 130000, Half), (t + 200000, Rest)] | t <- onsets])

-- Speech -------------------------------------------------------------------

-- | Mouth shapes in phrases with a breath between them. A shape lasts about one mora of unhurried Japanese.
speech :: TachieRequest -> [(Int64, Lid)]
speech r = (0, Rest) : phrases (0 :: Int) 100000
  where
    len = reqDuration r
    h a k = unit (hash32 (reqSeed r) a (fromIntegral k) 0)
    phrases k t
      | len - t < 700000 = []
      | otherwise =
          let wanted = 1300000 + round (h 30 k * 1200000)
              end = min (len - 250000) (t + wanted)
              pause = shortest + round (h 31 k * 350000)
              said = shapes k (0 :: Int) t end Rest
              closed = fst (last said) -- the last shape may run a little past the phrase's end
           in said ++ phrases (k + 1) (max (end + pause) (closed + shortest))
    shortest = 300000
    shapes k i !t end before
      | end - t < 90000 = [(t, Rest) | before /= Rest]
      | otherwise =
          let u = h (40 + fromIntegral k) (2 * i)
              next = case before of
                Rest -> if u < 0.62 then Full else Half
                Half -> if u < 0.6 then Full else Rest
                Full -> if u < 0.62 then Half else Rest
              lasts = 90000 + 10000 * floor (h (40 + fromIntegral k) (2 * i + 1) * 6)
           in (t, next) : shapes k (i + 1) (t + lasts) end next

instance ToJSON Lid where
  toJSON l = toJSON (case l of Rest -> "rest"; Half -> "half"; Full -> "full" :: Text)

instance ToJSON TachieMotion where
  toJSON (TachieMotion frames) =
    object
      [ "ok" .= True
      , "version" .= (1 :: Int)
      , "frames"
          .= [ object
                 [ "timeUs" .= frTime f
                 , "breath" .= frBreath f
                 , "head" .= frHead f
                 , "lean" .= frLean f
                 , "wave" .= frWave f
                 , "eyes" .= frEyes f
                 , "mouth" .= frMouth f
                 ]
             | f <- frames
             ]
      ]
