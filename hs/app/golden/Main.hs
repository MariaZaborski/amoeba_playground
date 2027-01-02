{-# LANGUAGE OverloadedStrings #-}

-- | Writes or checks the golden results of the contract examples.
--
-- > golden write DIR   -- DIR/examples/NAME.result.json for every NAME.request.json,
-- >                    -- DIR/links/NAME.result.json for every NAME.input.json,
-- >                    -- DIR/riso/NAME.result.json for every NAME.request.json,
-- >                    -- DIR/cel/NAME.result.json for every NAME.request.json,
-- >                    -- DIR/plate/NAME.result.json for every NAME.input.json,
-- >                    -- DIR/print/NAME.result.json for every NAME.input.json,
-- >                    -- DIR/tachie/NAME.result.json for every NAME.request.json and NAME.input.json
-- >                    -- DIR/watercolor/NAME.result.json for every NAME.input.json
-- >                    -- DIR/watercolor/strokes/NAME.result.json for every NAME.recording.json
-- >                    -- DIR/watercolor/runs/NAME.result.json for every NAME.run.json
-- > golden check DIR   -- exit 1, naming the files, if any result differs or is missing
--
-- DIR is the contract folder. The presets are every DIR/presets/*.json,
-- sorted by file name. A links input is an object with @timing@ and @link@. A plate input is an
-- object with @request@ and @alpha@ (rows of @#@, @+@ and @.@), and its result
-- also has @fieldCrc@. A print input is an object with @job@, @colors@ (one-letter names of RGBA colors) and
-- @rows@ (those letters, a picture), perhaps with @more@ pictures of the job as such rows and @mask@, where white may
-- go, as rows of @#@ and @.@; its result is the plan with @crcs@, one for each file.
-- A tachie input is an object with @request@, @colors@, and @base@ and @variant@ as rows of those letters; its result
-- also has @maskCrc@. One with @painted@ and @drawing@, rows of @#@ and @.@, has @weightsCrc@. A watercolor input is an
-- object with @request@, @colors@ and @lineart@, rows of those letters; its result also has @maskCrc@. The result of a
-- recording is the painting at its end as means over blocks of ten by ten cells, and that of a run its way; both are
-- computed from sines and powers, so a check allows their last digits to differ.
module Main (main) where

import Amoeba.Api (celFramesJson, cutPlateJson, diffMaskJson, evaluateJson, readLinkJson, risoFramesJson, swayWeightsJson, tachieMotionJson, waterBarrierJson)
import Amoeba.Export.Crc (crc32)
import Amoeba.Contract (ContractError)
import Amoeba.Print.Session (planAnswer, planError, planFiles, planJob)
import Amoeba.Watercolor.Model (Plane (..), Painting (..), at, paint, parseParameters, parsePigments, parseRecording)
import qualified Amoeba.Watercolor.Model as Water
import Amoeba.Watercolor.Runs (RunParameters, Start (..), Trace (..), moveRuns, startRun)
import Control.Monad (filterM, forM, unless)
import Data.Aeson (Value (..), decode, encode, object, toJSON, withObject, (.:), (.=))
import Data.Aeson.Types (Parser, parseMaybe)
import qualified Data.Aeson.Key as K
import qualified Data.Aeson.KeyMap as KM
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Foldable (toList)
import Data.List (intersperse, isSuffixOf, sort)
import qualified Data.Text as T
import System.Directory (doesFileExist, listDirectory)
import System.Environment (getArgs)
import System.Exit (exitFailure)
import System.FilePath (takeExtension, (</>))

main :: IO ()
main = do
  args <- getArgs
  case args of
    ["write", dir] -> write dir
    ["check", dir] -> check dir
    _ -> do
      putStrLn "usage: golden write DIR | golden check DIR"
      exitFailure

-- | A folder of inputs, the suffix they end with, and how one becomes its result.
data Kind = Kind FilePath String (BL.ByteString -> BL.ByteString -> BL.ByteString)

-- | Watercolor's kinds follow the numbers in parameters.json and pigments.json.
waterKinds :: FilePath -> IO [Kind]
waterKinds dir = do
  parameters <- BL.readFile (dir </> "watercolor" </> "parameters.json") >>= sound . parseParameters
  pigments <- BL.readFile (dir </> "watercolor" </> "pigments.json") >>= sound . parsePigments
  pure
    [ Kind "watercolor/strokes" ".recording.json" (\_ input -> either notPainted (encode . blocks) (parseRecording input >>= Water.run parameters pigments))
    , Kind "watercolor/runs" ".run.json" (\_ input -> maybe "null" encode (decode input >>= parseMaybe (wayOf (Water.pRuns parameters))))
    ]
  where
    sound = either (fail . show) pure :: Either ContractError a -> IO a
    notPainted e = encode (object ["error" .= show e])

-- | A painting as means over blocks: water, damp, and the seven sums of its paint.
blocks :: Painting -> Value
blocks s = object ["block" .= (10 :: Int), "planes" .= map means (paWater s : paDamp s : paint s)]
  where
    means q = [mean [at q x y | y <- [j .. min (plHeight q) (j + 10) - 1], x <- [i .. min (plWidth q) (i + 10) - 1]] | j <- [0, 10 .. plHeight q - 1], i <- [0, 10 .. plWidth q - 1]]
    mean xs = rounded (sum xs / fromIntegral (length xs))

rounded :: Double -> Double
rounded v = fromIntegral (round (v * 1e5) :: Integer) / 1e5

-- | The way of one run until it ends: where it is every ten steps, and how wide.
wayOf :: RunParameters -> Value -> Parser Value
wayOf p = withObject "Run" $ \o -> do
  cells <- o .: "cells"
  scale <- o .: "scale"
  tilt <- o .: "tilt"
  walls <- o .: "walls"
  start <- o .: "start" >>= withObject "Start" (\s -> Start <$> s .: "at" <*> s .: "depth" <*> s .: "ink" <*> s .: "seed")
  let wall x y = maximum (0 : [v | [x0, y0, w, h, v] <- walls, let inside a from size = fromIntegral a >= from && fromIntegral a < from + (size :: Double), inside x x0 w, inside y y0 h])
      go runs = case moveRuns p scale tilt wall cells runs of
        ([], traces) -> traces
        (runs', traces) -> traces ++ go runs'
      way = go [startRun p scale start]
  pure (object ["steps" .= length way, "way" .= [map rounded [fst (trTo t), snd (trTo t), trRadius t] | (i, t) <- zip [0 :: Int ..] way, i `mod` 10 == 0]])

kinds :: [Kind]
kinds =
  [ Kind "examples" ".request.json" evaluateJson
  , Kind "links" ".input.json" readLink
  , Kind "riso" ".request.json" (\_ input -> risoFramesJson input)
  , Kind "cel" ".request.json" (const celFramesJson)
  , Kind "plate" ".input.json" (const cutPlateInput)
  , Kind "print" ".input.json" (const printInput)
  , Kind "tachie" ".request.json" (const tachieMotionJson)
  , Kind "tachie" ".input.json" (const diffInput)
  , Kind "watercolor" ".input.json" (const barrierInput)
  ]
  where
    readLink presets input = case decode input of
      Just (Object o) -> readLinkJson presets (part "timing" o) (part "link" o)
      _ -> notAnInput
    cutPlateInput input = case decode input of
      Just (Object o) | Just (Array rows) <- KM.lookup "alpha" o ->
        let (result, field) = cutPlateJson (part "request" o) (B.pack (concat [map alphaOf (T.unpack row) | String row <- toList rows]))
         in case decode result of
              Just (Object answer) -> encode (KM.insert "fieldCrc" (toJSON (if B.null field then 0 else crc32 field)) answer)
              _ -> result
      _ -> notAnInput
    diffInput input = case decode input of
      Just (Object o) | Just (Array painted) <- KM.lookup "painted" o, Just (Array drawing) <- KM.lookup "drawing" o ->
        let cells rows = [alphaOf c | String row <- toList rows, c <- T.unpack row]
            (result, weights) = swayWeightsJson (part "request" o) (B.pack (cells painted ++ cells drawing))
         in case decode result of
              Just (Object answer) -> encode (KM.insert "weightsCrc" (toJSON (if B.null weights then 0 else crc32 weights)) answer)
              _ -> result
      Just (Object o) | Just (Array base) <- KM.lookup "base" o, Just (Array variant) <- KM.lookup "variant" o, Just (Object colors) <- KM.lookup "colors" o ->
        let (result, mask) = diffMaskJson (part "request" o) (B.pack (concat (picture colors base ++ picture colors variant)))
         in case decode result of
              Just (Object answer) -> encode (KM.insert "maskCrc" (toJSON (if B.null mask then 0 else crc32 mask)) answer)
              _ -> result
      _ -> notAnInput
    barrierInput input = case decode input of
      Just (Object o) | Just (Array rows) <- KM.lookup "lineart" o, Just (Object colors) <- KM.lookup "colors" o ->
        let (result, mask) = waterBarrierJson (part "request" o) (B.pack (concat (picture colors rows)))
         in case decode result of
              Just (Object answer) -> encode (KM.insert "maskCrc" (toJSON (if B.null mask then 0 else crc32 mask)) answer)
              _ -> result
      _ -> notAnInput
    color colors c = maybe [0, 0, 0, 0] (maybe [0, 0, 0, 0] id . decode . encode) (KM.lookup (K.fromString [c]) colors)
    picture colors rows = [color colors c | String row <- toList rows, c <- T.unpack row]
    -- The pictures stand for themselves and for the small copies the plan is made from.
    printInput input = case decode input of
      Just (Object o) | Just (Array rows) <- KM.lookup "rows" o, Just (Object colors) <- KM.lookup "colors" o ->
        let pixels = picture colors rows
            others = case KM.lookup "more" o of
              Just (Array pictures) -> concat [concat (picture colors other) | Array other <- toList pictures]
              _ -> []
            mask = case KM.lookup "mask" o of
              Just (Array lines_) -> [alphaOf c | String row <- toList lines_, c <- T.unpack row]
              _ -> []
            job = part "job" o
            small = case decode job of
              Just (Object j) | KM.lookup "tool" j == Just (String "acsta") -> concatMap (drop 3) pixels
              _ -> concat pixels ++ others
         in case planJob job (B.pack small) of
              Left e -> planError e
              Right plan -> case (decode (planAnswer plan), planFiles plan (B.pack (concat pixels ++ others ++ mask))) of
                (Just (Object answer), Just files) -> encode (KM.insert "crcs" (toJSON (map (crc32 . B.concat . snd) files)) answer)
                _ -> notAnInput
      _ -> notAnInput
    alphaOf c = case c of
      '#' -> 255
      '+' -> 60
      _ -> 0
    part k o = maybe "null" encode (KM.lookup k o)
    notAnInput = "{\"ok\":false,\"error\":{\"code\":\"badJson\",\"path\":\"\",\"message\":\"not an input\"}}"

write :: FilePath -> IO ()
write dir = do
  presets <- readPresets dir
  water <- waterKinds dir
  counts <- forM (kinds ++ water) $ \kind@(Kind _ suffix run) -> do
    inputs <- inputFiles dir kind
    mapM_ (\input -> BL.readFile input >>= \bytes -> BL.writeFile (resultPath suffix input) (run presets bytes <> "\n")) inputs
    pure (length inputs)
  putStrLn ("wrote " <> show (sum counts) <> " results")

check :: FilePath -> IO ()
check dir = do
  presets <- readPresets dir
  water <- waterKinds dir
  results <- forM (kinds ++ water) $ \kind@(Kind _ suffix run) -> do
    inputs <- inputFiles dir kind
    failures <- filterM (fmap not . matches presets suffix run) inputs
    pure (length inputs, map (resultPath suffix) failures)
  let failures = concatMap snd results
  unless (null failures) $ do
    mapM_ (\f -> putStrLn ("differs or missing: " <> f)) failures
    exitFailure
  putStrLn ("checked " <> show (sum (map fst results)) <> " results")
  where
    matches presets suffix run input = do
      exists <- doesFileExist (resultPath suffix input)
      if not exists
        then pure False
        else do
          expected <- decode <$> BL.readFile (resultPath suffix input) :: IO (Maybe Value)
          actual <- decode . run presets <$> BL.readFile input
          pure (maybe False id (near <$> expected <*> actual))
    near (Number a) (Number b) = abs (a - b) <= if fromInteger (round a) == a && abs a >= 1 then 0 else 2e-4
    near (Array a) (Array b) = length a == length b && and (zipWith near (toList a) (toList b))
    near (Object a) (Object b) = KM.keys a == KM.keys b && and (zipWith near (KM.elems a) (KM.elems b))
    near a b = a == b

-- | Every DIR/presets/*.json, sorted by file name, as one JSON array.
readPresets :: FilePath -> IO BL.ByteString
readPresets dir = do
  let folder = dir </> "presets"
  names <- sort . filter ((== ".json") . takeExtension) <$> listDirectory folder
  bodies <- forM names (BL.readFile . (folder </>))
  pure ("[" <> mconcat (intersperse "," bodies) <> "]")

inputFiles :: FilePath -> Kind -> IO [FilePath]
inputFiles dir (Kind folder suffix _) = do
  names <- sort . filter (suffix `isSuffixOf`) <$> listDirectory (dir </> folder)
  pure (map ((dir </> folder) </>) names)

-- | NAME.request.json (or NAME.input.json) becomes NAME.result.json.
resultPath :: String -> FilePath -> FilePath
resultPath suffix input = take (length input - length suffix) input <> ".result.json"
