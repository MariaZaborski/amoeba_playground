{-# LANGUAGE BangPatterns #-}

-- | The two checksums the export formats need: CRC-32 for PNG chunks and Adler-32 for zlib streams.
module Amoeba.Export.Crc
  ( crc32
  , crc32Update
  , adler32
  , adler32Update
  ) where

import Data.Bits (complement, shiftR, xor, (.&.), (.|.), shiftL)
import qualified Data.ByteString as B
import qualified Data.ByteString.Unsafe as BU
import Data.Word (Word32, Word8)
import Foreign.ForeignPtr (ForeignPtr, mallocForeignPtrArray, withForeignPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeElemOff)
import System.IO.Unsafe (unsafeDupablePerformIO, unsafePerformIO)

-- | CRC-32 (the PNG / zlib polynomial) of the bytes.
crc32 :: B.ByteString -> Word32
crc32 = crc32Update 0

-- | Continues a CRC: @crc32Update (crc32 a) b == crc32 (a <> b)@.
crc32Update :: Word32 -> B.ByteString -> Word32
crc32Update crc bytes = unsafeDupablePerformIO $
  withForeignPtr crcTable $ \table -> BU.unsafeUseAsCStringLen bytes $ \(p, n) ->
    let go !i !c
          | i >= n = pure (complement c)
          | otherwise = do
              b <- peekByteOff p i :: IO Word8
              e <- peekElemOff table (fromIntegral ((c `xor` fromIntegral b) .&. 0xff))
              go (i + 1) (e `xor` (c `shiftR` 8))
     in go 0 (complement crc)

crcTable :: ForeignPtr Word32
crcTable = unsafePerformIO $ do
  table <- mallocForeignPtrArray 256
  withForeignPtr table $ \p -> mapM_ (\n -> pokeElemOff p n (entry (fromIntegral n))) [0 .. 255]
  pure table
  where
    entry c0 = iterate step c0 !! 8
    step c = if c .&. 1 /= 0 then 0xEDB88320 `xor` (c `shiftR` 1) else c `shiftR` 1
{-# NOINLINE crcTable #-}

-- | Adler-32 of the bytes, as zlib puts at the end of a stream.
adler32 :: B.ByteString -> Word32
adler32 = adler32Update 1

-- | Continues an Adler-32: @adler32Update (adler32 a) b == adler32 (a <> b)@.
adler32Update :: Word32 -> B.ByteString -> Word32
adler32Update sums bytes = unsafeDupablePerformIO $ BU.unsafeUseAsCStringLen bytes $ \(p, n) ->
  let -- Sums stay below 2^32 for 5552 bytes between reductions (the zlib bound).
      go !i !a !b
        | i >= n = pure ((b `shiftL` 16) .|. a)
        | otherwise = do
            let end = min n (i + 5552)
            (a', b') <- run i end a b
            go end (a' `mod` 65521) (b' `mod` 65521)
      run !i !end !a !b
        | i >= end = pure (a, b)
        | otherwise = do
            x <- peekByteOff p i :: IO Word8
            let a' = a + fromIntegral x
            run (i + 1) end a' (b + a')
   in go 0 (sums .&. 0xffff) (sums `shiftR` 16)
