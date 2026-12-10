{-# LANGUAGE OverloadedStrings #-}

-- | Writes or checks the golden results of the contract examples.
--
-- > golden write DIR   -- DIR/examples/NAME.result.json for every NAME.request.json
-- > golden check DIR   -- exit 1, naming the files, if any result differs or is missing
--
-- DIR is the contract folder. The presets are every DIR/presets/*.json,
-- sorted by file name.
module Main (main) where

import Amoeba.Api (evaluateJson)
import Control.Monad (filterM, forM, unless)
import Data.Aeson (Value, decode)
import qualified Data.ByteString.Lazy as BL
import Data.List (intersperse, isSuffixOf, sort)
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

write :: FilePath -> IO ()
write dir = do
  presets <- readPresets dir
  requests <- requestFiles dir
  mapM_ (writeOne presets) requests
  putStrLn ("wrote " <> show (length requests) <> " results")
  where
    writeOne presets request = do
      result <- evaluateJson presets <$> BL.readFile request
      BL.writeFile (resultPath request) (result <> "\n")

check :: FilePath -> IO ()
check dir = do
  presets <- readPresets dir
  requests <- requestFiles dir
  failures <- filterM (fmap not . matches presets) requests
  unless (null failures) $ do
    mapM_ (\f -> putStrLn ("differs or missing: " <> resultPath f)) failures
    exitFailure
  putStrLn ("checked " <> show (length requests) <> " results")
  where
    matches presets request = do
      exists <- doesFileExist (resultPath request)
      if not exists
        then pure False
        else do
          expected <- decode <$> BL.readFile (resultPath request) :: IO (Maybe Value)
          actual <- decode . evaluateJson presets <$> BL.readFile request
          pure (expected /= Nothing && expected == actual)

-- | Every DIR/presets/*.json, sorted by file name, as one JSON array.
readPresets :: FilePath -> IO BL.ByteString
readPresets dir = do
  let folder = dir </> "presets"
  names <- sort . filter ((== ".json") . takeExtension) <$> listDirectory folder
  bodies <- forM names (BL.readFile . (folder </>))
  pure ("[" <> mconcat (intersperse "," bodies) <> "]")

requestFiles :: FilePath -> IO [FilePath]
requestFiles dir = do
  let folder = dir </> "examples"
  names <- sort . filter (requestSuffix `isSuffixOf`) <$> listDirectory folder
  pure (map (folder </>) names)

-- | Typed, so OverloadedStrings knows this text is a String.
requestSuffix :: String
requestSuffix = ".request.json"

-- | NAME.request.json becomes NAME.result.json.
resultPath :: FilePath -> FilePath
resultPath request = take (length request - length requestSuffix) request <> ".result.json"
