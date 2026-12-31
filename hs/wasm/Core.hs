-- | The browser entry point: JavaScript calls `evaluate` with the presets and the request as JSON
-- text and gets the result as JSON text, and `readLink` with the presets, the timing and a preset
-- link to get the link fitted to that timing, and `risoFrames` with a riso request. `cutPlate` also takes pixels:
-- the page writes them into a buffer from `coreAlloc`, and copies the plate's distance field out with `coreTake`.
-- `tachieMotion` is to `risoFrames` as `diffMask` and `swayWeights` are to `cutPlate`, for Living Tachie.
-- `celFrames` is to Anime Cel what `risoFrames` is to the riso tool.
-- `waterBarrier` is to Watercolor what `cutPlate` is to Acsta.
-- Nothing else lives here (docs/setup-wasm.md).
module Main (main) where

import Amoeba.Api (celFramesJson, cutPlateJson, diffMaskJson, evaluateJson, readLinkJson, risoFramesJson, swayWeightsJson, tachieMotionJson, waterBarrierJson)
import Control.Exception (SomeException, evaluate, try)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.IORef (IORef, newIORef, readIORef, writeIORef)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import qualified Data.Text.Encoding.Error as TE
import Data.Word (Word8)
import Foreign.Marshal.Alloc (free, mallocBytes)
import Foreign.Marshal.Utils (copyBytes)
import Foreign.Ptr (Ptr, castPtr)
import GHC.Wasm.Prim (JSString (..), fromJSString, toJSString)
import System.IO.Unsafe (unsafePerformIO)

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

-- Synchronous and total too.
foreign export javascript "tachieMotion sync"
  tachieMotionJs :: JSString -> IO JSString

tachieMotionJs :: JSString -> IO JSString
tachieMotionJs request = pure (toText (tachieMotionJson (fromText request)))

-- Synchronous and total too.
foreign export javascript "celFrames sync"
  celFramesJs :: JSString -> IO JSString

celFramesJs :: JSString -> IO JSString
celFramesJs request = pure (toText (celFramesJson (fromText request)))

foreign export javascript "coreAlloc sync" coreAlloc :: Int -> IO (Ptr Word8)
foreign export javascript "coreFree sync" coreFree :: Ptr Word8 -> IO ()
foreign export javascript "cutPlate sync" cutPlateJs :: JSString -> Ptr Word8 -> Int -> IO JSString
foreign export javascript "diffMask sync" diffMaskJs :: JSString -> Ptr Word8 -> Int -> IO JSString
foreign export javascript "swayWeights sync" swayWeightsJs :: JSString -> Ptr Word8 -> Int -> IO JSString
foreign export javascript "waterBarrier sync" waterBarrierJs :: JSString -> Ptr Word8 -> Int -> IO JSString
foreign export javascript "coreTake sync" coreTake :: Ptr Word8 -> IO ()

coreAlloc :: Int -> IO (Ptr Word8)
coreAlloc = mallocBytes

coreFree :: Ptr Word8 -> IO ()
coreFree = free

-- | The distance field of the last plate, the mask or the weights of the last portrait, or the walls of the last
-- lineart, until the page takes it.
field :: IORef B.ByteString
field = unsafePerformIO (newIORef B.empty)
{-# NOINLINE field #-}

-- | An empty text means that it failed for a reason of its own, such as running out of memory.
cutPlateJs :: JSString -> Ptr Word8 -> Int -> IO JSString
cutPlateJs = withPixels cutPlateJson

diffMaskJs :: JSString -> Ptr Word8 -> Int -> IO JSString
diffMaskJs = withPixels diffMaskJson

swayWeightsJs :: JSString -> Ptr Word8 -> Int -> IO JSString
swayWeightsJs = withPixels swayWeightsJson

waterBarrierJs :: JSString -> Ptr Word8 -> Int -> IO JSString
waterBarrierJs = withPixels waterBarrierJson

withPixels :: (BL.ByteString -> B.ByteString -> (BL.ByteString, B.ByteString)) -> JSString -> Ptr Word8 -> Int -> IO JSString
withPixels run request p n = do
  answer <- try $ do
    pixels <- B.packCStringLen (castPtr p, n)
    let (result, bytes) = run (fromText request) pixels
    B.length bytes `seq` writeIORef field bytes
    evaluate (toText result)
  case answer of
    Right text -> pure text
    Left e -> const (pure (toJSString "")) (e :: SomeException)

coreTake :: Ptr Word8 -> IO ()
coreTake p = do
  bytes <- readIORef field
  BU.unsafeUseAsCStringLen bytes $ \(from, n) -> copyBytes p (castPtr from) n
  writeIORef field B.empty

fromText :: JSString -> BL.ByteString
fromText = BL.fromStrict . TE.encodeUtf8 . T.pack . fromJSString

toText :: BL.ByteString -> JSString
toText = toJSString . T.unpack . TE.decodeUtf8With TE.lenientDecode . BL.toStrict
