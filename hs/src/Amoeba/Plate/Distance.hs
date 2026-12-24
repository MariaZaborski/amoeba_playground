{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | Exact Euclidean distances on a mask (Felzenszwalb and Huttenlocher; Meijster's integer form), and what the
-- plate needs from them: growing, shrinking and the signed distance.
module Amoeba.Plate.Distance
  ( Nearest
  , nearest
  , squaredDistance
  , nearestCell
  , grow
  , shrink
  , signedDistance
  ) where

import Amoeba.Plate.Grid (Field, Mask (..), makeField)
import Control.Monad (forM_)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32)
import Data.Word (Word8)
import Foreign.ForeignPtr (ForeignPtr, mallocForeignPtrArray, withForeignPtr)
import Foreign.Marshal.Array (allocaArray)
import Foreign.Ptr (Ptr)
import Foreign.Storable (peekElemOff, pokeElemOff)
import System.IO.Unsafe (unsafeDupablePerformIO, unsafePerformIO)

-- | For every cell, the nearest cell of a mask (by its index, -1 when the mask is empty) and the squared
-- distance to it, in cells.
data Nearest = Nearest !Int !(ForeignPtr Int32) !(ForeignPtr Int32)

squaredDistance :: Nearest -> Int -> Int -> Int
squaredDistance (Nearest w squares _) i j = fromIntegral (unsafeDupablePerformIO (withForeignPtr squares (`peekElemOff` (j * w + i))))

-- | The index of the set cell nearest to the cell with this index, -1 when the mask is empty.
nearestCell :: Nearest -> Int -> Int
nearestCell (Nearest _ _ cells) k = fromIntegral (unsafeDupablePerformIO (withForeignPtr cells (`peekElemOff` k)))

nearest :: Mask -> Nearest
nearest (Mask w h cells) = unsafePerformIO $ do
  squares <- mallocForeignPtrArray (w * h)
  indices <- mallocForeignPtrArray (w * h)
  withForeignPtr squares $ \d -> withForeignPtr indices $ \c -> do
    nearestInColumns w h cells c
    allocaArray w $ \vertex -> allocaArray w $ \start ->
      forM_ [0 .. h - 1] $ \j -> nearestInRow w j d c vertex start
  pure (Nearest w squares indices)

-- | Writes, for every cell, the row of the nearest set cell in its column, or -1. A tie takes the lower row.
nearestInColumns :: Int -> Int -> B.ByteString -> Ptr Int32 -> IO ()
nearestInColumns w h cells rows = do
  forM_ [0 .. h - 1] $ \j -> forM_ [0 .. w - 1] $ \i -> do
    let k = j * w + i
    if BU.unsafeIndex cells k /= 0
      then pokeElemOff rows k (fromIntegral j)
      else if j == 0 then pokeElemOff rows k (-1) else peekElemOff rows (k - w) >>= pokeElemOff rows k
  forM_ [h - 2, h - 3 .. 0] $ \j -> forM_ [0 .. w - 1] $ \i -> do
    let k = j * w + i
    below <- peekElemOff rows k
    above <- peekElemOff rows (k + w)
    let row = fromIntegral j
        away r = abs (r - row)
    if above >= 0 && (below < 0 || away above < away below) then pokeElemOff rows k above else pure ()

-- | Turns one row of 'nearestInColumns' into squared distances and cell indices, with the lower envelope of one
-- parabola per column. Everything is an integer below 2^31, so it is exact.
nearestInRow :: Int -> Int -> Ptr Int32 -> Ptr Int32 -> Ptr Int32 -> Ptr Int32 -> IO ()
nearestInRow w j squares cells vertex start = build 0 0 >>= fill
  where
    int :: Ptr Int32 -> Int -> IO Int
    int p k = fromIntegral <$> peekElemOff p k
    base = j * w
    height i = (\r -> (r - j) * (r - j)) <$> int cells (base + i)
    -- `n` parabolas so far; number q is the lowest from column start[q] on.
    build :: Int -> Int -> IO Int
    build !u !n
      | u >= w = pure n
      | otherwise = do
          row <- int cells (base + u)
          if row < 0 then build (u + 1) n else height u >>= \gu -> add u gu n >>= build (u + 1)
    add :: Int -> Int -> Int -> IO Int
    add !u !_ 0 = pokeElemOff vertex 0 (fromIntegral u) >> pokeElemOff start 0 0 >> pure 1
    add !u !gu !n = do
      i <- int vertex (n - 1)
      t <- int start (n - 1)
      gi <- height i
      if (t - i) * (t - i) + gi > (t - u) * (t - u) + gu
        then add u gu (n - 1)
        else do
          let from = 1 + (u * u - i * i + gu - gi) `div` (2 * (u - i))
          if from >= w
            then pure n
            else pokeElemOff vertex n (fromIntegral u) >> pokeElemOff start n (fromIntegral from) >> pure (n + 1)
    fill :: Int -> IO ()
    fill 0 = forM_ [0 .. w - 1] $ \u -> pokeElemOff squares (base + u) maxBound >> pokeElemOff cells (base + u) (-1)
    fill n = do
      -- Replace each vertex by the index of the cell it stands for, before `cells` is overwritten.
      forM_ [0 .. n - 1] $ \q -> do
        i <- int vertex q
        row <- int cells (base + i)
        pokeElemOff vertex q (fromIntegral (row * w + i))
      let go !u !q
            | u < 0 = pure ()
            | otherwise = do
                k <- int vertex q
                t <- int start q
                let (row, i) = k `quotRem` w
                pokeElemOff squares (base + u) (fromIntegral ((u - i) * (u - i) + (row - j) * (row - j)))
                pokeElemOff cells (base + u) (fromIntegral k)
                go (u - 1) (if u == t && q > 0 then q - 1 else q)
      go (w - 1) (n - 1)

-- | The cells within a distance, in cells, of the mask.
grow :: Double -> Mask -> Mask
grow r m = m {maskCells = nearCells r m 1 0}

-- | The mask without the cells within a distance, in cells, of its outside.
shrink :: Double -> Mask -> Mask
shrink r m = m {maskCells = nearCells r (outside m) 0 1}

outside :: Mask -> Mask
outside m = m {maskCells = B.map (1 -) (maskCells m)}

-- | One byte for every cell within a distance of the mask, another for the rest.
nearCells :: Double -> Mask -> Word8 -> Word8 -> B.ByteString
nearCells r m near far = BI.unsafeCreate (maskWidth m * maskHeight m) $ \p ->
  withForeignPtr squares $ \d -> forM_ [0 .. maskWidth m * maskHeight m - 1] $ \k -> do
    d2 <- peekElemOff d k
    pokeElemOff p k (if d2 <= limit then near else far)
  where
    Nearest _ squares _ = nearest m
    limit = floor (r * r) :: Int32

-- | Signed distance to the mask's edge, in cells, negative inside: from a cell's centre to the nearest centre on
-- the other side, less the half cell between that centre and the edge.
signedDistance :: Mask -> Field
signedDistance m = makeField (maskWidth m) (maskHeight m) $ \k ->
  if BU.unsafeIndex (maskCells m) k /= 0 then negate <$> away toOutside k else away toInside k
  where
    Nearest _ toInside _ = nearest m
    Nearest _ toOutside _ = nearest (outside m)
    away squares k = (\d2 -> sqrt (fromIntegral d2) - 0.5) <$> withForeignPtr squares (`peekElemOff` k)
