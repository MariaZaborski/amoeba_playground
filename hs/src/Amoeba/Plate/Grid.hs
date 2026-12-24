{-# OPTIONS_GHC -O2 #-}
{-# LANGUAGE BangPatterns #-}

-- | The two grids the acrylic plate is made on: masks (cells in or out) and fields (a number per cell). Both are
-- flat memory, pure from outside, row by row from the bottom. The largest grid the contract allows has under
-- two million cells, so cell indices fit in wasm's 32-bit 'Int'.
module Amoeba.Plate.Grid
  ( -- * Masks
    Mask (..)
  , maskFromBytes
  , inMask
  , paint
  , fillGaps
  , Parts (..)
  , parts
  , partAt
    -- * Fields
  , Field (..)
  , makeField
  , mapField
  , fieldAt
  , blur
  , fieldBytes
  ) where

import Control.Monad (foldM, forM_, when)
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32)
import Foreign.ForeignPtr (ForeignPtr, mallocForeignPtrArray, withForeignPtr)
import Foreign.Marshal.Array (allocaArray)
import Foreign.Marshal.Utils (copyBytes, fillBytes)
import Foreign.Ptr (Ptr, castPtr)
import Foreign.Storable (peekElemOff, pokeElemOff)
import GHC.Float (double2Float)
import System.IO.Unsafe (unsafeDupablePerformIO, unsafePerformIO)

-- | One byte per cell: 1 in, 0 out.
data Mask = Mask
  { maskWidth :: !Int
  , maskHeight :: !Int
  , maskCells :: !B.ByteString
  }

-- | A mask from one byte per cell, any byte but 0 being in.
maskFromBytes :: Int -> Int -> B.ByteString -> Mask
maskFromBytes w h = Mask w h . B.map (min 1)

inMask :: Mask -> Int -> Int -> Bool
inMask m i j = BU.unsafeIndex (maskCells m) (j * maskWidth m + i) /= 0

-- | Adds the cells that pass the test, looking only at a box given by its first and last columns and rows.
paint :: (Int, Int) -> (Int, Int) -> (Int -> Int -> Bool) -> Mask -> Mask
paint (i0, i1) (j0, j1) test (Mask w h cells) = Mask w h $
  BI.unsafeCreate (w * h) $ \p -> do
    BU.unsafeUseAsCString cells $ \from -> copyBytes p (castPtr from) (w * h)
    forM_ [max 0 j0 .. min (h - 1) j1] $ \j ->
      forM_ [max 0 i0 .. min (w - 1) i1] $ \i ->
        when (test i j) $ pokeElemOff p (j * w + i) 1

-- | The mask split into its connected parts (4 neighbours), numbered from 1 in the order the scan meets them.
data Parts = Parts
  { partCount :: !Int
  , partLabels :: !(ForeignPtr Int32)
  }

partAt :: Parts -> Int -> Int
partAt ps k = fromIntegral (unsafeDupablePerformIO (withForeignPtr (partLabels ps) (`peekElemOff` k)))

parts :: Mask -> Parts
parts (Mask w h cells) = unsafePerformIO $ do
  labels <- mallocForeignPtrArray (w * h)
  n <- withForeignPtr labels $ \p -> do
    fillBytes p 0 (4 * w * h)
    allocaArray (w * h + 1) $ \stack ->
      foldM
        ( \n k -> do
            label <- peekElemOff p k
            if label /= 0 || BU.unsafeIndex cells k == 0
              then pure n
              else spread w h (\c -> BU.unsafeIndex cells c /= 0) p stack (fromIntegral (n + 1)) k >> pure (n + 1)
        )
        0
        [0 .. w * h - 1]
  pure (Parts n labels)

-- | Adds every cell that cannot be reached from the grid's first cell, which must be outside, through cells
-- outside (4 neighbours).
fillGaps :: Mask -> Mask
fillGaps (Mask w h cells) = unsafePerformIO $
  allocaArray (w * h) $ \p -> allocaArray (w * h + 1) $ \stack -> do
    fillBytes p 0 (4 * w * h)
    spread w h (\c -> BU.unsafeIndex cells c == 0) p stack 1 0
    Mask w h <$> BI.create (w * h) (\out -> forM_ [0 .. w * h - 1] $ \k -> do
      reached <- peekElemOff p k
      pokeElemOff out k (if reached == 0 then 1 else 0))

-- | Labels a cell and every cell connected to it that passes the test. A cell is labelled when it goes on the
-- stack, so each goes there once.
spread :: Int -> Int -> (Int -> Bool) -> Ptr Int32 -> Ptr Int32 -> Int32 -> Int -> IO ()
spread w h test labels stack label start = do
  pokeElemOff labels start label
  pokeElemOff stack 0 (fromIntegral start)
  go 1
  where
    go :: Int -> IO ()
    go 0 = pure ()
    go !n = do
      k <- fromIntegral <$> peekElemOff stack (n - 1)
      let i = k `rem` w
      a <- visit (i > 0) (k - 1) (n - 1)
      b <- visit (i < w - 1) (k + 1) a
      c <- visit (k >= w) (k - w) b
      d <- visit (k < w * (h - 1)) (k + w) c
      go d
    visit inside k n
      | inside && test k = do
          l <- peekElemOff labels k
          if l /= 0
            then pure n
            else do
              pokeElemOff labels k label
              pokeElemOff stack n (fromIntegral k)
              pure (n + 1)
      | otherwise = pure n
{-# INLINE spread #-}

data Field = Field
  { fieldWidth :: !Int
  , fieldHeight :: !Int
  , fieldValues :: !(ForeignPtr Double)
  }

-- | A field from the value of each cell, given by its index.
makeField :: Int -> Int -> (Int -> IO Double) -> Field
makeField w h value = unsafePerformIO $ do
  values <- mallocForeignPtrArray (w * h)
  withForeignPtr values $ \p -> forM_ [0 .. w * h - 1] $ \k -> value k >>= pokeElemOff p k
  pure (Field w h values)
{-# INLINE makeField #-}

-- | Changes every value, given its column and row.
mapField :: (Int -> Int -> Double -> Double) -> Field -> Field
mapField f (Field w h values) = makeField w h $ \k ->
  let (j, i) = k `quotRem` w in f i j <$> withForeignPtr values (`peekElemOff` k)
{-# INLINE mapField #-}

-- | The value of a cell; a cell past the border has the border's.
fieldAt :: Field -> Int -> Int -> Double
fieldAt (Field w h values) i j =
  unsafeDupablePerformIO (withForeignPtr values (`peekElemOff` (clamp h j * w + clamp w i)))
  where
    clamp n = max 0 . min (n - 1)

-- | A box blur of the given radius in cells, along rows and then columns. The border repeats.
blur :: Int -> Field -> Field
blur r field@(Field w h _) = down (across field)
  where
    across = pass h w (\line k -> line * w + k)
    down = pass w h (\line k -> k * w + line)
    width = fromIntegral (2 * r + 1) :: Double
    -- Each line sums afresh per cell: a running sum would carry rounding along the line.
    pass lineCount n at (Field _ _ from) = unsafePerformIO $ do
      to <- mallocForeignPtrArray (w * h)
      withForeignPtr from $ \f -> withForeignPtr to $ \t ->
        forM_ [0 .. lineCount - 1] $ \line -> forM_ [0 .. n - 1] $ \k -> do
          let add !s !d
                | d > r = pure s
                | otherwise = do
                    v <- peekElemOff f (at line (max 0 (min (n - 1) (k + d))))
                    add (s + v) (d + 1)
          s <- add 0 (negate r)
          pokeElemOff t (at line k) (s / width)
      pure (Field w h to)
    {-# INLINE pass #-}

-- | The values as 32-bit floats, little endian: the byte order of every machine this runs on.
fieldBytes :: Field -> B.ByteString
fieldBytes (Field w h values) = BI.unsafeCreate (4 * w * h) $ \p -> withForeignPtr values $ \from ->
  forM_ [0 .. w * h - 1] $ \k -> peekElemOff from k >>= pokeElemOff (castPtr p) k . double2Float
