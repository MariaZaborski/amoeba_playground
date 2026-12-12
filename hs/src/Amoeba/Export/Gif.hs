{-# LANGUAGE BangPatterns #-}

-- | GIF89a pieces: the header with one global palette and a loop-forever extension, one image per frame, and
-- the LZW coding of palette indices.
module Amoeba.Export.Gif
  ( paletteBits
  , gifHeader
  , gifFrame
  , gifTrailer
  , lzwEncode
  ) where

import Amoeba.Export.Quantize (Palette (..), blue, green, red)
import Control.Monad (when)
import Data.Bits (shiftL, shiftR, (.&.), (.|.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Char8 as BC
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32)
import Data.Word (Word16, Word32, Word64, Word8)
import Foreign.Marshal.Array (allocaArray, pokeArray)
import Foreign.Marshal.Utils (fillBytes)
import Foreign.Ptr (Ptr, castPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)
import System.IO.Unsafe (unsafeDupablePerformIO)

le16 :: Int -> [Word8]
le16 v = [fromIntegral (v .&. 0xff), fromIntegral ((v `shiftR` 8) .&. 0xff)]

-- | Bits per index: the global table holds 2^bits colors (at least 2).
paletteBits :: Palette -> Int
paletteBits p = 1 + length (takeWhile (\b -> 1 `shiftL` b < length (palColors p)) [1 .. 7 :: Int])

-- | Signature, screen, global palette and the NETSCAPE2.0 extension (loop forever).
gifHeader :: Int -> Int -> Palette -> B.ByteString
gifHeader w h p =
  B.concat
    [ BC.pack "GIF89a"
    , B.pack (le16 w ++ le16 h ++ [0xf0 .|. fromIntegral (bits - 1), 0, 0])
    , B.pack (concat [[fromIntegral (red c), fromIntegral (green c), fromIntegral (blue c)] | c <- colors])
    , B.pack [0x21, 0xff, 11]
    , BC.pack "NETSCAPE2.0"
    , B.pack [3, 1, 0, 0, 0]
    ]
  where
    bits = paletteBits p
    colors = take (1 `shiftL` bits) (palColors p ++ repeat 0)

-- | One image: control extension (disposal, delay in centiseconds, transparent index), descriptor for the
-- region (x, y, width, height), and the LZW data of its indices.
gifFrame :: Int -> Int -> Maybe Int -> Int -> (Int, Int, Int, Int) -> B.ByteString -> B.ByteString
gifFrame bits disposal transparent delay (x, y, w, h) indices =
  B.concat
    [ B.pack [0x21, 0xf9, 4, fromIntegral (disposal `shiftL` 2) .|. maybe 0 (const 1) transparent]
    , B.pack (le16 (min 65535 delay) ++ [maybe 0 fromIntegral transparent, 0])
    , B.pack ([0x2c] ++ le16 x ++ le16 y ++ le16 w ++ le16 h ++ [0])
    , B.singleton (fromIntegral minCode)
    , subBlocks (lzwEncode minCode indices)
    , B.singleton 0
    ]
  where
    minCode = max 2 bits

gifTrailer :: B.ByteString
gifTrailer = B.singleton 0x3b

subBlocks :: B.ByteString -> B.ByteString
subBlocks bs
  | B.null bs = B.empty
  | otherwise = let (a, b) = B.splitAt 255 bs in B.cons (fromIntegral (B.length a)) a <> subBlocks b

tableSize :: Int
tableSize = 8192

-- | Variable-width LZW as GIF uses it, with a clear code first and whenever the 4096-code table fills.
lzwEncode :: Int -> B.ByteString -> B.ByteString
lzwEncode minCode input = unsafeDupablePerformIO $ BU.unsafeUseAsCStringLen input $ \(srcC, n) ->
  BI.createUptoN (2 * n + 64) $ \dst ->
    allocaArray tableSize $ \keys ->
      allocaArray tableSize $ \vals ->
        allocaArray 3 $ \st -> do
          let src = castPtr srcC :: Ptr Word8
              clear = 1 `shiftL` minCode :: Int
              eoi = clear + 1
              reset = fillBytes (keys :: Ptr Int32) 0xff (tableSize * 4)
              slot key = fromIntegral (((fromIntegral key :: Word32) * 0x9E3779B1) `shiftR` 19) :: Int
              find key = probe (slot key)
                where
                  probe s = do
                    k <- peekElemOff keys s
                    if k == -1
                      then pure (Left s)
                      else
                        if fromIntegral k == key
                          then Right . fromIntegral <$> (peekElemOff vals s :: IO Word16)
                          else probe ((s + 1) .&. (tableSize - 1))
              emit code size = putCode dst st code size
              rd i = fromIntegral <$> (peekByteOff src i :: IO Word8) :: IO Int
              go !i !prefix !next !size
                | i >= n = emit prefix size >> emit eoi size
                | otherwise = do
                    c <- rd i
                    let key = (prefix `shiftL` 8) .|. c
                    found <- find key
                    case found of
                      Right code -> go (i + 1) code next size
                      Left s -> do
                        emit prefix size
                        if next == 4096
                          then do
                            emit clear size
                            reset
                            go (i + 1) c (eoi + 1) (minCode + 1)
                          else do
                            let size' = if next >= 1 `shiftL` size then size + 1 else size
                            pokeElemOff keys s (fromIntegral key)
                            pokeElemOff vals s (fromIntegral next :: Word16)
                            go (i + 1) c (next + 1) size'
          pokeArray st [0, 0, 0 :: Word64]
          reset
          emit clear (minCode + 1)
          if n == 0
            then emit eoi (minCode + 1)
            else do
              first <- rd 0
              go 1 first (eoi + 1) (minCode + 1)
          flushBits dst st
          fromIntegral <$> peekElemOff st 2

putCode :: Ptr Word8 -> Ptr Word64 -> Int -> Int -> IO ()
putCode dst st v k = do
  buf <- peekElemOff st 0
  cnt <- peekElemOff st 1
  pos <- fromIntegral <$> peekElemOff st 2
  let write !b !c !p
        | c >= 8 = pokeByteOff dst p (fromIntegral b :: Word8) >> write (b `shiftR` 8) (c - 8) (p + 1)
        | otherwise = pokeArray st [b, c, fromIntegral (p :: Int)]
  write (buf .|. (fromIntegral v `shiftL` fromIntegral cnt)) (cnt + fromIntegral k) pos

flushBits :: Ptr Word8 -> Ptr Word64 -> IO ()
flushBits dst st = do
  cnt <- peekElemOff st 1
  when (cnt > 0) $ do
    buf <- peekElemOff st 0
    pos <- fromIntegral <$> peekElemOff st 2
    pokeByteOff dst pos (fromIntegral buf :: Word8)
    pokeArray st [0, 0, fromIntegral (pos + 1)]
