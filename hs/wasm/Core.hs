-- | The browser entry point: JavaScript calls `evaluate` with the presets and the request as JSON
-- text and gets the result as JSON text, and `readLink` with the presets, the timing and a preset
-- link to get the link fitted to that timing, and `risoFrames` with a riso request. Nothing else lives here (docs/setup-wasm.md).
module Main (main) where

import Amoeba.Api (evaluateJson, readLinkJson, risoFramesJson)
import qualified Data.ByteString.Lazy as BL
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import qualified Data.Text.Encoding.Error as TE
import GHC.Wasm.Prim (JSString (..), fromJSString, toJSString)

-- Not used: the module is a WASI reactor and JavaScript calls `evaluate`.
main :: IO ()
main = pure ()

-- Synchronous, so a Haskell exception could not reach JavaScript: `evaluateJson` is total.
foreign export javascript "evaluate sync"
  evaluateJs :: JSString -> JSString -> IO JSString

evaluateJs :: JSString -> JSString -> IO JSString
evaluateJs presets request = pure (toText (evaluateJson (fromText presets) (fromText request)))

-- Synchronous and total too.
foreign export javascript "readLink sync"
  readLinkJs :: JSString -> JSString -> JSString -> IO JSString

readLinkJs :: JSString -> JSString -> JSString -> IO JSString
readLinkJs presets timing link = pure (toText (readLinkJson (fromText presets) (fromText timing) (fromText link)))

-- Synchronous and total too.
foreign export javascript "risoFrames sync"
  risoFramesJs :: JSString -> IO JSString

risoFramesJs :: JSString -> IO JSString
risoFramesJs request = pure (toText (risoFramesJson (fromText request)))

fromText :: JSString -> BL.ByteString
fromText = BL.fromStrict . TE.encodeUtf8 . T.pack . fromJSString

toText :: BL.ByteString -> JSString
toText = toJSString . T.unpack . TE.decodeUtf8With TE.lenientDecode . BL.toStrict
