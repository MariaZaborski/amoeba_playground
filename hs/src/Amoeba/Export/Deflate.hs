{-# LANGUAGE BangPatterns #-}

-- | Deflate (RFC 1951) and its zlib wrapper (RFC 1950), for PNG and APNG. LZ77 over a 32 KB window with hash
-- chains, then per block either dynamic Huffman codes or stored bytes, whichever is smaller. Written here
-- because the project adds no packages; it is deterministic: the same bytes always give the same stream.
module Amoeba.Export.Deflate
  ( zlibCompress
  , zlibCompressSmall
  , zlibParts
  , deflateRaw
  , deflateSmall
  , huffmanLengths
  , canonicalCodes
  , runLengths
  ) where

import Amoeba.Export.Crc (adler32, adler32Update)
import Control.Monad (forM_, when)
import Data.Bits (complement, countTrailingZeros, shiftL, shiftR, xor, (.&.), (.|.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Internal as BI
import qualified Data.ByteString.Unsafe as BU
import Data.Int (Int32)
import qualified Data.Map.Strict as M
import Data.Word (Word32, Word64, Word8)
import Foreign.Marshal.Array (allocaArray, peekArray, pokeArray)
import Foreign.Marshal.Utils (copyBytes, fillBytes)
import Foreign.Ptr (Ptr, castPtr, plusPtr)
import Foreign.Storable (peekByteOff, peekElemOff, pokeByteOff, pokeElemOff)
import System.IO.Unsafe (unsafeDupablePerformIO)

-- | A zlib stream: header, deflate data, Adler-32.
zlibCompress :: B.ByteString -> B.ByteString
zlibCompress input = B.concat [B.pack [0x78, 0x01], deflateRaw input, be32 (adler32 input)]

-- | The same with 'deflateSmall'.
zlibCompressSmall :: B.ByteString -> B.ByteString
zlibCompressSmall input = B.concat [B.pack [0x78, 0xda], deflateSmall input, be32 (adler32 input)]

-- | A zlib stream made piece by piece, for files too large to hold: compressing the pieces costs a little size, as
-- no match reaches back into the piece before. Lazy: each piece is compressed when its output is asked for.
zlibParts :: [B.ByteString] -> [B.ByteString]
zlibParts pieces = B.pack [0x78, 0x01] : go 1 pieces
  where
    go sums [] = [B.pack [0x03, 0x00], be32 sums] -- an empty last block
    go sums (p : ps) = deflatePiece p : let sums' = adler32Update sums p in sums' `seq` go sums' ps

be32 :: Word32 -> B.ByteString
be32 w = B.pack [fromIntegral (w `shiftR` s) | s <- [24, 16, 8, 0]]

windowSize, hashSize, maxChain, niceLength, blockSymbols :: Int
windowSize = 32768
hashSize = 32768
maxChain = 16
niceLength = 128
blockSymbols = 32768

-- | Raw deflate data, ending with a final block.
deflateRaw :: B.ByteString -> B.ByteString
deflateRaw = deflateWith True

-- | Deflate data that ends on a whole byte and leaves the stream open for more (zlib's "sync flush").
deflatePiece :: B.ByteString -> B.ByteString
deflatePiece = deflateWith False

deflateWith :: Bool -> B.ByteString -> B.ByteString
deflateWith ends input = unsafeDupablePerformIO $ BU.unsafeUseAsCStringLen input $ \(srcC, n) -> do
  let src = castPtr srcC :: Ptr Word8
      -- Every block is at most its stored form: 5 bytes per stored piece of up to 65535 bytes, plus the bytes.
      capacity = n + 5 * (2 * (n `div` 32768) + 4) + 16
  BI.createUptoN capacity $ \dst ->
    allocaArray hashSize $ \heads ->
      allocaArray windowSize $ \prev ->
        allocaArray blockSymbols $ \syms ->
          allocaArray 3 $ \st -> do
            fillBytes (heads :: Ptr Int32) 0xff (hashSize * 4)
            fillBytes (prev :: Ptr Int32) 0xff (windowSize * 4)
            pokeArray st [0, 0, 0 :: Word64]
            compress ends src n dst heads prev syms st
            if ends
              then alignOut dst st >> fromIntegral <$> peekElemOff st 2
              else do
                -- An empty stored block: its header, then its length and the length's complement on whole bytes.
                putBits dst st 0 3
                alignOut dst st
                pos <- fromIntegral <$> peekElemOff st 2
                forM_ (zip [pos ..] [0, 0, 0xff, 0xff]) $ \(at, b) -> pokeByteOff dst at (b :: Word8)
                pure (pos + 4)

byteAt :: Ptr Word8 -> Int -> IO Int
byteAt src i = fromIntegral <$> (peekByteOff src i :: IO Word8)
{-# INLINE byteAt #-}

-- | The hash of the three bytes at a place. Wide reads are little-endian on every target (x86, ARM, wasm), so the
-- output is the same everywhere.
hashAt :: Ptr Word8 -> Int -> Int -> IO Int
hashAt src n i = do
  w <-
    if i + 3 < n
      then peekByteOff src i :: IO Word32
      else do
        b0 <- byteAt src i
        b1 <- byteAt src (i + 1)
        b2 <- byteAt src (i + 2)
        pure (fromIntegral (b0 .|. (b1 `shiftL` 8) .|. (b2 `shiftL` 16)))
  pure (fromIntegral (((w .&. 0xffffff) * 2654435761) `shiftR` 17))
{-# INLINE hashAt #-}

-- | Puts a place at the head of its hash's chain.
remember :: Ptr Int32 -> Ptr Int32 -> Int -> Int -> IO ()
remember heads prev i h = do
  old <- peekElemOff heads h
  pokeElemOff prev (i .&. (windowSize - 1)) old
  pokeElemOff heads h (fromIntegral i)
{-# INLINE remember #-}

-- | How many bytes at two places agree, up to a limit.
agreement :: Ptr Word8 -> Int -> Int -> Int -> IO Int
agreement src a b limit = loop 0
  where
    loop k
      | k + 8 <= limit = do
          x <- peekByteOff src (a + k) :: IO Word64
          y <- peekByteOff src (b + k) :: IO Word64
          if x == y then loop (k + 8) else pure (k + countTrailingZeros (x `xor` y) `div` 8)
      | k >= limit = pure k
      | otherwise = do
          x <- byteAt src (a + k)
          y <- byteAt src (b + k)
          if x == y then loop (k + 1) else pure k
{-# INLINE agreement #-}

-- Symbols: a literal byte as itself; a match as 0x80000000 .|. length << 16 .|. distance.
compress :: Bool -> Ptr Word8 -> Int -> Ptr Word8 -> Ptr Int32 -> Ptr Int32 -> Ptr Word32 -> Ptr Word64 -> IO ()
compress ends src n dst heads prev syms st = go 0 0 0
  where
    rd = byteAt src
    hashOf = hashAt src n
    insertAt = remember heads prev
    insert i = when (i + 2 < n) $ hashOf i >>= insertAt i
    matchLength = agreement src
    findMatch :: Int -> Int -> IO Int
    findMatch i h = do
      first <- peekElemOff heads h
      let limit = min 258 (n - i)
          -- The best length and distance, packed as length * 65536 + distance.
          loop :: Int -> Int -> Int -> Int -> IO Int
          loop chain cand bestL bestD
            | chain <= 0 || cand < 0 || cand >= i || i - cand > windowSize = pure (bestL * 65536 + bestD)
            | otherwise = do
                -- A longer match must at least agree one byte past the best so far.
                worth <- if bestL > 0 && bestL < limit then (==) <$> rd (cand + bestL) <*> rd (i + bestL) else pure True
                l <- if worth then matchLength cand i limit else pure 0
                let better = l > bestL
                    bl = if better then l else bestL
                    bd = if better then i - cand else bestD
                if bl >= min limit niceLength
                  then pure (bl * 65536 + bd)
                  else do
                    next <- peekElemOff prev (cand .&. (windowSize - 1))
                    loop (chain - 1) (fromIntegral next) bl bd
      loop maxChain (fromIntegral first) 0 0
    go !i !count !blockStart
      | i >= n = emitBlock src dst syms st count blockStart n ends
      | count >= blockSymbols = emitBlock src dst syms st count blockStart i False >> go i 0 i
      | otherwise = do
          found <-
            if i + 2 < n
              then do
                h <- hashOf i
                m <- findMatch i h
                insertAt i h
                pure m
              else pure 0
          let len = found `shiftR` 16
              dist = found .&. 0xffff
          if len >= 3
            then do
              pokeElemOff syms count (0x80000000 .|. (fromIntegral len `shiftL` 16) .|. fromIntegral dist)
              forM_ [i + 1 .. i + len - 1] insert
              go (i + len) (count + 1) blockStart
            else do
              b <- rd i
              pokeElemOff syms count (fromIntegral b)
              go (i + 1) (count + 1) blockStart

-- | Raw deflate data that is smaller, and takes several times as long. For every block it lists the matches at each
-- place, and then looks for the cheapest way through them: first by a guess of what each symbol costs, then twice more
-- by what the symbols of the last way would cost (as Zopfli does).
deflateSmall :: B.ByteString -> B.ByteString
deflateSmall input = unsafeDupablePerformIO $ BU.unsafeUseAsCStringLen input $ \(srcC, n) -> do
  let src = castPtr srcC :: Ptr Word8
      size = min n smallBlock
  BI.createUptoN (n + 5 * (2 * (n `div` 32768) + 4) + 16) $ \dst ->
    allocaArray hashSize $ \heads -> allocaArray windowSize $ \prev -> allocaArray 3 $ \st ->
      allocaArray (size + 1) $ \syms -> allocaArray (size + 1) $ \firsts -> allocaArray ((size + 1) * listed) $ \matches ->
        allocaArray (size + 1) $ \cost -> allocaArray (size + 1) $ \from -> allocaArray (256 + 259 + 30) $ \prices -> do
          fillBytes (heads :: Ptr Int32) 0xff (hashSize * 4)
          fillBytes (prev :: Ptr Int32) 0xff (windowSize * 4)
          pokeArray st [0, 0, 0 :: Word64]
          let block start = do
                let end = min n (start + smallBlock)
                listMatches src n start end heads prev firsts matches
                guessPrices src start end prices
                count <- cheapest src start end firsts matches prices cost from syms
                again <- repriced count syms prices >> cheapest src start end firsts matches prices cost from syms
                final <- repriced again syms prices >> cheapest src start end firsts matches prices cost from syms
                emitBlock src dst syms st final start end (end == n)
                when (end < n) (block end)
          block 0
          alignOut dst st
          fromIntegral <$> peekElemOff st 2

-- | Bytes in a block, how far a chain is followed and how many matches are kept for one place.
smallBlock, smallChain, listed :: Int
smallBlock = 49152
smallChain = 200
listed = 12

-- | For each place of a block, its matches from the nearest and shortest to the farthest and longest, packed as in a
-- symbol. `firsts` has where each place's list starts.
listMatches :: Ptr Word8 -> Int -> Int -> Int -> Ptr Int32 -> Ptr Int32 -> Ptr Int32 -> Ptr Word32 -> IO ()
listMatches src n start end heads prev firsts matches = go start 0
  where
    go !i !at = do
      pokeElemOff firsts (i - start) (fromIntegral at)
      when (i < end) $
        if i + 2 >= n
          then go (i + 1) at
          else do
            h <- hashAt src n i
            first <- peekElemOff heads h
            -- A match may not reach over the block's end, where the next block's codes start.
            next <- follow i (min 258 (end - i)) smallChain (fromIntegral first) 2 at at
            remember heads prev i h
            go (i + 1) next
    follow :: Int -> Int -> Int -> Int -> Int -> Int -> Int -> IO Int
    follow !i !limit !chain !cand !best !begin !at
      | chain <= 0 || cand < 0 || i - cand > windowSize || best >= limit = pure at
      | otherwise = do
          worth <- (==) <$> byteAt src (cand + best) <*> byteAt src (i + best)
          l <- if worth then agreement src cand i limit else pure 0
          next <- fromIntegral <$> peekElemOff prev (cand .&. (windowSize - 1))
          if l > best
            then do
              let slot = min at (begin + listed - 1) -- a full list keeps the longest
              pokeElemOff matches slot ((fromIntegral l `shiftL` 16) .|. fromIntegral (i - cand))
              follow i limit (chain - 1) next l begin (slot + 1)
            else follow i limit (chain - 1) next best begin at

-- Prices are in 1/256 bit: 256 for the literals, then one for each match length from 0 to 258, then 30 for the
-- distance codes, extra bits included.
guessPrices :: Ptr Word8 -> Int -> Int -> Ptr Int32 -> IO ()
guessPrices src start end prices = do
  literals <- allocaArray 256 $ \counts -> do
    pokeArray (counts :: Ptr Int) (replicate 256 0)
    forM_ [start .. end - 1] $ \i -> byteAt src i >>= \b -> peekElemOff counts b >>= pokeElemOff counts b . (+ 1)
    peekArray 256 counts
  setPrices prices literals (replicate 29 (max 1 ((end - start) `div` 60))) (replicate 30 1)

repriced :: Int -> Ptr Word32 -> Ptr Int32 -> IO ()
repriced count syms prices = do
  (litF, distF) <- frequencies syms count
  setPrices prices litF (drop 257 litF) distF

setPrices :: Ptr Int32 -> [Int] -> [Int] -> [Int] -> IO ()
setPrices prices literals lengths distances = do
  let total = sum (take 256 literals) + sum lengths + 1
      price sums f = round (256 * logBase 2 (fromIntegral (max 1 sums) / (if f > 0 then fromIntegral f else 0.5)) :: Double) :: Int
      lengthPrices = zipWith (\f e -> price total f + 256 * e) lengths lenExtra
  pokeArray prices (map (fromIntegral . price total) (take 256 literals))
  forM_ [3 .. 258] $ \l -> pokeElemOff prices (256 + l) (fromIntegral (lengthPrices !! lenCode l))
  forM_ (zip3 [0 ..] distances distExtra) $ \(d, f, e) -> pokeElemOff prices (256 + 259 + d) (fromIntegral (price (sum distances) f + 256 * e))

-- | Writes the cheapest symbols for a block and gives how many they are.
cheapest :: Ptr Word8 -> Int -> Int -> Ptr Int32 -> Ptr Word32 -> Ptr Int32 -> Ptr Int32 -> Ptr Word32 -> Ptr Word32 -> IO Int
cheapest src start end firsts matches prices cost from syms = do
  forM_ [1 .. size] $ \k -> pokeElemOff cost k (maxBound :: Int32)
  pokeElemOff cost 0 0
  forward 0
  count <- steps size 0
  backward size count
  pure count
  where
    size = end - start
    reach k total step = do
      old <- peekElemOff cost k
      when (total < old) $ pokeElemOff cost k total >> pokeElemOff from k step
    forward !k = when (k < size) $ do
      here <- peekElemOff cost k
      b <- byteAt src (start + k)
      literal <- peekElemOff prices b
      reach (k + 1) (here + literal) (fromIntegral b)
      a <- peekElemOff firsts k
      z <- peekElemOff firsts (k + 1)
      lists k here (fromIntegral a) (fromIntegral z) 3
      forward (k + 1)
    lists !k !here !a !z !shortest = when (a < z) $ do
      m <- peekElemOff matches a
      let longest = fromIntegral (m `shiftR` 16) :: Int
          dist = m .&. 0xffff
      far <- peekElemOff prices (256 + 259 + distCode (fromIntegral dist))
      let try !l = when (l <= longest) $ do
            p <- peekElemOff prices (256 + l)
            reach (k + l) (here + far + p) (0x80000000 .|. (fromIntegral l `shiftL` 16) .|. dist)
            try (l + 1)
      try shortest
      lists k here (a + 1) z (longest + 1)
    width w = if w < 0x80000000 then 1 else fromIntegral ((w `shiftR` 16) .&. 0x1ff) :: Int
    steps !k !count = if k <= 0 then pure count else peekElemOff from k >>= \w -> steps (k - width w) (count + 1 :: Int)
    backward !k !i = when (k > 0) $ do
      w <- peekElemOff from k
      pokeElemOff syms (i - 1) w
      backward (k - width w) (i - 1)

lenBase, lenExtra, distBase, distExtra :: [Int]
lenBase = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
lenExtra = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
distBase = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
distExtra = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]

-- Lookup tables as bytes, so the inner loop indexes them without lists.
lenCodeTable, distCodeTable, lenExtraTable, lenBaseTable, distExtraTable, distBaseTable :: B.ByteString
lenCodeTable = B.pack [fromIntegral (length (takeWhile (<= l) lenBase) - 1) | l <- [0 .. 258 :: Int]]
distCodeTable = B.pack [fromIntegral (codeOf (if j < 256 then j + 1 else ((j - 256) `shiftL` 7) + 1)) | j <- [0 .. 511 :: Int]]
  where
    codeOf d = length (takeWhile (<= d) distBase) - 1
lenExtraTable = B.pack (map fromIntegral lenExtra)
lenBaseTable = B.pack [fromIntegral (b - 3) | b <- lenBase]
distExtraTable = B.pack (map fromIntegral distExtra)
distBaseTable = B.pack (concat [[fromIntegral b, fromIntegral (b `shiftR` 8)] | b <- distBase])

at8 :: B.ByteString -> Int -> Int
at8 t i = fromIntegral (BU.unsafeIndex t i)

lenCode :: Int -> Int
lenCode l = at8 lenCodeTable l

distCode :: Int -> Int
distCode d = at8 distCodeTable (if d <= 256 then d - 1 else 256 + ((d - 1) `shiftR` 7))

distBaseOf :: Int -> Int
distBaseOf c = at8 distBaseTable (2 * c) .|. (at8 distBaseTable (2 * c + 1) `shiftL` 8)

-- | How often the symbols of a block use each literal or length code, the block's end included, and distance code.
frequencies :: Ptr Word32 -> Int -> IO ([Int], [Int])
frequencies syms count = allocaArray 286 $ \lf -> allocaArray 30 $ \df -> do
  -- Int is 4 bytes on wasm32 and 8 natively: zero the counters by element, never by an assumed size.
  pokeArray (lf :: Ptr Int) (replicate 286 0)
  pokeArray (df :: Ptr Int) (replicate 30 0)
  let bump p i = peekElemOff p i >>= pokeElemOff p i . (+ 1)
  forM_ [0 .. count - 1] $ \k -> do
    w <- peekElemOff syms k
    if w < 0x80000000
      then bump lf (fromIntegral w)
      else do
        bump lf (257 + lenCode (fromIntegral ((w `shiftR` 16) .&. 0x1ff)))
        bump df (distCode (fromIntegral (w .&. 0xffff)))
  bump lf 256
  (,) <$> peekArray 286 lf <*> peekArray 30 df

emitBlock :: Ptr Word8 -> Ptr Word8 -> Ptr Word32 -> Ptr Word64 -> Int -> Int -> Int -> Bool -> IO ()
emitBlock src dst syms st count start end final = do
  (litF, distF) <- frequencies syms count
  let litL = atLeastTwo (huffmanLengths 15 litF)
      distL = atLeastTwo (huffmanLengths 15 distF)
      hlit = max 257 (lastUsed litL + 1)
      hdist = max 1 (lastUsed distL + 1)
      rle = runLengths (take hlit litL ++ take hdist distL)
      clF = [length [() | (s, _, _) <- rle, s == c] | c <- [0 .. 18]]
      clL = atLeastTwo (huffmanLengths 7 clF)
      clOrdered = map (clL !!) [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
      hclen = max 4 (lastUsed clOrdered + 1)
      dynamicBits =
        3 + 14 + 3 * hclen
          + sum [clL !! s + e | (s, e, _) <- rle]
          + sum (zipWith (*) litF litL)
          + sum (zipWith (*) distF distL)
          + sum (zipWith (*) (drop 257 litF) lenExtra)
          + sum (zipWith (*) distF distExtra)
      storedBytes = end - start
      pieces = max 1 ((storedBytes + 65534) `div` 65535)
      storedBits = pieces * (3 + 7 + 32) + 8 * storedBytes
  if dynamicBits < storedBits
    then do
      putBits dst st (fromEnum final) 1
      putBits dst st 2 2
      putBits dst st (hlit - 257) 5
      putBits dst st (hdist - 1) 5
      putBits dst st (hclen - 4) 4
      forM_ (take hclen clOrdered) $ \l -> putBits dst st l 3
      let clCodes = reversedCodes clL
      forM_ rle $ \(s, e, v) -> do
        putBits dst st (clCodes !! s) (clL !! s)
        when (e > 0) $ putBits dst st v e
      allocaArray 286 $ \lc -> allocaArray 286 $ \ll -> allocaArray 30 $ \dc -> allocaArray 30 $ \dl -> do
        pokeArray lc (reversedCodes litL)
        pokeArray ll litL
        pokeArray dc (reversedCodes distL)
        pokeArray dl distL
        let code cs ls i = do
              c <- peekElemOff cs i
              l <- peekElemOff ls i
              putBits dst st c l
        forM_ [0 .. count - 1] $ \k -> do
          w <- peekElemOff syms k
          if w < 0x80000000
            then code lc ll (fromIntegral w)
            else do
              let len = fromIntegral ((w `shiftR` 16) .&. 0x1ff)
                  dist = fromIntegral (w .&. 0xffff)
                  c = lenCode len
                  d = distCode dist
                  le = at8 lenExtraTable c
                  de = at8 distExtraTable d
              code lc ll (257 + c)
              when (le > 0) $ putBits dst st (len - 3 - at8 lenBaseTable c) le
              code dc dl d
              when (de > 0) $ putBits dst st (dist - distBaseOf d) de
        code lc ll 256
    else forM_ [0 .. pieces - 1] $ \k -> do
      let off = start + k * 65535
          len = min 65535 (end - off)
      putBits dst st (if final && k == pieces - 1 then 1 else 0) 1
      putBits dst st 0 2
      alignOut dst st
      pos <- fromIntegral <$> peekElemOff st 2
      let le16 o v = pokeByteOff dst o (fromIntegral (v .&. 0xff) :: Word8) >> pokeByteOff dst (o + 1) (fromIntegral (v `shiftR` 8) :: Word8)
      le16 pos len
      le16 (pos + 2) (complement len .&. 0xffff)
      copyBytes (dst `plusPtr` (pos + 4)) (src `plusPtr` off) len
      pokeElemOff st 2 (fromIntegral (pos + 4 + len))

lastUsed :: [Int] -> Int
lastUsed ls = foldl' (\acc (i, l) -> if l > 0 then i else acc) (-1) (zip [0 ..] ls)

-- | A deflate code needs at least two codes to be complete: a lone used symbol gets a partner of length 1.
atLeastTwo :: [Int] -> [Int]
atLeastTwo ls = case length (filter (> 0) ls) of
  0 -> zipWith (\i l -> if i < (2 :: Int) then 1 else l) [0 ..] ls
  1 -> let free = length (takeWhile (> 0) ls) in zipWith (\i l -> if i == free then 1 else l) [0 ..] ls
  _ -> ls

-- | Huffman code lengths for the frequencies, none longer than the limit: while the tree is too deep, the
-- frequencies are halved (keeping every used symbol) and the tree is built again. Ties break by symbol order,
-- so the lengths are deterministic.
huffmanLengths :: Int -> [Int] -> [Int]
huffmanLengths limit freqs = case used of
  [] -> map (const 0) freqs
  [_] -> [if f > 0 then 1 else 0 | f <- freqs]
  _
    | maximum (M.elems depths) <= limit -> [M.findWithDefault 0 i depths | i <- [0 .. length freqs - 1]]
    | otherwise -> huffmanLengths limit [if f > 0 then max 1 (f `div` 2) else 0 | f <- freqs]
  where
    used = [(f, i) | (i, f) <- zip [0 :: Int ..] freqs, f > 0]
    queue0 = M.fromList [((f, i), Leaf i) | (f, i) <- used]
    depths = M.fromList (walk 0 (build (length freqs) queue0))
    build next q = case M.minViewWithKey q of
      Just (((fa, _), a), q1) -> case M.minViewWithKey q1 of
        Just (((fb, _), b), q2) -> build (next + 1) (M.insert (fa + fb, next) (Node a b) q2)
        Nothing -> a
      Nothing -> Leaf 0
    walk d (Leaf i) = [(i, max 1 d)]
    walk d (Node a b) = walk (d + 1) a ++ walk (d + 1) b

data Tree = Leaf Int | Node Tree Tree

-- | Canonical Huffman codes (RFC 1951, 3.2.2) for the lengths, most significant bit first.
canonicalCodes :: [Int] -> [Int]
canonicalCodes lens = reverse (snd (foldl' assign (firstCodes, []) lens))
  where
    maxLen = maximum (0 : lens)
    counts = M.fromListWith (+) [(l, 1 :: Int) | l <- lens, l > 0]
    firstCodes = M.fromList (zip [1 .. maxLen] (drop 1 (scanl (\c b -> (c + M.findWithDefault 0 (b - 1) counts) `shiftL` 1) 0 [1 .. maxLen])))
    assign (next, acc) l
      | l == 0 = (next, 0 : acc)
      | otherwise = (M.adjust (+ 1) l next, next M.! l : acc)

-- | Codes with their bits reversed, since deflate writes Huffman codes starting from the most significant bit
-- into a stream that is otherwise filled from the least significant bit.
reversedCodes :: [Int] -> [Int]
reversedCodes lens = zipWith rev (canonicalCodes lens) lens
  where
    rev c l = foldl' (\acc k -> (acc `shiftL` 1) .|. ((c `shiftR` k) .&. 1)) 0 [0 .. l - 1]

-- | The code-length alphabet's run-length coding: (symbol, extra bit count, extra value).
runLengths :: [Int] -> [(Int, Int, Int)]
runLengths [] = []
runLengths (x : xs) = run x (1 + length (takeWhile (== x) xs)) ++ runLengths (dropWhile (== x) xs)
  where
    run _ 0 = []
    run 0 r
      | r >= 11 = let k = min 138 r in (18, 7, k - 11) : run 0 (r - k)
      | r >= 3 = [(17, 3, r - 3)]
      | otherwise = replicate r (0, 0, 0)
    run v r = (v, 0, 0) : repeats (r - 1)
      where
        repeats k
          | k >= 3 = let m = min 6 k in (16, 2, m - 3) : repeats (k - m)
          | otherwise = replicate k (v, 0, 0)

-- Bit output: st holds the pending bits, how many there are, and the next byte position.
putBits :: Ptr Word8 -> Ptr Word64 -> Int -> Int -> IO ()
putBits dst st v k = do
  buf <- peekElemOff st 0
  cnt <- peekElemOff st 1
  let buf1 = buf .|. (fromIntegral v `shiftL` fromIntegral cnt)
      cnt1 = cnt + fromIntegral k
  if cnt1 >= 32
    then do
      pos <- fromIntegral <$> peekElemOff st 2
      forM_ [0 .. 3] $ \b -> pokeByteOff dst (pos + b) (fromIntegral (buf1 `shiftR` (8 * b)) :: Word8)
      pokeElemOff st 0 (buf1 `shiftR` 32)
      pokeElemOff st 1 (cnt1 - 32)
      pokeElemOff st 2 (fromIntegral (pos + 4))
    else pokeElemOff st 0 buf1 >> pokeElemOff st 1 cnt1

-- | Writes out the pending bits, padding the last byte with zeros.
alignOut :: Ptr Word8 -> Ptr Word64 -> IO ()
alignOut dst st = do
  buf <- peekElemOff st 0
  cnt <- fromIntegral <$> peekElemOff st 1
  pos <- fromIntegral <$> peekElemOff st 2
  let bytes = (cnt + 7) `div` 8
  forM_ [0 .. bytes - 1] $ \b -> pokeByteOff dst (pos + b) (fromIntegral (buf `shiftR` (8 * b)) :: Word8)
  pokeArray st [0, 0, fromIntegral (pos + bytes)]
