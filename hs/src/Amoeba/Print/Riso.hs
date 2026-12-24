{-# LANGUAGE BangPatterns #-}
{-# LANGUAGE OverloadedStrings #-}

-- | The kit for a riso studio ("Print kits" in contract/README.md): one grey page per ink at print size, black where
-- the ink goes, with a proof in color and a sheet of facts. A job is one side of one sheet, with one page of the
-- print on it or, for a booklet, two.
module Amoeba.Print.Riso
  ( RisoJob (..)
  , RisoPage (..)
  , RisoInk (..)
  , RisoOptions (..)
  , parseRisoJob
  , planRiso
  , risoKit
  , printOrder
  , Layout (..)
  , Place (..)
  , layoutOf
  , printed
  , compensated
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, safeInt)
import Amoeba.Print.Book
import Amoeba.Print.Color (Press (..))
import Amoeba.Print.Image
import Amoeba.Print.Kit
import Amoeba.Print.Lettering (lettering, letteringWidth)
import Amoeba.Print.Path (Point)
import Amoeba.Print.Pdf (PdfKind (..), pdfFile)
import Amoeba.Print.Png (pngFile)
import Amoeba.Print.Psd (greyPsd)
import Amoeba.Print.Raster (flattened, wholeLayer)
import Amoeba.Print.Separation
import Amoeba.Print.Sheet
import Control.Monad (forM_, unless, when)
import Data.Aeson (Key, Object, withObject, (.:), (.:?))
import Data.Aeson.Types (Parser, explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.List (sortOn)
import Data.Maybe (catMaybes, fromMaybe, isNothing)
import Data.Text (Text)
import qualified Data.Text as T
import Data.Word (Word8)
import Foreign.Storable (peekByteOff, pokeByteOff)

data RisoInk = RisoInk
  { inkFile :: Text -- ^ what file names call it
  , inkName :: Text
  , inkColour :: (Word8, Word8, Word8)
  , inkDensity :: Double
  }

data RisoPage = RisoPage
  { pageArt :: (Int, Int) -- ^ the picture's size in pixels
  , pageSmall :: (Int, Int) -- ^ the size of the copy the checks look at
  }

data RisoJob = RisoJob
  { risoName :: Text
  , risoPages :: [Maybe RisoPage] -- ^ from left to right; Nothing is a blank page
  , risoBook :: Maybe Book
  , risoInks :: [RisoInk] -- ^ one to four, in the project's order
  , risoLine :: Int -- ^ which of them prints line art; -1 for none
  , risoApart :: Bool -- ^ whether that ink, then the last, prints nothing else
  , risoPaper :: (Word8, Word8, Word8)
  , risoOptions :: RisoOptions
  }

-- | What the studio wants. The README says what each one does. Lengths are millimetres.
data RisoOptions = RisoOptions
  { risoSheet :: (Double, Double)
  , risoPrintable :: (Double, Double)
  , risoTrim :: (Double, Double)
  , risoFill :: Bool
  , risoBleed :: Double
  , risoPage :: Text
  , risoMarks :: Text
  , risoDpi :: Int
  , risoLimit :: Double
  , risoDots :: Bool
  , risoLines :: Double
  , risoGain :: Double
  , risoListed :: Bool
  , risoTongue :: Tongue
  , risoFiles :: [Text]
  }

parseRisoJob :: BL.ByteString -> Either ContractError RisoJob
parseRisoJob bytes = do
  (version, tongue, job) <- decodeWith parser bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  language <- maybe (badValue "options.language" "language must be one of en, ja, pt") pure (lookup tongue [("en", En), ("ja", Ja), ("pt", Pt)])
  let o = (risoOptions job) {risoTongue = language}
      inks = risoInks job
      from lo hi v = v >= lo && v <= hi
      sized at least most (w, h) = unless (from least most w && from least most h) $ badValue at (at <> " must be from " <> num 0 least <> " to " <> num 0 most <> " mm wide and high")
      pixelsIn at most (w, h) = unless (from 1 most w && from 1 most h) $ badValue at (at <> " must be from 1 to " <> T.pack (show most) <> " pixels wide and high")
      one at v allowed = unless (v `elem` allowed) $ badValue ("options." <> at) (at <> " must be one of " <> T.intercalate ", " allowed)
  unless (length (risoPages job) `elem` [1, 2] && not (null (pagesOf job))) $ badValue "pages" "pages must hold 1 or 2 pages, not all blank"
  forM_ (pagesOf job) $ \p -> pixelsIn "pages" 30000 (pageArt p) >> pixelsIn "pages.small" 1024 (pageSmall p)
  forM_ (risoBook job) $ \book -> do
    checkBook book
    unless (map isNothing (risoPages job) == map isNothing (snd (bookSides book !! bookSide book))) $ badValue "pages" "pages must be those of the book's side"
  unless (length inks >= 1 && length inks <= 4) $ badValue "inks" "inks must hold 1 to 4 inks"
  forM_ inks $ \i -> unless (from 0 1.3 (inkDensity i)) $ badValue "inks.density" "density must be from 0 to 1.3"
  unless (risoLine job >= -1 && risoLine job < length inks) $ badValue "linePlate" "linePlate must be -1 or the index of an ink"
  unless (if risoApart job then risoLine job == length inks - 1 && length inks > 1 else length inks < 4) $
    badValue "linesOnly" "the ink for lines only must be the last of several, and a fourth ink prints lines only"
  sized "options.sheet" 50 500 (risoSheet o)
  sized "options.printable" 50 500 (risoPrintable o)
  sized "options.trim" 20 500 (risoTrim o)
  unless (from 0 10 (risoBleed o)) $ badValue "options.bleed" "bleed must be from 0 to 10"
  one "page" (risoPage o) ["sheet", "printable", "bleed"]
  one "marks" (risoMarks o) ["none", "crop", "registration"]
  unless (from 150 600 (risoDpi o)) $ badValue "options.dpi" "dpi must be from 150 to 600"
  unless (from 0.5 1 (risoLimit o)) $ badValue "options.solidLimit" "solidLimit must be from 0.5 to 1"
  unless (from 20 200 (risoLines o)) $ badValue "options.lpi" "lpi must be from 20 to 200"
  unless (from 0 0.25 (risoGain o)) $ badValue "options.gain" "gain must be from 0 to 0.25"
  let done = job {risoName = fileStem "riso" (risoName job), risoOptions = o, risoInks = [k {inkFile = fileStem ("ink" <> T.pack (show i)) (inkFile k)} | (i, k) <- zip [1 :: Int ..] inks]}
  forM_ (layoutPlaces (layoutOf done (risoDpi o))) $ \Place {placeArt = (_, (w, h))} ->
    unless (from 1 40000 w && from 1 40000 h) $ badValue "pages" "the picture is too long and narrow for this size"
  pure done
  where
    parser = withObject "RisoJob" $ \o -> do
      options <- o .: "options"
      version <- explicitParseField safeInt o "version"
      tongue <- options .: "language" :: Parser Text
      job <-
        RisoJob
          <$> o .: "name"
          <*> (o .: "pages" >>= mapM (mapM page))
          <*> (o .:? "book" >>= mapM bookParser)
          <*> (o .: "inks" >>= mapM ink)
          <*> (fromIntegral <$> explicitParseField safeInt o "linePlate")
          <*> o .: "linesOnly"
          <*> o .: "paper"
          <*> choices options
      pure (version, tongue, job)
    page = withObject "RisoPage" $ \o -> RisoPage <$> whole o <*> (o .: "small" >>= whole)
    ink = withObject "RisoInk" $ \o -> RisoInk <$> o .: "file" <*> o .: "name" <*> o .: "rgb" <*> explicitParseField finiteNumber o "density"
    choices o =
      RisoOptions
        <$> size o "sheet"
        <*> size o "printable"
        <*> size o "trim"
        <*> o .: "fill"
        <*> explicitParseField finiteNumber o "bleed"
        <*> o .: "page"
        <*> o .: "marks"
        <*> (fromIntegral <$> explicitParseField safeInt o "dpi")
        <*> explicitParseField finiteNumber o "solidLimit"
        <*> o .: "dots"
        <*> explicitParseField finiteNumber o "lpi"
        <*> explicitParseField finiteNumber o "gain"
        <*> o .: "listed"
        <*> pure En
        <*> o .: "files"
    size :: Object -> Key -> Parser (Double, Double)
    size o at = o .: at >>= \s -> (,) <$> explicitParseField finiteNumber s "width" <*> explicitParseField finiteNumber s "height"
    whole s = (\w h -> (fromIntegral w, fromIntegral h)) <$> explicitParseField safeInt s "width" <*> explicitParseField safeInt s "height"

pagesOf :: RisoJob -> [RisoPage]
pagesOf = catMaybes . risoPages

-- Layout ---------------------------------------------------------------------

-- | Where everything lies on the page. Pixels count from the page's top left corner, millimetres from its lower left.
data Layout = Layout
  { layoutPage :: (Int, Int)
  , layoutPlaces :: [Place] -- ^ one for each page that is not blank
  , layoutTrim :: (Double, Double, Double, Double) -- ^ of the flat print, both pages of a booklet: left, bottom, right, top
  , layoutSheet :: (Double, Double) -- ^ the sheet as it lies: on its side for a wide print
  , layoutPrintable :: (Double, Double)
  }

data Place = Place
  { placeBox :: ((Int, Int), (Int, Int)) -- ^ where ink may go: the finished size and its bleed, in pixels
  , placeArt :: ((Int, Int), (Int, Int)) -- ^ the whole picture's place and size, in pixels
  }

-- | The finished size before folding.
flatSize :: RisoJob -> (Double, Double)
flatSize job = (fromIntegral (length (risoPages job)) * w, h)
  where
    (w, h) = risoTrim (risoOptions job)

layoutOf :: RisoJob -> Int -> Layout
layoutOf job dpi = Layout page [placeOf i p | (i, Just p) <- zip [0 ..] (risoPages job)] trim sheet printable
  where
    o = risoOptions job
    k = fromIntegral dpi / 25.4 :: Double
    count = length (risoPages job)
    (tw, th) = risoTrim o
    (fw, fh) = flatSize job
    turned (a, b) = if fw > fh then (max a b, min a b) else (min a b, max a b)
    sheet = turned (risoSheet o)
    printable = turned (risoPrintable o)
    bleed = bleedOf o
    (pw, ph) = case risoPage o of
      "bleed" -> (fw + 2 * bleed, fh + 2 * bleed)
      "printable" -> printable
      _ -> sheet
    page@(pageW, pageH) = (max 1 (round (pw * k)), max 1 (round (ph * k)))
    trim = ((mm pageW - fw) / 2, (mm pageH - fh) / 2, (mm pageW + fw) / 2, (mm pageH + fh) / 2)
    mm n = fromIntegral n / k
    -- A page's picture may run over the fold, and a page over the sheet's edge; the box cuts off what does.
    outer total span_ = let size = round (span_ * k); from = (total - size) `div` 2 in (from, size) :: (Int, Int)
    placeOf i p = Place ((x0, y0), (x1 - x0, y1 - y0)) ((ox + (ow - sw) `div` 2, oy + (oh - sh) `div` 2), (sw, sh))
      where
        (middle, ow) = outer pageW (tw + 2 * bleed)
        ox = middle + round (fromIntegral (2 * i + 1 - count) * tw * k / 2)
        (oy, oh) = outer pageH (th + 2 * bleed)
        fold = pageW `div` 2
        (x0, x1) = (max (if i > 0 then fold else 0) ox, min (if i < count - 1 then fold else pageW) (ox + ow))
        (y0, y1) = (max 0 oy, min pageH (oy + oh))
        (aw, ah) = pageArt p
        scale = (if risoFill o then max else min) (fromIntegral ow / fromIntegral aw) (fromIntegral oh / fromIntegral ah) :: Double
        (sw, sh) = (max 1 (round (fromIntegral aw * scale)), max 1 (round (fromIntegral ah * scale)))

-- | Bleed is for a picture that runs over the edge.
bleedOf :: RisoOptions -> Double
bleedOf o = if risoFill o then risoBleed o else 0

-- | The order the inks go through the machine in: the lightest first and the one with the line art last, or as listed.
printOrder :: RisoJob -> [Int]
printOrder job
  | risoListed (risoOptions job) = [0 .. length inks - 1]
  | otherwise = sortOn (\i -> (i == risoLine job, negate (light (inkColour (inks !! i))))) [0 .. length inks - 1]
  where
    inks = risoInks job
    light (r, g, b) = 0.2126 * linear r + 0.7152 * linear g + 0.0722 * linear b

linear :: Word8 -> Double
linear v = (fromIntegral v / 255) ** 2.2

tableOf :: Int -> RisoJob -> Table
tableOf n job = inkTable n [(linear r, linear g, linear b) | RisoInk {inkColour = (r, g, b)} <- (if risoApart job then init else id) (risoInks job)]

-- | One ink's plate where it falls on the page.
platePage :: RisoJob -> Table -> (Place, Guide, Image) -> Int -> ((Int, Int), Image)
platePage job table (place, guide, original) c = ((left, top), platePixels table guide (risoLine job) density (risoLimit o) c (left - ax, top - ay) (aw, ah) shown)
  where
    o = risoOptions job
    density = inkDensity (risoInks job !! c)
    ((bx, by), (bw, bh)) = placeBox place
    ((ax, ay), (aw, ah)) = placeArt place
    (left, top) = (max bx ax, max by ay)
    size = (min (bx + bw) (ax + aw) - left, min (by + bh) (ay + ah) - top)
    shown = part (left - ax, top - ay) size (resample False (aw, ah) original)

guideOf :: RisoJob -> Table -> Int -> Place -> Image -> Guide
guideOf job table dpi place original = guideFor table (map inkDensity (risoInks job)) (risoLine job) (risoApart job) (risoLimit (risoOptions job)) radius small
  where
    (w, h) = (imageWidth original, imageHeight original)
    k = min 1 (1024 / fromIntegral (max w h)) :: Double
    small = held (resample False (max 1 (round (fromIntegral w * k)), max 1 (round (fromIntegral h * k))) original)
    -- A large area is one that a disc of 10 mm fits in.
    wide = fromIntegral (fst (snd (placeArt place))) / fromIntegral dpi * 25.4 :: Double
    radius = 5 * fromIntegral (imageWidth small) / wide

-- | What a machine makes of a tone, from 0 to 1, when a half comes out darker by `gain`.
printed :: Double -> Double -> Double
printed gain t = t + 4 * gain * t * (1 - t)

-- | The tone that comes out as the one that is wanted: `printed` backwards.
compensated :: Double -> Double -> Double
compensated gain v
  | gain < 1e-6 = v
  | otherwise = (b - sqrt (max 0 (b * b - 16 * gain * v))) / (8 * gain)
  where
    b = 1 + 4 * gain

-- Checks ---------------------------------------------------------------------

-- | The checks, and how much of the finished area each ink covers, in percent.
planRiso :: RisoJob -> B.ByteString -> Either ContractError ([Check], [Double])
planRiso job small
  | B.length small /= last starts = Left (ContractError BadValue "small" "small's pixels must be 4 bytes for each")
  | otherwise = Right (general ++ concatMap ofInk (printOrder job), map share cover)
  where
    starts = scanl (+) 0 [4 * w * h | RisoPage {pageSmall = (w, h)} <- pagesOf job]
    o = risoOptions job
    dpi = 100
    layout = layoutOf job dpi
    table = tableOf 17 job
    mm n = fromIntegral n * 25.4 / fromIntegral dpi :: Double
    (sheetW, sheetH) = layoutSheet layout
    (pageW, pageH) = layoutPage layout
    -- The copies' pixels that print, with their distance from the sheet's middle.
    cells =
      [ (start + 4 * (j * w + i), mm (2 * x - pageW) / 2, mm (2 * y - pageH) / 2)
      | (start, RisoPage {pageSmall = (w, h)}, Place ((bx, by), (bw, bh)) ((ax, ay), (aw, ah))) <- zip3 starts (pagesOf job) (layoutPlaces layout)
      , j <- [0 .. h - 1]
      , let y = ay + (2 * j + 1) * ah `div` (2 * h)
      , y >= by && y < by + bh
      , i <- [0 .. w - 1]
      , let x = ax + (2 * i + 1) * aw `div` (2 * w)
      , x >= bx && x < bx + bw
      ]
    cover = [[(tone c at, x, y) | (at, x, y) <- cells] | c <- [0 .. length (risoInks job) - 1]]
    tone c at
      | c == risoLine job && lineOf r g b > 0.5 = min 1 density
      | otherwise = min 1 (realToFrac (coverageOf table c r g b) * density)
      where
        density = inkDensity (risoInks job !! c)
        alpha = channel 3
        channel n = fromIntegral (BU.unsafeIndex small (at + n)) / 255 :: Float
        over n = channel n * alpha + 1 - alpha
        (r, g, b) = (over 0, over 1, over 2)
    percent vs = if null vs then 0 else 100 * sum vs / fromIntegral (length vs) :: Double
    -- A blank page beside a printed one takes no ink either.
    share vs = percent [v | (v, _, _) <- vs] * fromIntegral (length (pagesOf job)) / fromIntegral (length (risoPages job))
    ofInk c =
      [ Check code v (Just (inkName (risoInks job !! c)))
      | (code, v, True) <-
          [ ("empty", total, total < 0.05)
          , ("dense", total, total > 60)
          , ("faint", faint, faint > 10)
          , ("centre", middle, middle > 50 && c /= last (printOrder job))
          , ("lead", ends, ends > 50)
          ]
      ]
      where
        vs = cover !! c
        total = share vs
        faint = percent [if v > 0.015 && v < 0.1 then 1 else 0 | (v, _, _) <- vs]
        -- The sheet goes in by one of its short ends.
        along (x, y) = if sheetW > sheetH then x else y
        aside (x, y) = if sheetW > sheetH then y else x
        middle = percent [v | (v, x, y) <- vs, abs (aside (x, y)) < 15]
        ends = min (end negate) (end id)
        end side = percent [v | (v, x, y) <- vs, side (along (x, y)) > max sheetW sheetH / 2 - 50]
    (tw, th) = flatSize job
    (freeW, freeH) = layoutPrintable layout
    bleed = bleedOf o
    reach = if risoMarks o == "none" || risoPage o == "bleed" then bleed else max bleed (bleed + 7)
    past extra = max (tw + 2 * extra - freeW) (th + 2 * extra - freeH) / 2
    general =
      [check "lowResolution" own | let own = ownDpi job, own < 240]
        ++ (if past bleed > 0.05 then [check "outside" (past bleed)] else [check "marksOutside" (past reach) | past reach > 0.05])
        ++ [check "noBleed" bleed | risoFill o, bleed < 3, tw < sheetW - 0.5 || th < sheetH - 0.5]

-- | How many of the pictures' own pixels come to an inch, for the coarsest of them.
ownDpi :: RisoJob -> Double
ownDpi job = minimum [100 * fromIntegral (fst (pageArt p)) / fromIntegral (fst (snd (placeArt place))) | (p, place) <- zip (pagesOf job) (layoutPlaces (layoutOf job 100))]

-- Files ----------------------------------------------------------------------

risoKit :: RisoJob -> ([Check], [Double]) -> [Image] -> Kit
risoKit job (found, shares) originals = Kit found (concat (map ofInk (zip [1 ..] (printOrder job))) ++ others)
  where
    o = risoOptions job
    dpi = risoDpi o
    file name code parts = [(sideStem job <> name, parts) | code `elem` risoFiles o]
    -- For the whole job, not for one side of it.
    once name code parts = [(risoName job <> "_" <> name, parts) | code `elem` risoFiles o, maybe True ((== 0) . bookSide) (risoBook job)]
    table = tableOf 33 job
    layout = layoutOf job dpi
    at' resolution = [(place, guideOf job table resolution place original, original) | (place, original) <- zip (layoutPlaces (layoutOf job resolution)) originals]
    pictures = at' dpi
    black = Ink Nothing (0, 0, 0, 255) (0, 0, 0)

    sheetAt resolution at = Sheet resolution (layoutPage at) (layoutTrim at)
    marksOn at ink = [Marks (Stroke ink 0.1) (marks (risoMarks o) (bleedOf o) (layoutTrim at) ++ folds (bleedOf o) at) | risoMarks o /= "none", risoPage o /= "bleed"]
    folds bleed at = let (l, b, r, t) = layoutTrim at; (x, gap) = ((l + r) / 2, max 2 bleed) in concat [[[(x, b - gap - 5), (x, b - gap)], [(x, t + gap), (x, t + gap + 5)]] | length (risoPages job) > 1]
    plate c = [(at, dotted c (lightened tones)) | picture <- pictures, let (at, tones) = platePage job table picture c]
    lightened
      | risoGain o > 0 = pixels 1 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 0 . BU.unsafeIndex lighter . fromIntegral)
      | otherwise = id
    lighter = B.pack [round (255 * compensated (risoGain o) (fromIntegral v / 255)) | v <- [0 .. 255 :: Int]]
    dotted c
      | risoDots o = screened (fromIntegral dpi / risoLines o) (angleOf c)
      | otherwise = id
    -- The darkest ink at 45 degrees, where the eye sees dots least, the others 30 degrees away from it.
    -- An ink for lines alone has next to no dots.
    angleOf c = fromMaybe 45 (lookup c (zip (reverse (printOrder job)) ([0 | risoApart job] ++ [45, 75, 15])))
    pageOf plates = sheetAt dpi layout [Layer "Ink" content | content <- [Tint at black tones | (at, tones) <- plates] ++ marksOn layout black]
    grey sheet = flattened Grey (sheet {sheetLayers = []}) (map layerContent (sheetLayers sheet))

    ofInk (order, c) =
      file (stem <> ".pdf") "pdf" (pdfFile FlatX1a Fogra39 Grey (risoName job <> " " <> inkName ink) [page])
        ++ file (stem <> ".psd") "psd" (greyPsd dpi (grey page))
        ++ file (stem <> ".png") "png" (pngFile dpi (grey page))
      where
        ink = risoInks job !! c
        stem = T.pack (show (order :: Int)) <> "_" <> inkFile ink
        -- Kept while this ink's files are written.
        page = pageOf [(at, held tones) | (at, tones) <- plate c]

    others =
      file "all-inks.pdf" "together" (pdfFile FlatX1a Fogra39 Grey (risoName job) [pageOf (plate c) | c <- printOrder job])
        ++ file "proof.png" "proof" (pngFile 150 proof)
        ++ once "steps.pdf" "steps" (pdfFile FlatX1a Fogra39 Grey (risoName job <> " tone steps") [steps])
        ++ once "info.txt" "info" (sheetText (factSheet job found shares (map fst (concat (map ofInk (zip [1 ..] (printOrder job))) ++ file "all-inks.pdf" "together" []))))
    steps = sheetAt dpi layout [Layer "Ink" (Tint (0, 0) black (dotted (last (printOrder job)) (stepWedge dpi (layoutPage layout)))), Layer "Ink" (Marks (Stroke black 0.2) (stepNames dpi (layoutPage layout)))]

    -- The inks over each other on the paper, without the machine's flaws.
    proof = foldl laid paper (printOrder job)
      where
        at = layoutOf job 150
        (r, g, b) = risoPaper job
        paper = placed (layoutPage at) [r, g, b] (0, 0) (Image 0 0 3 (\_ _ -> B.empty))
        small = at' 150
        laid below c = pixels2 3 (over (inkColour (risoInks job !! c))) below (inkOn c)
        inkOn c =
          plane 1 (flattenedInk (sheetAt 150 at []) ([Tint place black tones | picture <- small, let (place, tones) = platePage job table picture c] ++ marksOn at black))
        flattenedInk sheet contents = foldl1 (pixels2 2 strongest) (map (wholeLayer Grey sheet) contents)
        strongest p q to = do
          a <- peekByteOff p 1 :: IO Word8
          z <- peekByteOff q 1 :: IO Word8
          pokeByteOff to 0 (0 :: Word8) >> pokeByteOff to 1 (max a z)
        -- Each channel under an ink: what is left of every tone at every coverage, from a table.
        over (ir, ig, ib) = \p q to -> do
          v <- peekByteOff q 0 :: IO Word8
          let left i = (peekByteOff p i :: IO Word8) >>= \u -> pokeByteOff to i (BU.unsafeIndex mixed ((i * 256 + fromIntegral v) * 256 + fromIntegral u))
          left 0 >> left 1 >> left 2
          where
            !mixed = B.pack [round (fromIntegral u * factor) | ink <- [ir, ig, ib], v <- [0 .. 255 :: Int], let factor = (1 - fromIntegral v / 255 * (1 - linear ink)) ** (1 / 2.2), u <- [0 .. 255 :: Int]]

-- | Crop marks outside the bleed, and crosses in circles halfway along every side.
marks :: Text -> Double -> (Double, Double, Double, Double) -> [[Point]]
marks kind bleed (l, b, r, t) = crop ++ (if kind == "registration" then concatMap target [(l - away, my), (r + away, my), (mx, b - away), (mx, t + away)] else [])
  where
    gap = max 2 bleed
    crop = concat [[[(x + s * gap, y), (x + s * (gap + 5), y)], [(x, y + u * gap), (x, y + u * (gap + 5))]] | (x, s) <- [(l, -1), (r, 1)], (y, u) <- [(b, -1), (t, 1)]]
    away = gap + 3
    (mx, my) = ((l + r) / 2, (b + t) / 2)
    target (x, y) = [[(x - 2.5, y), (x + 2.5, y)], [(x, y - 2.5), (x, y + 2.5)], [(x + 1.5 * cos a, y + 1.5 * sin a) | i <- [0 .. 32 :: Int], let a = fromIntegral i * pi / 16]]

-- | The start of the names of the files of one side.
sideStem :: RisoJob -> Text
sideStem job = risoName job <> maybe "_" (\b -> "_" <> (sideNames b !! bookSide b) <> "_") (risoBook job)

-- | Tones to print, scan and measure, in percent, six to a row.
stepTones :: [Int]
stepTones = [0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70, 75, 80, 85, 90, 95, 100]

-- | Each tone's patch in the middle of a page: its left and top edge in millimetres from the page's top left corner.
stepPlaces :: Int -> (Int, Int) -> [(Double, Double, Int)]
stepPlaces dpi (w, h) = [(mm w / 2 - 66 + 22 * fromIntegral (i `mod` 6), mm h / 2 - 54 + 27 * fromIntegral (i `div` 6), tone) | (i, tone) <- zip [0 :: Int ..] stepTones]
  where
    mm n = fromIntegral n * 25.4 / fromIntegral dpi

stepWedge :: Int -> (Int, Int) -> Image
stepWedge dpi size@(w, h) = Image w h 1 (\y n -> B.concat (map row [y .. y + n - 1]))
  where
    px v = round (v * fromIntegral dpi / 25.4) :: Int
    row j = B.take w (go 0 [(px x, px (x + 20), byteOf tone) | (x, y, tone) <- stepPlaces dpi size, j >= px y, j < px (y + 20)])
    go at ((from, to, v) : rest) = let from' = max at from; to' = max from' to in B.concat [B.replicate (from' - at) 0, B.replicate (to' - from') v, go to' rest]
    go at [] = B.replicate (max 0 (w - at)) 0
    byteOf tone = fromIntegral ((tone * 255 + 50) `div` 100)

stepNames :: Int -> (Int, Int) -> [[Point]]
stepNames dpi size@(_, h) = concat [lettering (x + 10 - letteringWidth 2.5 name / 2, high - y - 23.5) 2.5 name | (x, y, tone) <- stepPlaces dpi size, let name = show tone ++ "%"]
  where
    high = fromIntegral h * 25.4 / fromIntegral dpi

-- Words ----------------------------------------------------------------------

factSheet :: RisoJob -> [Check] -> [Double] -> [Text] -> [Text]
factSheet job found shares files =
  [ s "Riso print: " "Impressão em riso: " <> risoName job
  , ""
  , s "Finished size" "Tamanho final" <> ": " <> size (risoTrim o)
  ]
    ++ foldMap bookWords (risoBook job)
    ++
  [ s "Sheet" "Folha" <> ": " <> size (layoutSheet layout) <> s ", printable area " ", área imprimível " <> size (layoutPrintable layout)
  , s "Bleed" "Sangria" <> ": " <> (if risoFill o && risoBleed o > 0 then num 1 (risoBleed o) <> s " mm on every side" " mm de cada lado" else s "none" "nenhuma")
  , s "Page in the files" "Página nos arquivos" <> ": " <> case risoPage o of
      "bleed" -> s "the finished size and its bleed" "o tamanho final com a sangria"
      "printable" -> s "the printable area" "a área imprimível"
      _ -> s "the whole sheet" "a folha inteira"
  , s "Marks" "Marcas" <> ": " <> case if risoPage o == "bleed" then "none" else risoMarks o of
      "crop" -> s "crop marks" "marcas de corte"
      "registration" -> s "crop and registration marks" "marcas de corte e de registro"
      _ -> s "none" "nenhuma"
  , s "Resolution" "Resolução" <> ": " <> T.pack (show (risoDpi o)) <> " dpi. " <> s "The picture itself has " "A imagem em si tem " <> num 0 (ownDpi job) <> " dpi" <> s " at this size." " neste tamanho."
  , s "Tones" "Tons" <> ": " <> if risoDots o
      then s "already in dots, " "já em pontos, " <> num 0 (risoLines o) <> s " lines per inch. Print them as line art, without another screen." " linhas por polegada. Imprimir como traço, sem outra retícula."
      else s "continuous grey. The machine makes the screen: " "cinza contínuo. A máquina faz a retícula: " <> s "choose grain or dots with me." "combinar comigo se é grão ou ponto."
  , s "Large solids" "Chapados grandes" <> ": " <> if risoLimit o < 1 then s "at most " "no máximo " <> num 0 (100 * risoLimit o) <> s "%. Lines and small shapes stay at 100%." "%. Linhas e formas pequenas ficam em 100%." else s "not reduced" "sem redução"
  ]
    ++ [s "Dot gain" "Ganho de ponto" <> ": " <> s "the files are lighter to make up for a 50% tone that prints as " "os arquivos estão mais claros para compensar um tom de 50% que sai como " <> num 0 (100 * printed (risoGain o) 0.5) <> "%." | risoGain o > 0]
    ++
  [ ""
  , s "Inks, in printing order" "Cores, na ordem de impressão" <> maybe "" (const (s " (shares of the first side)" " (parcelas do primeiro lado)")) (risoBook job)
  ]
    ++ [ num 0 (fromIntegral n) <> ". " <> inkName ink <> ": " <> num 0 (shares !! c) <> s "% of the print" "% da impressão" <> (if c == risoLine job then s ", carries the line art" ", leva o traço" else "")
       | (n, c) <- zip [1 :: Int ..] (printOrder job)
       , let ink = risoInks job !! c
       ]
    ++ [ ""
       , s "Quantity" "Quantidade" <> ": ____"
       , s "Paper and weight" "Papel e gramatura" <> ": ____"
       ]
    ++ (if null found then [] else ["", s "To look at before printing" "Para conferir antes de imprimir"] ++ map (("- " <>) . checkWords tongue) found)
    ++ ["", s "Files" "Arquivos"]
    ++ (if null files then [] else ["- " <> f | f <- files] ++ [s "  Black is where the ink goes. All pages have the same size: at 100% they line up." "  Preto é onde a tinta entra. Todas as páginas têm o mesmo tamanho: a 100% elas se alinham."])
    ++ [s "  The other sides have the same files: " "  Os outros lados têm os mesmos arquivos: " <> T.intercalate ", " (drop 1 (sideNames b)) <> "." | Just b <- [risoBook job], not (null files)]
    ++ ["- " <> risoName job <> "_steps.pdf: " <> s "tone steps for each ink. Printed and measured, they show how much darker the machine prints." "escala de tons para cada cor. Impressa e medida, mostra quanto a máquina escurece." | "steps" `elem` risoFiles o]
    ++ ["- " <> sideStem job <> "proof.png: " <> s "how the inks should look together. Do not print from it." "como as cores devem ficar juntas. Não imprimir a partir dela." | "proof" `elem` risoFiles o]
    ++ ["", s "Everything in the files is pixels, type included." "Tudo nos arquivos é imagem em pixels, inclusive textos."]
  where
    o = risoOptions job
    tongue = risoTongue o
    s = said tongue
    layout = layoutOf job (risoDpi o)
    size (w, h) = num 1 w <> " x " <> num 1 h <> " mm"
    whole n = T.pack (show (n :: Int))
    bookWords b
      | bookFolded b =
          [ s "Booklet" "Livreto" <> ": " <> whole (bookPages b) <> s " pages on " " páginas em " <> whole (sheetsOf b) <> s " sheet(s), printed on both sides, folded in the middle and stapled" " folha(s), impressas nos dois lados, dobradas ao meio e grampeadas"
          , s "Reading direction" "Sentido de leitura" <> ": " <> if bookRightToLeft b then s "right to left, bound on the right" "da direita para a esquerda, lombada à direita" else s "left to right, bound on the left" "da esquerda para a direita, lombada à esquerda"
          , s "Turn the sheets over by the short edge: 1front and 1back are the two sides of the outer sheet." "Virar as folhas pelo lado curto: 1front e 1back são os dois lados da folha de fora."
          ]
      | otherwise = [s "Sides" "Lados" <> ": " <> whole (bookPages b) <> s ", front and back of " ", frente e verso de " <> whole (sheetsOf b) <> s " sheet(s). Turn them over like the page of a book: 1front and 1back are the two sides of one sheet." " folha(s). Virar como a página de um livro: 1front e 1back são os dois lados da mesma folha."]

checkWords :: Tongue -> Check -> Text
checkWords tongue (Check code v named) = case code of
  "lowResolution" -> s ("The picture has only " <> num 0 v <> " dpi at this size; studios ask for 300 or more.") ("A imagem tem só " <> num 0 v <> " dpi neste tamanho; os estúdios pedem 300 ou mais.")
  "outside" -> s ("The print goes " <> num 1 v <> " mm past the printable area.") ("A impressão passa " <> num 1 v <> " mm da área imprimível.")
  "marksOutside" -> s "The marks fall outside the printable area." "As marcas ficam fora da área imprimível."
  "noBleed" -> s "The print is trimmed with less than 3 mm of bleed; a white edge may show." "A impressão é refilada com menos de 3 mm de sangria; pode aparecer uma borda branca."
  "empty" -> ink <> s ": nearly nothing prints in this ink." ": quase nada é impresso nesta cor."
  "dense" -> ink <> s (" covers " <> num 0 v <> "% of the print; that much ink dries slowly and marks other sheets.") (" cobre " <> num 0 v <> "% da impressão; tanta tinta demora a secar e marca as outras folhas.")
  "faint" -> ink <> s (": " <> num 0 v <> "% of the print has tones under 10%, which may not show.") (": " <> num 0 v <> "% da impressão tem tons abaixo de 10%, que podem sumir.")
  "centre" -> ink <> s " is heavy along the middle of the sheet, where the rollers may leave tire marks." " é pesada no meio da folha, onde os rolos podem deixar marcas."
  "lead" -> ink <> s " is heavy at both ends of the sheet; paper with a lot of ink on its leading end may jam." " é pesada nas duas pontas da folha; papel com muita tinta na ponta de entrada pode enroscar."
  _ -> code
  where
    s = said tongue
    ink = fromMaybe "" named
