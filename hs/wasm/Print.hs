-- | The maker of print kits for the browser, a module of its own that the page loads only when someone asks for
-- one ("Print kits" in contract/README.md). One kit at a time: `printPlan` with the job as JSON and a
-- small copy of the picture answers at once with the files' names and what to look at; `printBegin` takes the picture's own
-- pixels; `printNext` then makes the files piece by piece, so that the page can show progress and stop. Bytes pass
-- through this module's memory as in amoeba-export. Every export is total.
module Main (main) where

import Amoeba.Print.Kit (KitFile)
import Amoeba.Print.Session (Plan, bookAnswer, planAnswer, planError, planFiles, planJob)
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
  { stPlan :: Maybe Plan
  , stFiles :: [KitFile] -- ^ what is left to make
  , stPiece :: B.ByteString
  , stError :: String
  }

state :: IORef State
state = unsafePerformIO (newIORef (State Nothing [] B.empty ""))
{-# NOINLINE state #-}

foreign export javascript "printAlloc sync" printAlloc :: Int -> IO (Ptr Word8)
foreign export javascript "printFree sync" printFree :: Ptr Word8 -> IO ()
foreign export javascript "printSides sync" printSides :: JSString -> IO JSString
foreign export javascript "printPlan sync" printPlan :: JSString -> Ptr Word8 -> Int -> IO JSString
foreign export javascript "printBegin sync" printBegin :: Ptr Word8 -> Int -> IO Bool
foreign export javascript "printNext sync" printNext :: IO Int
foreign export javascript "printTake sync" printTake :: Ptr Word8 -> IO ()
foreign export javascript "printError sync" printError :: IO JSString

printAlloc :: Int -> IO (Ptr Word8)
printAlloc = mallocBytes

printFree :: Ptr Word8 -> IO ()
printFree = free

guarded :: a -> IO a -> IO a
guarded bad act = do
  r <- try (act >>= evaluate)
  case r of
    Right v -> pure v
    Left e -> writeIORef state (State Nothing [] B.empty (show (e :: SomeException))) >> pure bad

printPlan :: JSString -> Ptr Word8 -> Int -> IO JSString
printPlan job p n = do
  alpha <- B.packCStringLen (castPtr p, n)
  let made = planJob (BL.fromStrict (TE.encodeUtf8 (T.pack (fromJSString job)))) alpha
  writeIORef state (State (either (const Nothing) Just made) [] B.empty "")
  pure (toJSString (T.unpack (TE.decodeUtf8 (BL.toStrict (either planError planAnswer made)))))

printSides :: JSString -> IO JSString
printSides book = pure (toJSString (T.unpack (TE.decodeUtf8 (BL.toStrict (bookAnswer (BL.fromStrict (TE.encodeUtf8 (T.pack (fromJSString book)))))))))

-- | Takes the pixels for the last plan. False when there is none, or they are not as many as it said.
printBegin :: Ptr Word8 -> Int -> IO Bool
printBegin p n = guarded False $ do
  st <- readIORef state
  rgba <- B.packCStringLen (castPtr p, n)
  case stPlan st >>= (`planFiles` rgba) of
    Nothing -> pure False
    Just files -> writeIORef state st {stPlan = Nothing, stFiles = files} >> pure True

-- | Makes the next piece of the current file and gives its length; -1 at the end of each file, -2 on a failure.
printNext :: IO Int
printNext = guarded (-2) $ do
  st <- readIORef state
  case stFiles st of
    (name, piece : rest) : files -> do
      n <- evaluate (B.length piece)
      writeIORef state st {stFiles = (name, rest) : files, stPiece = piece}
      pure n
    (_, []) : files -> writeIORef state st {stFiles = files, stPiece = B.empty} >> pure (-1)
    [] -> pure (-2)

printTake :: Ptr Word8 -> IO ()
printTake p = do
  piece <- stPiece <$> readIORef state
  BU.unsafeUseAsCStringLen piece $ \(src, n) -> copyBytes p (castPtr src) n

printError :: IO JSString
printError = toJSString . stError <$> readIORef state
