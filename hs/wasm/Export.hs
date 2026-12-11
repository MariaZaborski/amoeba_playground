-- | The browser's GIF and APNG writer, a module of its own that the page loads only when someone exports one
-- of those formats. One export at a time: `exportBegin` with the options as JSON, `exportSample` for the frames
-- the palette is built from, then `exportFrame` per frame and `exportFinish`. Pixels and results pass through
-- this module's memory: the page asks for a buffer with `exportAlloc`, writes RGBA into it, and after a call
-- that returns a length it copies the result out with `exportTake`. Every export is total: failures come back
-- as a negative length or False, with the reason from `exportError`.
module Main (main) where

import Amoeba.Export.Encoder (Session, addFrame, addSample, finish, newSession, parseOptions)
import Control.Exception (SomeException, evaluate, try)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.IORef (IORef, newIORef, readIORef, writeIORef)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Data.Word (Word8)
import Foreign.Marshal.Alloc (free, mallocBytes)
import Foreign.Marshal.Utils (copyBytes)
import Foreign.Ptr (Ptr, castPtr)
import GHC.Wasm.Prim (JSString (..), fromJSString, toJSString)
import System.IO.Unsafe (unsafePerformIO)

main :: IO ()
main = pure ()

data State = State
  { stSession :: Maybe Session
  , stOutput :: B.ByteString
  , stError :: String
  }

state :: IORef State
state = unsafePerformIO (newIORef (State Nothing B.empty ""))
{-# NOINLINE state #-}

foreign export javascript "exportAlloc sync" exportAlloc :: Int -> IO (Ptr Word8)
foreign export javascript "exportFree sync" exportFree :: Ptr Word8 -> IO ()
foreign export javascript "exportBegin sync" exportBegin :: JSString -> IO Bool
foreign export javascript "exportSample sync" exportSample :: Ptr Word8 -> Int -> IO Bool
foreign export javascript "exportFrame sync" exportFrame :: Ptr Word8 -> Int -> Double -> IO Int
foreign export javascript "exportFinish sync" exportFinish :: IO Int
foreign export javascript "exportTake sync" exportTake :: Ptr Word8 -> IO ()
foreign export javascript "exportError sync" exportError :: IO JSString

exportAlloc :: Int -> IO (Ptr Word8)
exportAlloc = mallocBytes

exportFree :: Ptr Word8 -> IO ()
exportFree = free

failWith :: String -> IO ()
failWith e = readIORef state >>= \s -> writeIORef state s {stError = e, stSession = Nothing}

guarded :: a -> IO a -> IO a
guarded bad act = do
  r <- try (act >>= evaluate)
  case r of
    Right v -> pure v
    Left e -> failWith (show (e :: SomeException)) >> pure bad

exportBegin :: JSString -> IO Bool
exportBegin options = guarded False $
  case parseOptions (BL.fromStrict (TE.encodeUtf8 (T.pack (fromJSString options)))) of
    Left e -> failWith e >> pure False
    Right o -> writeIORef state (State (Just (newSession o)) B.empty "") >> pure True

bytesAt :: Ptr Word8 -> Int -> IO B.ByteString
bytesAt p n = B.packCStringLen (castPtr p, n)

exportSample :: Ptr Word8 -> Int -> IO Bool
exportSample p n = guarded False $ do
  st <- readIORef state
  case stSession st of
    Nothing -> pure False
    Just s -> do
      bytes <- bytesAt p n
      let s' = addSample s bytes
      s' `seq` writeIORef state st {stSession = Just s'}
      pure True

exportFrame :: Ptr Word8 -> Int -> Double -> IO Int
exportFrame p n durationUs = guarded (-1) $ do
  st <- readIORef state
  case stSession st of
    Nothing -> pure (-1)
    Just s -> do
      bytes <- bytesAt p n
      r <- addFrame s (round durationUs) bytes
      case r of
        Left e -> failWith e >> pure (-1)
        Right (s', out) -> do
          writeIORef state st {stSession = Just s', stOutput = out}
          pure (B.length out)

exportFinish :: IO Int
exportFinish = guarded (-1) $ do
  st <- readIORef state
  case finish <$> stSession st of
    Just (Right out) -> writeIORef state (State Nothing out "") >> pure (B.length out)
    Just (Left e) -> failWith e >> pure (-1)
    Nothing -> pure (-1)

exportTake :: Ptr Word8 -> IO ()
exportTake p = do
  out <- stOutput <$> readIORef state
  BU.unsafeUseAsCStringLen out $ \(src, n) -> copyBytes p (castPtr src) n

exportError :: IO JSString
exportError = toJSString . stError <$> readIORef state
