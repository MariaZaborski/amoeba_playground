{-# LANGUAGE OverloadedStrings #-}

-- | The print kits: the geometry a shop cuts by, what goes on each plate, and the files' own structure.
module PrintSpec (spec) where

import Amoeba.Export.Crc (adler32)
import Amoeba.Export.Deflate (zlibParts)
import Amoeba.Plate
import Amoeba.Print.Acsta
import Amoeba.Print.Book
import Amoeba.Print.Color (Press (..), rgbToCmyk)
import Amoeba.Print.Image
import Amoeba.Print.Kit (Kit (..), Tongue (..), fileStem)
import Amoeba.Print.Path
import Amoeba.Print.Pdf
import Amoeba.Print.Psd (packBits)
import Amoeba.Print.Riso
import Amoeba.Print.Separation
import Amoeba.Print.Sheet
import Data.Bits (shiftL, (.|.))
import qualified Data.ByteString as B
import qualified Data.ByteString.Char8 as BC
import Data.List (sort)
import Data.Maybe (catMaybes, isNothing)
import qualified Data.Text as T
import Data.Word (Word8)
import ExportSpec (inflate)
import PlateSpec (Drawing (..), genDrawing)
import Test.Hspec
import Test.QuickCheck

spec :: Spec
spec = describe "print kits" $ do
  describe "acrylic" $ do
    it "draws the cut close to the outline, without crossing itself" $ withNumTests 60 $ forAll genDrawing $ \d@(Drawing r alpha) ->
      either (const (property Discard)) (\plate -> let cut = flatten 0.01 (smoothLoop 0.03 0.8 (plateOutline plate)) in conjoin [counterexample "far" (all (nearLoop 0.15 (plateOutline plate)) cut), counterexample (show d) (not (crossesItself cut))]) (cutPlate r alpha)
    it "puts a tab under every standee that fits the slot of its base" $ forAll genDrawing $ \(Drawing r alpha) ->
      forAll (choose (2, 8)) $ \deep -> forAll (choose (0, 0.5)) $ \play ->
        case cutPlate r {reqPiece = Standee} alpha of
          Right plate | Just stand <- plateStand plate ->
            let loop = standeeOutline (standTab stand) deep (plateOutline plate)
                low = [x | (x, y) <- loop, y < 1e-6 - deep]
                (slotW, slotD) = slotSize (job r {reqPiece = Standee} deep play) stand
             in conjoin
                  [ near 1e-6 (maximum low - minimum low) (standTab stand)
                  , near 1e-6 (minimum (map snd loop)) (-deep)
                  , near 1e-6 slotW (standTab stand + play)
                  , near 1e-6 slotD (deep + play)
                  , counterexample "crosses" (not (crossesItself loop))
                  ]
          _ -> property Discard
    it "keeps white inside the art, drawn in on every side" $ forAll genPicture $ \(w, h, rgba) -> forAll (choose (0, 4)) $ \inset ->
      let white = imageRows (whiteUnder 77 inset (fromBytes w h 4 rgba)) 0 h
          clear i j = i < 0 || j < 0 || i >= w || j >= h || B.index rgba (4 * (j * w + i) + 3) < 77
          reach = floor inset
       in conjoin
            [ counterexample (show (i, j)) (not (or [clear (i + x) (j + y) | x <- [-reach .. reach], y <- [-reach .. reach], fromIntegral (x * x + y * y) < inset * inset]))
            | (i, j) <- [(i, j) | j <- [0 .. h - 1], i <- [0 .. w - 1]]
            , B.index white (j * w + i) > 0
            ]
    it "leaves white out where the mask says so, and prints the back turned over" $ do
      -- An opaque drawing; its back is red on the left as seen from behind; white only in the left half.
      let (w, h) = (40, 40)
          fill f = B.concat [f i | _ <- [1 .. h], i <- [0 .. w - 1]]
          r = PlateRequest w h 0.5 2 Standee Nothing Nothing
          base' = job r 3 0.1
          made = base' {jobArt = (w, h), jobBack = Just (w, h), jobMask = Just (w, h), jobOptions = (jobOptions base') {optDpi = 150, optFiles = ["art", "white"]}}
          front = fromBytes w h 4 (B.replicate (4 * w * h) 255)
          back = fromBytes w h 4 (fill (\i -> B.pack (if i < 20 then [255, 0, 0, 255] else [0, 0, 255, 255])))
          mask = fromBytes w h 1 (fill (\i -> B.singleton (if i < 20 then 255 else 0)))
      case planAcsta made (B.replicate (w * h) 255) of
        Left _ -> expectationFailure "no plate"
        Right plan -> do
          let files = [(T.drop 2 name, unpng (B.concat parts)) | (name, parts) <- kitFiles (acstaKit made plan [front, back, mask])]
              inked rows = [(i, px) | row <- [rows !! (length rows `div` 2 - 30)], (i, px) <- zip [0 :: Int ..] row, last px > 0]
              Just backs = inked <$> lookup "artwork-back.png" files
              Just whites = inked <$> lookup "white.png" files
              middle = let xs = map fst backs in (minimum xs + maximum xs) `div` 2
          [take 3 px | (i, px) <- backs, i < middle - 3] `shouldSatisfy` all (== [0, 0, 255])
          [take 3 px | (i, px) <- backs, i > middle + 3] `shouldSatisfy` all (== [255, 0, 0])
          whites `shouldSatisfy` (not . null)
          map fst whites `shouldSatisfy` all (<= middle + 2)
    it "never lays more ink than coated paper takes" $
      forAll (elements [Fogra39, Gracol]) $ \press r g b -> let (c, m, y, k) = rgbToCmyk press True (r, g, b) in sum (map fromIntegral [c, m, y, k]) <= (3 * 255 + 8 :: Int)
    it "prints black with black ink alone, and white with none" $ do
      map (\press -> rgbToCmyk press True (0, 0, 0)) [Fogra39, Gracol] `shouldBe` [(0, 0, 0, 255), (0, 0, 0, 255)]
      map (\press -> rgbToCmyk press True (255, 255, 255)) [Fogra39, Gracol] `shouldBe` [(0, 0, 0, 0), (0, 0, 0, 0)]

  describe "riso" $ do
    let pinkBlue = [(1, 0.06, 0.45), (0, 0.19, 0.53)]
        table = inkTable 17 pinkBlue
        encoded v = realToFrac ((v :: Double) ** (1 / 2.2)) :: Float
    it "leaves white bare and prints an ink's own color with that ink alone" $ do
      map (\c -> coverageOf table c 1 1 1) [0, 1] `shouldBe` [0, 0]
      let (r, g, b) = (encoded 1, encoded 0.06, encoded 0.45)
      coverageOf table 0 r g b `shouldSatisfy` (> 0.95)
      coverageOf table 1 r g b `shouldSatisfy` (< 0.05)
    it "puts black lines on one plate and the color beside them on the others" $ do
      -- Pink with a black line four pixels wide.
      let (w, h) = (64, 64)
          pink = [255, 71, 177, 255]
          picture = fromBytes w h 4 (B.pack (concat [if i >= 30 && i < 34 then [0, 0, 0, 255] else pink | _ <- [1 .. h], i <- [0 .. w - 1]]))
          guide = guideFor table [1, 1] 1 False 1 3 picture
          plate c = imageRows (platePixels table guide 1 1 1 c (0, 0) (w, h) picture) 32 1
      B.unpack (B.take 4 (B.drop 30 (plate 1))) `shouldBe` [255, 255, 255, 255]
      B.unpack (B.take 4 (B.drop 30 (plate 0))) `shouldSatisfy` all (> 235)
      B.index (plate 1) 10 `shouldSatisfy` (< 20)
    it "holds back large solids and leaves lines at full strength" $ do
      let (w, h) = (80, 80)
          one = inkTable 17 [(0, 0, 0)]
          picture = fromBytes w h 4 (B.pack (concat [if i < 40 || i == 60 || i == 61 then [0, 0, 0, 255] else [255, 255, 255, 255] | _ <- [1 .. h], i <- [0 .. w - 1]]))
          guide = guideFor one [1] 0 False 0.8 8 picture
          row j = imageRows (platePixels one guide 0 1 0.8 0 (0, 0) (w, h) picture) j 1
      B.index (row 40) 20 `shouldBe` 204
      B.index (row 0) 0 `shouldBe` 204
      B.index (row 40) 60 `shouldBe` 255
    it "screens a tone into dots that ink its share" $ forAll (choose (0, 255)) $ \v -> forAll (elements [45, 75, 15]) $ \angle ->
      let dots = imageRows (screened 9 angle (Image 180 180 1 (\_ n -> B.replicate (180 * n) v))) 0 180
          share = fromIntegral (B.length (B.filter (== 255) dots)) / fromIntegral (B.length dots) :: Double
       in conjoin [counterexample "grey" (B.all (`elem` [0, 255]) dots), near 0.03 share (fromIntegral v / 255)]
    it "prints the lightest ink first and the line art last" $
      printOrder (risoJob [(0, 0, 0), (255, 232, 0), (0, 120, 191)] 2) `shouldBe` [1, 0, 2]
    it "gives a line ink the lines alone, and takes them off the color inks" $ do
      let (w, h) = (64, 64)
          picture = fromBytes w h 4 (B.pack (concat [if i >= 20 && i < 44 then [0, 0, 0, 255] else [255, 71, 177, 255] | _ <- [1 .. h], i <- [0 .. w - 1]]))
          three = inkTable 17 (pinkBlue ++ [(0, 0, 0)])
          guide = guideFor three [1, 1, 1] 2 True 1 3 picture
          at c i = B.index (imageRows (platePixels three guide 2 1 1 c (0, 0) (w, h) picture) 32 1) i
      map (`at` 32) [0, 1, 2] `shouldBe` [0, 0, 255]
      at 2 5 `shouldBe` 0
    it "prints a tone as it was meant once the files make up for the gain" $ forAll (choose (0, 0.25)) $ \gain -> forAll (choose (0, 1)) $ \t ->
      near 1e-6 (printed gain (compensated gain t)) t
    it "puts every page of a book on one side, once" $ forAll genBook $ \b ->
      sort (catMaybes (concatMap snd (bookSides b))) === [0 .. bookPages b - 1]
    it "folds a booklet so that its pages follow each other" $ forAll genBook $ \b0 -> let b = b0 {bookFolded = True} in
      -- Pages that share a leaf's two faces: the inner page of the front is behind the outer one of the back.
      conjoin
        [ counterexample (show (front, back)) ((and [abs (p - q) == 1 | (Just p, Just q) <- zip front (reverse back)]) && spine)
        | (name, front) <- bookSides b
        , Just sheet <- [T.stripSuffix "front" name]
        , Just back <- [lookup (sheet <> "back") (bookSides b)]
        , let spine = and [(p > q) /= bookRightToLeft b | [Just p, Just q] <- [front]]
        ]
    it "gives every plate the same page, with the picture in the middle" $ property $ \wide -> forAll (choose (30, 260)) $ \a -> forAll (choose (30, 260)) $ \b ->
      let made = risoJob [(0, 0, 0)] 0
          o = (risoOptions made) {risoTrim = (a, b), risoFill = wide}
          at = layoutOf made {risoOptions = o} 300
          (l, low, r, t) = layoutTrim at
          (pageW, pageH) = layoutPage at
          mm n = fromIntegral n * 25.4 / 300
       in conjoin [near 1e-6 (r - l) a, near 1e-6 (t - low) b, near 1e-6 (l + r) (mm pageW), near 1e-6 (low + t) (mm pageH), property ((pageW > pageH) == (a > b))]

  describe "files" $ do
    it "streams zlib that inflates back, with its checksum" $ property $ \parts0 ->
      let parts = map B.pack parts0
          z = B.concat (zlibParts parts)
          whole = B.concat parts
          tail4 = B.foldl' (\n b -> (n `shiftL` 8) .|. fromIntegral b) 0 (B.drop (B.length z - 4) z)
       in conjoin [inflate (B.drop 2 (B.take (B.length z - 4) z)) === Just whole, tail4 === adler32 whole]
    it "packs PSD rows so that they unpack" $ property $ \runs ->
      let row = B.concat [B.replicate (n `mod` 300) v | (n, v) <- runs] in unpackBits (packBits row) === row
    it "points a PDF's table at every object" $ do
      let black = Ink Nothing (0, 0, 0, 255) (0, 0, 0)
          spot = Ink (Just "CutContour") (0, 255, 0, 0) (236, 0, 140)
          sheet = Sheet 150 (60, 40) (1, 1, 9, 6) [Layer "A" (Tint (0, 0) black (Image 60 40 1 (\_ n -> B.replicate (60 * n) 9))), Layer "B" (Picture (1, 1) (Image 20 20 5 (\_ n -> B.replicate (100 * n) 9))), Layer "C" (Lines (Stroke spot 0.1) [circle (4, 4) 2])]
      mapM_ (\kind -> badOffsets (B.concat (pdfFile kind Fogra39 Cmyk "x" [sheet, sheet])) `shouldBe` []) [Layered, FlatX1a]
    it "resamples to the same size without a change" $ forAll genPicture $ \(w, h, rgba) ->
      let opaque = B.pack [if i `mod` 4 == 3 then 255 else v | (i, v) <- zip [0 :: Int ..] (B.unpack rgba)]
       in imageRows (resample False (w, h) (fromBytes w h 4 opaque)) 0 h === opaque
    it "names files so that any upload form takes them" $ do
      fileStem "acsta" "Moça & cão 01" `shouldBe` "Moca-cao-01"
      fileStem "acsta" "立ち絵" `shouldBe` "acsta"
    it "names files with 1 to 20 plain letters, digits and dashes" $
      property $ \name -> let stem = fileStem "acsta" (T.pack name) in T.length stem <= 20 && not (T.null stem) && T.all (`elem` ("-" <> ['a' .. 'z'] <> ['A' .. 'Z'] <> ['0' .. '9'])) stem
    it "makes only the files that were asked for" $ do
      let made = risoJob [(0, 0, 0), (0, 120, 191)] 0
          names wanted = map fst (kitFiles (risoKit made {risoOptions = (risoOptions made) {risoFiles = wanted}} ([], [0, 0]) [fromBytes 20 30 4 B.empty]))
      names ["psd"] `shouldBe` ["zine_1_ink.psd", "zine_2_ink.psd"]
      names [] `shouldBe` []

-- | The pixels of a PNG with four channels and unfiltered or simply filtered rows.
unpng :: B.ByteString -> [[[Word8]]]
unpng png = rows (B.replicate stride 0) raw
  where
    chunks bs
      | B.length bs < 12 = []
      | otherwise = let n = be (B.take 4 bs) in (B.take 4 (B.drop 4 bs), B.take n (B.drop 8 bs)) : chunks (B.drop (12 + n) bs)
    be = B.foldl' (\n b -> n * 256 + fromIntegral b) 0
    parts = chunks (B.drop 8 png)
    width = maybe 0 (be . B.take 4) (lookup "IHDR" parts)
    stride = 4 * width
    raw = maybe B.empty id (inflate (B.drop 2 (B.concat [d | ("IDAT", d) <- parts])))
    rows above bs = case B.uncons bs of
      Nothing -> []
      Just (filter', rest) ->
        let row = B.pack (undo filter' (B.unpack above) (B.unpack (B.take stride rest)))
         in [B.unpack (B.take 4 (B.drop (4 * i) row)) | i <- [0 .. width - 1]] : rows row (B.drop stride rest)
    undo f above row = out
      where
        out = [v + guess f a b c | (v, a, b, c) <- zip4' row (replicate 4 0 ++ out) above (replicate 4 0 ++ above)]
    zip4' (a : as) (b : bs) (c : cs) (d : ds) = (a, b, c, d) : zip4' as bs cs ds
    zip4' _ _ _ _ = []
    guess :: Word8 -> Word8 -> Word8 -> Word8 -> Word8
    guess f a b c = case f of
      0 -> 0
      1 -> a
      2 -> b
      3 -> fromIntegral ((fromIntegral a + fromIntegral b :: Int) `div` 2)
      _ -> let [x, y, z] = map fromIntegral [a, b, c] :: [Int]; p = x + y - z; (pa, pb, pc) = (abs (p - x), abs (p - y), abs (p - z)) in if pa <= pb && pa <= pc then a else if pb <= pc then b else c

near :: Double -> Double -> Double -> Property
near by a b = counterexample (show a <> " is not " <> show b) (abs (a - b) <= by)

job :: PlateRequest -> Double -> Double -> AcstaJob
job r deep play = AcstaJob "x" r deep 1 "oval" (10, 10) Nothing Nothing Nothing (Options Cmyk Fogra39 True 300 False 0.1 False False 0.1 True False False play False En False [])

risoJob :: [(Word8, Word8, Word8)] -> Int -> RisoJob
risoJob inks line =
  RisoJob "zine" [Just (RisoPage (20, 30) (20, 30))] Nothing [RisoInk "ink" "Ink" rgb 1 | rgb <- inks] line False (255, 255, 255) $
    RisoOptions (297, 420) (277, 400) (100, 150) True 3 "sheet" "none" 150 0.85 False 71 0 False En []

genBook :: Gen Book
genBook = Book <$> arbitrary <*> choose (2, 64) <*> arbitrary <*> pure 0

genPicture :: Gen (Int, Int, B.ByteString)
genPicture = do
  w <- chooseInt (1, 24)
  h <- chooseInt (1, 24)
  x <- chooseInt (0, w - 1)
  y <- chooseInt (0, h - 1)
  rgba <- vectorOf (w * h) (vectorOf 3 arbitrary)
  let alpha i j = if (i - x) * (i - x) + (j - y) * (j - y) < 90 then 255 else 20
  pure (w, h, B.pack (concat [c <> [alpha i j] | (c, (i, j)) <- zip rgba [(i, j) | j <- [0 .. h - 1], i <- [0 .. w - 1]]]))

nearLoop :: Double -> [Point] -> Point -> Bool
nearLoop by loop (px, py) = or [distance s <= by | s <- zip loop (drop 1 loop ++ take 1 loop)]
  where
    distance ((ax, ay), (bx, by')) =
      let (dx, dy) = (bx - ax, by' - ay)
          l2 = dx * dx + dy * dy
          t = if l2 > 0 then max 0 (min 1 (((px - ax) * dx + (py - ay) * dy) / l2)) else 0
       in sqrt ((px - ax - t * dx) ^ (2 :: Int) + (py - ay - t * dy) ^ (2 :: Int))

-- | Whether two sides of a closed loop that are not neighbours cross.
crossesItself :: [Point] -> Bool
crossesItself loop = or [cross a b | (i, a) <- sides, (j, b) <- drop (i + 2) sides, not (i == 0 && j == length loop - 1)]
  where
    sides = zip [0 :: Int ..] (zip loop (drop 1 loop ++ take 1 loop))
    cross (p, q) (r, s) = side p q r * side p q s < 0 && side r s p * side r s q < 0
    side (ax, ay) (bx, by) (cx, cy) = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

unpackBits :: B.ByteString -> B.ByteString
unpackBits bs = case B.uncons bs of
  Nothing -> B.empty
  Just (n, rest)
    | n < 128 -> let (a, b) = B.splitAt (fromIntegral n + 1) rest in a <> unpackBits b
    | n == 128 -> unpackBits rest
    | otherwise -> B.replicate (257 - fromIntegral n) (B.head rest) <> unpackBits (B.drop 1 rest)

-- | The objects that a PDF's table does not find where they are.
badOffsets :: B.ByteString -> [Int]
badOffsets pdf = [n | (n, line) <- zip [1 ..] entries, let at = maybe 0 fst (BC.readInt line), not ((BC.pack (show n) <> " 0 obj") `B.isPrefixOf` B.drop at pdf)] ++ [0 | null entries || isNothing (BC.readInt start)]
  where
    start = B.drop 10 (snd (B.breakSubstring "startxref\n" pdf))
    table = B.drop (maybe 0 fst (BC.readInt start)) pdf
    entries = takeWhile ("n " `B.isSuffixOf`) (drop 3 (BC.lines table))
