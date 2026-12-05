-- | The stateless hash from contract/README.md ("hash32"). Every random value
-- in a timeline comes from here, so the same preset always gives the same frames.
module Amoeba.Hash
  ( hash32
  , unit
  , signed
  ) where

import Data.Bits (shiftR, xor)
import Data.Word (Word32)

-- | Hash of (seed, a, b, c). Word32 arithmetic wraps, as the contract requires.
hash32 :: Word32 -> Word32 -> Word32 -> Word32 -> Word32
hash32 seed a b c = finalize (foldl mix 0x811C9DC5 [seed, a, b, c])

mix :: Word32 -> Word32 -> Word32
mix h x = let h' = (h `xor` x) * 0x9E3779B1 in h' `xor` (h' `shiftR` 15)

finalize :: Word32 -> Word32
finalize h0 =
  let h1 = (h0 `xor` (h0 `shiftR` 16)) * 0x85EBCA6B
      h2 = (h1 `xor` (h1 `shiftR` 13)) * 0xC2B2AE35
  in h2 `xor` (h2 `shiftR` 16)

-- | A hash as a number in [0, 1).
unit :: Word32 -> Double
unit h = fromIntegral h / 4294967296

-- | A hash as a number in [-1, 1).
signed :: Word32 -> Double
signed h = unit h * 2 - 1
