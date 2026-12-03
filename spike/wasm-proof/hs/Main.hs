{-# LANGUAGE OverloadedStrings #-}
module Main (main) where

import qualified Data.Aeson as A
import qualified Data.Text as T
import qualified Data.Text.Lazy as TL
import qualified Data.Text.Lazy.Encoding as TLE
import GHC.Wasm.Prim (JSString (..), fromJSString, toJSString)

-- Not used: the module is a WASI reactor; JavaScript calls `evaluate`.
main :: IO ()
main = pure ()

foreign export javascript "evaluate sync"
  evaluateJs :: JSString -> JSString -> IO JSString

evaluateJs :: JSString -> JSString -> IO JSString
evaluateJs presets request = pure (toJSString (proof (fromJSString presets) (fromJSString request)))

proof :: String -> String -> String
proof presets request =
  case A.decode (TLE.encodeUtf8 (TL.pack request)) :: Maybe A.Value of
    Nothing -> "{\"ok\":false}"
    Just v ->
      TL.unpack . TLE.decodeUtf8 . A.encode $
        A.object ["ok" A..= True, "echo" A..= v, "presetsLength" A..= length presets, "note" A..= T.pack "from Haskell"]
