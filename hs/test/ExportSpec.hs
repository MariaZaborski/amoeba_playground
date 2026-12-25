{-# LANGUAGE OverloadedStrings #-}

-- | The GIF and APNG writers, checked by decoding what they write with small decoders kept here: inflate
-- (RFC 1951), GIF's LZW, and a reader for the chunks and frames of both formats.
module ExportSpec (spec, inflate) where

import Amoeba.Export.Crc (adler32, crc32, crc32Update)
import Amoeba.Export.Deflate (canonicalCodes, deflateRaw, deflateSmall, huffmanLengths, zlibCompress)
import Amoeba.Export.Encoder
import Amoeba.Export.Gif (lzwEncode)
import Amoeba.Export.Quantize (Palette (..), blue, buildPalette, green, leastError, medianCut, red)
import Data.Bits (shiftL, testBit, (.&.), (.|.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Char8 as BC
import qualified Data.ByteString.Lazy.Char8 as BL
import Data.Int (Int64)
import Data.List (nub)
import qualified Data.Map.Strict as M
import qualified Data.Sequence as Seq
import Data.Word (Word32, Word8)
import Test.Hspec
import Test.QuickCheck hiding ((.&.))

spec :: Spec
spec = do
  describe "checksums" $ do
    it "CRC-32 and Adler-32 give the published check values" $ do
      crc32 "123456789" `shouldBe` 0xCBF43926
      adler32 "Wikipedia" `shouldBe` 0x11E60398
    it "a CRC can be continued" $ property $ \(Bytes a) (Bytes b) -> crc32Update (crc32 a) b === crc32 (a <> b)

  describe "deflate" $ do
    it "inflates back to the input" $ property $ \(Bytes bs) -> inflate (deflateRaw bs) === Just bs
    it "inflates back long repeats, runs and an empty input" $ do
      let inputs = [B.empty, B.replicate 100000 7, B.concat (replicate 3000 "amoeba "), B.pack (take 70000 (cycle [0 .. 255]))]
      mapM_ (\bs -> inflate (deflateRaw bs) `shouldBe` Just bs) inputs
    it "inflates back from the slower, smaller way" $ property $ \(Bytes bs) -> inflate (deflateSmall bs) === Just bs
    it "splits the slower way into blocks" $ do
      let long = B.pack [fromIntegral ((k * k `div` 7 + k `div` 300) `mod` (if k > 150000 then 5 else 90)) | k <- [0 .. 299999 :: Int]]
      inflate (deflateSmall long) `shouldBe` Just long
      B.length (deflateSmall long) `shouldSatisfy` (< B.length (deflateRaw long))
    it "compresses repetitive data" $ B.length (deflateRaw (B.replicate 100000 0)) `shouldSatisfy` (< 1000)
    it "wraps zlib with header and Adler-32" $ do
      let z = zlibCompress "hello hello hello"
      B.take 2 z `shouldBe` B.pack [0x78, 0x01]
      inflate (B.drop 2 (B.take (B.length z - 4) z)) `shouldBe` Just "hello hello hello"
    it "keeps Huffman codes within the limit and complete" $ property $ \(Small limit) (NonEmpty fs) ->
      let freqs = map (\(NonNegative f) -> f) (take 286 fs)
          lim = 7 + limit `mod` 9
          ls = huffmanLengths lim freqs
          used = filter (> 0) ls
       in length used >= 2 ==>
            (maximum ls <= lim .&&. sum [2 ^^ negate l | l <- used] === (1 :: Double))
    it "builds canonical codes as in RFC 1951" $
      canonicalCodes [3, 3, 3, 3, 3, 2, 4, 4] `shouldBe` [2, 3, 4, 5, 6, 0, 14, 15]

  describe "LZW" $
    it "decodes back to the indices" $ property $ \(Small bits0) (Indices xs) ->
      let bits = 2 + bits0 `mod` 7
          idx = B.pack (map (\x -> x .&. ((1 `shiftL` bits) - 1)) xs)
       in lzwDecode bits (lzwEncode bits idx) === B.unpack idx

  describe "palette" $ do
    it "keeps at most n colors, and exactly the colors when there are few" $ property $ \(Colors cs) (Small n0) ->
      let n = 2 + n0 `mod` 255
          p = medianCut n cs
       in (length p <= n) .&&. (length (nub cs) <= n ==> all (`elem` cs) p)
    it "keeps the same promise with the least error" $ property $ \(Colors cs) (Small n0) ->
      let n = 2 + n0 `mod` 255
          p = leastError n cs
       in (length p <= n) .&&. (length (nub cs) <= n ==> all (`elem` cs) p)
    it "keeps flat areas true when thin edges have many colors" $ do
      let flats = [0xf8b4aaff, 0xffe4d2ff, 0x2e4c66ff, 0x46688fff]
          edges = [(fromIntegral k * 0x01030500) + 0xff | k <- [0 .. 199 :: Int]]
          p = leastError 12 (concatMap (replicate 2000) flats ++ edges)
          off c = minimum [maximum [abs (f c - f q) | f <- [red, green, blue]] | q <- p]
      map off flats `shouldSatisfy` all (<= 1)
    it "gives GIF a transparent index only when the art has transparent pixels" $ do
      palTransparent (buildPalette True 16 [0xff0000ff, 0x00ff00ff]) `shouldBe` Nothing
      palTransparent (buildPalette True 16 [0xff0000ff, 0x00ff0000]) `shouldBe` Just 1

  describe "changed region" $ do
    it "is the box around the pixels that differ" $ do
      let a = B.replicate 16 0
          b = B.pack [if i == 5 || i == 10 then 1 else 0 | i <- [0 .. 15 :: Int]]
      changedRegion 1 4 4 a b `shouldBe` Just (1, 1, 2, 2)
      changedRegion 1 4 4 a a `shouldBe` Nothing

  describe "APNG" $ do
    it "lossless frames decode back to the same pixels" $ property $ \(Anim w h frames) -> ioProperty $ do
      out <- encode (Options Apng w h (length frames) 0 False (w > 8)) frames
      pure $ case out of
        Left e -> counterexample e False
        Right bytes -> apngFrames w h bytes === Right (map snd frames)
    it "writes frame count, delays and an IEND, every chunk with a good CRC" $ do
      let frames = [(33333, B.replicate (4 * 4 * 3) (fromIntegral k)) | k <- [1 .. 30 :: Int]]
      Right bytes <- encode (Options Apng 4 3 30 0 False False) frames
      let cs = chunks (B.drop 8 bytes)
      B.take 8 bytes `shouldBe` B.pack [137, 80, 78, 71, 13, 10, 26, 10]
      map fst (filter ((== "fcTL") . fst) cs) `shouldSatisfy` ((== 30) . length)
      fst (last cs) `shouldBe` "IEND"
      sum [be (B.take 2 (B.drop 20 d)) | ("fcTL", d) <- cs] `shouldBe` 10000
    it "palette frames use at most the asked colors" $ do
      let frames = [(40000, B.pack (concat [[fromIntegral x, fromIntegral (x * 3), 9, 255] | x <- [0 .. 63 :: Int]]))]
      Right bytes <- encode (Options Apng 8 8 1 4 True False) frames
      [B.length d | ("PLTE", d) <- chunks (B.drop 8 bytes)] `shouldSatisfy` all (<= 12)

  describe "GIF" $ do
    it "art with few opaque colors decodes back to the same pixels" $ property $ \(Anim w h frames0) -> ioProperty $ do
      let frames = [(d, opaqueFew f) | (d, f) <- frames0]
      out <- encode (Options Gif w h (length frames) 256 False False) frames
      pure $ case out of
        Left e -> counterexample e False
        Right bytes -> gifFrames w h bytes === Right (map snd frames)
    it "spreads delays in centiseconds so they add up to the length" $ do
      let frames = [(33333, B.replicate 4 (fromIntegral k)) | k <- [1 .. 30 :: Int]]
      Right bytes <- encode (Options Gif 1 1 30 4 False False) frames
      sum (gifDelays bytes) `shouldBe` 100
    it "the same frames give the same bytes" $ property $ \(Anim w h frames) -> ioProperty $ do
      a <- encode (Options Gif w h (length frames) 64 True False) frames
      b <- encode (Options Gif w h (length frames) 64 True False) frames
      pure (a === b)
    it "refuses bad options" $ do
      parseOptions (BL.pack "{\"format\":\"gif\",\"width\":10,\"height\":10,\"frames\":3,\"colors\":1}") `shouldSatisfy` isLeft
      parseOptions (BL.pack "{\"format\":\"apng\",\"width\":10,\"height\":10,\"frames\":3}") `shouldSatisfy` either (const False) ((== 0) . optColors)
  where
    isLeft = either (const True) (const False)

-- Encodes the frames: samples first, then each frame, then the end.
encode :: Options -> [(Int64, B.ByteString)] -> IO (Either String B.ByteString)
encode o frames = go (foldl addSample (newSession o) (map snd frames)) frames []
  where
    go s [] acc = pure (fmap (\end -> B.concat (reverse (end : acc))) (finish s))
    go s ((d, f) : rest) acc = do
      r <- addFrame s d f
      case r of
        Left e -> pure (Left e)
        Right (s', bytes) -> go s' rest (bytes : acc)

-- Generators --------------------------------------------------------------------------------------------------

newtype Bytes = Bytes B.ByteString deriving (Show)

instance Arbitrary Bytes where
  arbitrary = Bytes . B.pack <$> oneof [arbitrary, listOf (elements [0, 1, 2, 200]), resize 3000 (listOf arbitrary)]

newtype Indices = Indices [Word8] deriving (Show)

instance Arbitrary Indices where
  arbitrary = Indices <$> oneof [arbitrary, resize 20000 (listOf (elements [0, 1, 2, 3])), resize 9000 (listOf arbitrary)]

newtype Colors = Colors [Word32] deriving (Show)

instance Arbitrary Colors where
  arbitrary = Colors <$> listOf1 (oneof [elements [0xff0000ff, 0x00ff00ff, 0x0000ffff, 0x10203040], arbitrary])

-- A few frames of a small RGBA animation, with durations.
data Anim = Anim Int Int [(Int64, B.ByteString)] deriving (Show)

instance Arbitrary Anim where
  arbitrary = do
    w <- chooseInt (1, 12)
    h <- chooseInt (1, 9)
    n <- chooseInt (1, 4)
    base <- B.pack <$> vectorOf (w * h * 4) arbitrary
    frames <- vectorOf n $ do
      d <- chooseInt (10000, 200000)
      changes <- listOf ((,) <$> chooseInt (0, w * h * 4 - 1) <*> arbitrary)
      pure (fromIntegral d, B.pack [maybe v id (lookup i changes) | (i, v) <- zip [0 ..] (B.unpack base)])
    pure (Anim w h frames)

-- Few colors, all opaque: every pixel becomes one of four colors chosen by its red value.
opaqueFew :: B.ByteString -> B.ByteString
opaqueFew bs = B.concat [B.pack (colorOf (B.index bs (4 * i))) | i <- [0 .. B.length bs `div` 4 - 1]]
  where
    colorOf r = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [250, 250, 250, 255]] !! fromIntegral (r `mod` 4)

-- Inflate ------------------------------------------------------------------------------------------------------

newtype D a = D {runD :: B.ByteString -> Int -> Maybe (a, Int)}

instance Functor D where fmap f (D g) = D (\bs i -> fmap (\(a, j) -> (f a, j)) (g bs i))

instance Applicative D where
  pure a = D (\_ i -> Just (a, i))
  D f <*> D g = D (\bs i -> f bs i >>= \(h, j) -> g bs j >>= \(a, k) -> Just (h a, k))

instance Monad D where D g >>= f = D (\bs i -> g bs i >>= \(a, j) -> runD (f a) bs j)

bitsD :: Int -> D Int
bitsD n = D $ \bs i ->
  if i + n > 8 * B.length bs
    then Nothing
    else Just (sum [if testBit (B.index bs ((i + k) `div` 8)) ((i + k) `mod` 8) then 1 `shiftL` k else 0 | k <- [0 .. n - 1]], i + n)

alignD :: D ()
alignD = D (\_ i -> Just ((), (i + 7) `div` 8 * 8))

failD :: D a
failD = D (\_ _ -> Nothing)

-- Codes by (length, code) for the lengths.
codeTable :: [Int] -> M.Map (Int, Int) Int
codeTable ls = M.fromList [((l, c), s) | (s, l, c) <- zip3 [0 ..] ls (canonicalCodes ls), l > 0]

decodeSym :: M.Map (Int, Int) Int -> D Int
decodeSym t = go 0 0
  where
    go len code
      | len > 15 = failD
      | otherwise = do
          b <- bitsD 1
          let code' = (code `shiftL` 1) .|. b
          maybe (go (len + 1) code') pure (M.lookup (len + 1, code') t)

inflate :: B.ByteString -> Maybe B.ByteString
inflate bs = fmap (B.pack . foldr (:) [] . fst) (runD (blocks Seq.empty) bs 0)
  where
    blocks out = do
      final <- bitsD 1
      kind <- bitsD 2
      out' <- case kind of
        0 -> do
          alignD
          len <- bitsD 16
          _ <- bitsD 16
          bytes <- mapM (const (bitsD 8)) [1 .. len]
          pure (out Seq.>< Seq.fromList (map fromIntegral bytes))
        1 -> codes (codeTable (replicate 144 8 ++ replicate 112 9 ++ replicate 24 7 ++ replicate 8 8)) (codeTable (replicate 30 5)) out
        2 -> do
          hlit <- (+ 257) <$> bitsD 5
          hdist <- (+ 1) <$> bitsD 5
          hclen <- (+ 4) <$> bitsD 4
          cl <- mapM (const (bitsD 3)) [1 .. hclen]
          let order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]
              clLens = [M.findWithDefault 0 s (M.fromList (zip order cl)) | s <- [0 .. 18 :: Int]]
          lens <- readLengths (codeTable clLens) (hlit + hdist) []
          codes (codeTable (take hlit lens)) (codeTable (drop hlit lens)) out
        _ -> failD
      if final == 1 then pure out' else blocks out'
    readLengths t n acc
      | length acc >= n = pure (take n (reverse acc))
      | otherwise = do
          s <- decodeSym t
          case s of
            16 -> bitsD 2 >>= \r -> readLengths t n (replicate (r + 3) (sum (take 1 acc)) ++ acc)
            17 -> bitsD 3 >>= \r -> readLengths t n (replicate (r + 3) 0 ++ acc)
            18 -> bitsD 7 >>= \r -> readLengths t n (replicate (r + 11) 0 ++ acc)
            _ -> readLengths t n (s : acc)
    codes lt dt out = do
      s <- decodeSym lt
      case compare s 256 of
        LT -> codes lt dt (out Seq.|> fromIntegral s)
        EQ -> pure out
        GT -> do
          let c = s - 257
          len <- (lenBases !! c +) <$> bitsD (lenExtras !! c)
          d <- decodeSym dt
          dist <- (distBases !! d +) <$> bitsD (distExtras !! d)
          if dist > Seq.length out
            then failD
            else codes lt dt (foldl (\o _ -> o Seq.|> Seq.index o (Seq.length o - dist)) out [1 .. len])
    lenBases = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]
    lenExtras = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]
    distBases = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]
    distExtras = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]

-- LZW ----------------------------------------------------------------------------------------------------------

-- The usual GIF decoder: the code size grows once the next free code reaches it.
lzwDecode :: Int -> B.ByteString -> [Word8]
lzwDecode minCode bs = go 0 (minCode + 1) initial (clear + 2) Nothing
  where
    clear = 1 `shiftL` minCode
    initial = M.fromList [(i, [fromIntegral i]) | i <- [0 .. clear - 1]]
    totalBits = 8 * B.length bs
    readCode i n = sum [if testBit (B.index bs ((i + k) `div` 8)) ((i + k) `mod` 8) then 1 `shiftL` k else 0 | k <- [0 .. n - 1]] :: Int
    go i size dict next prev
      | i + size > totalBits = []
      | code == clear = go i' (minCode + 1) initial (clear + 2) Nothing
      | code == clear + 1 = []
      | otherwise = case prev of
          Nothing -> entry ++ go i' size dict next (Just entry)
          Just p ->
            let dict' = if next < 4096 then M.insert next (p ++ take 1 entry) dict else dict
                next' = min 4096 (next + 1)
                size' = if next' == 1 `shiftL` size && size < 12 then size + 1 else size
             in entry ++ go i' size' dict' next' (Just entry)
      where
        code = readCode i size
        i' = i + size
        entry = case M.lookup code dict of
          Just e -> e
          Nothing -> maybe [] (\p -> p ++ take 1 p) prev

-- Readers --------------------------------------------------------------------------------------------------------

be :: B.ByteString -> Int
be = B.foldl' (\a b -> a * 256 + fromIntegral b) 0

le :: B.ByteString -> Int
le = B.foldr (\b a -> a * 256 + fromIntegral b) 0

chunks :: B.ByteString -> [(B.ByteString, B.ByteString)]
chunks bs
  | B.length bs < 12 = []
  | otherwise =
      let len = be (B.take 4 bs)
          kind = B.take 4 (B.drop 4 bs)
          body = B.take len (B.drop 8 bs)
          good = fromIntegral (be (B.take 4 (B.drop (8 + len) bs))) == crc32 (kind <> body)
       in (if good then kind else "BAD!", body) : chunks (B.drop (12 + len) bs)

-- Every frame of an APNG, composited (dispose none, blend source), as RGBA or palette colors.
apngFrames :: Int -> Int -> B.ByteString -> Either String [B.ByteString]
apngFrames w h bytes = go (chunks (B.drop 8 bytes)) Nothing (B.replicate (w * h * 4) 0) []
  where
    go [] _ _ acc = Right (reverse acc)
    go ((kind, body) : rest) region canvas acc = case BC.unpack kind of
      "BAD!" -> Left "bad CRC"
      "fcTL" -> go rest (Just (be (B.take 4 (B.drop 12 body)), be (B.take 4 (B.drop 16 body)), be (B.take 4 (B.drop 4 body)), be (B.take 4 (B.drop 8 body)))) canvas acc
      "IDAT" -> frame body rest region canvas acc
      "fdAT" -> frame (B.drop 4 body) rest region canvas acc
      _ -> go rest region canvas acc
    palette = concat [[B.unpack (B.take 3 (B.drop (3 * i) p)) | i <- [0 .. B.length p `div` 3 - 1]] | ("PLTE", p) <- chunks (B.drop 8 bytes)]
    alphas = concat [B.unpack t | ("tRNS", t) <- chunks (B.drop 8 bytes)]
    paletted = not (null palette)
    frame z rest (Just (x, y, rw, rh)) canvas acc = do
      raw <- maybe (Left "bad deflate") Right (inflate (B.drop 2 (B.take (B.length z - 4) z)))
      let bpp = if paletted then 1 else 4
          rows = unfilter bpp (rw * bpp) rh raw
          rgba i
            | paletted = palette !! fromIntegral i ++ [if fromIntegral i < length alphas then alphas !! fromIntegral i else 255]
            | otherwise = []
          pixelsOf row = if paletted then concatMap rgba row else row
          canvas' = B.pack [maybe v id (M.lookup idx placed) | (idx, v) <- zip [0 ..] (B.unpack canvas)]
          placed = M.fromList [(4 * ((y + r) * w + x) + k, v) | (r, row) <- zip [0 ..] rows, (k, v) <- zip [0 ..] (pixelsOf row), k < rw * 4]
      go rest Nothing canvas' (canvas' : acc)
    frame _ _ Nothing _ _ = Left "data without fcTL"

unfilter :: Int -> Int -> Int -> B.ByteString -> [[Word8]]
unfilter bpp rowBytes rows raw = take rows (go (replicate rowBytes 0) 0)
  where
    go prev r
      | r >= rows = []
      | otherwise =
          let line = B.unpack (B.take (rowBytes + 1) (B.drop (r * (rowBytes + 1)) raw))
              kind = sum (take 1 line)
              cur = rebuild kind prev (drop 1 line)
           in cur : go cur (r + 1)
    rebuild kind prev filtered = reverse (foldl step [] (zip3 [0 ..] filtered prev))
      where
        step acc (x, f, b) =
          let a = if x >= bpp then acc !! (bpp - 1) else 0
              c = if x >= bpp then prev !! (x - bpp) else 0
              pred' = case kind of
                1 -> fromIntegral a
                2 -> fromIntegral b
                3 -> (fromIntegral a + fromIntegral b) `div` 2
                4 -> paeth (fromIntegral a) (fromIntegral b) (fromIntegral c)
                _ -> 0 :: Int
           in fromIntegral ((fromIntegral f + pred') .&. 0xff) : acc
    paeth a b c =
      let p = a + b - c
          (pa, pb, pc) = (abs (p - a), abs (p - b), abs (p - c))
       in if pa <= pb && pa <= pc then a else if pb <= pc then b else c

-- GIF blocks after the header: (delay, region, indices) per image.
gifImages :: B.ByteString -> Either String ([[Word8]], [(Int, (Int, Int, Int, Int), [Word8])])
gifImages bytes
  | B.take 6 bytes /= "GIF89a" = Left "no GIF89a signature"
  | otherwise = fmap ((,) table) (blocks (B.drop (13 + 3 * size) bytes) 0)
  where
    packed = B.index bytes 10
    size = 2 ^ (fromIntegral (packed .&. 7) + 1 :: Int)
    table = [B.unpack (B.take 3 (B.drop (13 + 3 * i) bytes)) | i <- [0 .. size - 1]]
    blocks bs delay = case B.uncons bs of
      Just (0x3b, _) -> Right []
      Just (0x21, rest) ->
        let kind = B.take 1 rest
            (body, next) = subs (B.drop 1 rest)
         in blocks next (if kind == B.singleton 0xf9 then le (B.take 2 (B.drop 1 body)) else delay)
      Just (0x2c, rest) ->
        let region = (le (B.take 2 rest), le (B.take 2 (B.drop 2 rest)), le (B.take 2 (B.drop 4 rest)), le (B.take 2 (B.drop 6 rest)))
            minCode = fromIntegral (B.index rest 9)
            (body, next) = subs (B.drop 10 rest)
         in ((delay, region, lzwDecode minCode body) :) <$> blocks next delay
      _ -> Left "unexpected block"
    subs bs = case B.uncons bs of
      Just (0, rest) -> (B.empty, rest)
      Just (n, rest) -> let (more, next) = subs (B.drop (fromIntegral n) rest) in (B.take (fromIntegral n) rest <> more, next)
      Nothing -> (B.empty, B.empty)

gifDelays :: B.ByteString -> [Int]
gifDelays bytes = either (const []) (map (\(d, _, _) -> d) . snd) (gifImages bytes)

-- Every frame of a GIF (disposal "do not dispose"), as RGBA with alpha 255.
gifFrames :: Int -> Int -> B.ByteString -> Either String [B.ByteString]
gifFrames w h bytes = do
  (table, images) <- gifImages bytes
  let place canvas (_, (x, y, rw, rh), idx) =
        let placed = M.fromList [((y + r) * w + x + c, table !! fromIntegral i) | (k, i) <- zip [0 ..] idx, let (r, c) = k `divMod` rw, r < rh]
         in [maybe p id (M.lookup j placed) | (j, p) <- zip [0 ..] canvas]
      canvases = drop 1 (scanl place (replicate (w * h) [0, 0, 0]) images)
  pure [B.pack (concatMap (++ [255]) cv) | cv <- canvases]
