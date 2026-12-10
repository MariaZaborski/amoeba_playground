-- | The browser entry point: JavaScript calls `evaluate` with the presets and the request as JSON
-- text and gets the result as JSON text. Nothing else lives here (docs/setup-wasm.md).
module Main (main) where

import Amoeba.Api (evaluateJson)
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
evaluateJs presets request = pure (toJSString (T.unpack (decode (evaluateJson (encode presets) (encode request)))))
  where
    encode = BL.fromStrict . TE.encodeUtf8 . T.pack . fromJSString
    decode = TE.decodeUtf8With TE.lenientDecode . BL.toStrict
