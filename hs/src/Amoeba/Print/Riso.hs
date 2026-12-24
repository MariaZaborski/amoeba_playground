{-# LANGUAGE OverloadedStrings #-}

-- | The kit for a riso studio ("Print kits" in contract/README.md): one grey page per ink at print size, black where
-- the ink goes, with a proof in color and a sheet of facts.
module Amoeba.Print.Riso
  ( RisoJob (..)
  , RisoInk (..)
  , RisoOptions (..)
  , parseRisoJob
  , planRiso
  , risoKit
  , printOrder
  , Layout (..)
  , layoutOf
  , platePage
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, safeInt)
import Amoeba.Print.Image
import Amoeba.Print.Kit
import Amoeba.Print.Path (Point)
import Amoeba.Print.Pdf (PdfKind (..), pdfFile)
import Amoeba.Print.Png (pngFile)
import Amoeba.Print.Psd (greyPsd)
import Amoeba.Print.Raster (flattened, wholeLayer)
import Amoeba.Print.Separation
import Amoeba.Print.Sheet
import Control.Monad (forM_, unless, when)
import Data.Aeson (Key, Object, withObject, (.:))
import Data.Aeson.Types (Parser, explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import qualified Data.ByteString.Unsafe as BU
import Data.List (sortOn)
import Data.Maybe (fromMaybe)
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

data RisoJob = RisoJob
  { risoName :: Text
  , risoArt :: (Int, Int) -- ^ the picture's size in pixels
  , risoSmall :: (Int, Int) -- ^ the size of the copy the checks look at
  , risoInks :: [RisoInk] -- ^ one to three, in the project's order
  , risoLine :: Int -- ^ which of them prints line art; -1 for none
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
  pixelsIn "picture" 30000 (risoArt job)
  pixelsIn "small" 1024 (risoSmall job)
  unless (length inks >= 1 && length inks <= 3) $ badValue "inks" "inks must hold 1 to 3 inks"
  forM_ inks $ \i -> unless (from 0 1.3 (inkDensity i)) $ badValue "inks.density" "density must be from 0 to 1.3"
  unless (risoLine job >= -1 && risoLine job < length inks) $ badValue "linePlate" "linePlate must be -1 or the index of an ink"
  sized "options.sheet" 50 500 (risoSheet o)
  sized "options.printable" 50 500 (risoPrintable o)
  sized "options.trim" 20 500 (risoTrim o)
  unless (from 0 10 (risoBleed o)) $ badValue "options.bleed" "bleed must be from 0 to 10"
  one "page" (risoPage o) ["sheet", "printable", "bleed"]
  one "marks" (risoMarks o) ["none", "crop", "registration"]
  unless (from 150 600 (risoDpi o)) $ badValue "options.dpi" "dpi must be from 150 to 600"
  unless (from 0.5 1 (risoLimit o)) $ badValue "options.solidLimit" "solidLimit must be from 0.5 to 1"
  unless (from 20 200 (risoLines o)) $ badValue "options.lpi" "lpi must be from 20 to 200"
  let done = job {risoName = fileStem "riso" (risoName job), risoOptions = o, risoInks = [k {inkFile = fileStem ("ink" <> T.pack (show i)) (inkFile k)} | (i, k) <- zip [1 :: Int ..] inks]}
      (_, (w, h)) = layoutArt (layoutOf done (risoDpi o))
  unless (from 1 40000 w && from 1 40000 h) $ badValue "picture" "the picture is too long and narrow for this size"
  pure done
  where
    parser = withObject "RisoJob" $ \o -> do
      options <- o .: "options"
      version <- explicitParseField safeInt o "version"
      tongue <- options .: "language" :: Parser Text
      job <-
        RisoJob
          <$> o .: "name"
          <*> whole o "picture"
          <*> whole o "small"
          <*> (o .: "inks" >>= mapM ink)
          <*> (fromIntegral <$> explicitParseField safeInt o "linePlate")
          <*> o .: "paper"
          <*> choices options
      pure (version, tongue, job)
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
        <*> o .: "listed"
        <*> pure En
        <*> o .: "files"
    size :: Object -> Key -> Parser (Double, Double)
    size o at = o .: at >>= \s -> (,) <$> explicitParseField finiteNumber s "width" <*> explicitParseField finiteNumber s "height"
    whole o at = o .: at >>= \s -> (\w h -> (fromIntegral w, fromIntegral h)) <$> explicitParseField safeInt s "width" <*> explicitParseField safeInt s "height"

-- Layout ---------------------------------------------------------------------

-- | Where everything lies on the page. Pixels count from the page's top left corner, millimetres from its lower left.
data Layout = Layout
  { layoutPage :: (Int, Int)
  , layoutBox :: ((Int, Int), (Int, Int)) -- ^ where ink may go: the finished size and its bleed, in pixels
  , layoutArt :: ((Int, Int), (Int, Int)) -- ^ the whole picture's place and size, in pixels
  , layoutTrim :: (Double, Double, Double, Double) -- ^ left, bottom, right, top
  , layoutSheet :: (Double, Double) -- ^ the sheet as it lies: on its side for a wide print
  , layoutPrintable :: (Double, Double)
  }

layoutOf :: RisoJob -> Int -> Layout
layoutOf job dpi = Layout page box art trim sheet printable
  where
    o = risoOptions job
    k = fromIntegral dpi / 25.4 :: Double
    (tw, th) = risoTrim o
    turned (a, b) = if tw > th then (max a b, min a b) else (min a b, max a b)
    sheet = turned (risoSheet o)
    printable = turned (risoPrintable o)
    -- Bleed is for a picture that runs over the edge.
    bleed = if risoFill o then risoBleed o else 0
    (pw, ph) = case risoPage o of
      "bleed" -> (tw + 2 * bleed, th + 2 * bleed)
      "printable" -> printable
      _ -> sheet
    page@(pageW, pageH) = (max 1 (round (pw * k)), max 1 (round (ph * k)))
    trim = ((mm pageW - tw) / 2, (mm pageH - th) / 2, (mm pageW + tw) / 2, (mm pageH + th) / 2)
    mm n = fromIntegral n / k
    -- The box may stick out of the page; what does is cut off.
    outer total span_ = let size = round (span_ * k); from = (total - size) `div` 2 in (from, size) :: (Int, Int)
    (ox, ow) = outer pageW (tw + 2 * bleed)
    (oy, oh) = outer pageH (th + 2 * bleed)
    (x0, y0) = (max 0 ox, max 0 oy)
    box = ((x0, y0), (min pageW (ox + ow) - x0, min pageH (oy + oh) - y0))
    (aw, ah) = risoArt job
    scale = (if risoFill o then max else min) (fromIntegral ow / fromIntegral aw) (fromIntegral oh / fromIntegral ah) :: Double
    (sw, sh) = (max 1 (round (fromIntegral aw * scale)), max 1 (round (fromIntegral ah * scale)))
    art = ((ox + (ow - sw) `div` 2, oy + (oh - sh) `div` 2), (sw, sh))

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
tableOf n job = inkTable n [(linear r, linear g, linear b) | RisoInk {inkColour = (r, g, b)} <- risoInks job]

-- | One ink's plate where it falls on the page.
platePage :: RisoJob -> Table -> Guide -> Layout -> Image -> Int -> ((Int, Int), Image)
platePage job table guide layout original c = ((left, top), platePixels table guide (risoLine job) density (risoLimit o) c (left - ax, top - ay) (aw, ah) shown)
  where
    o = risoOptions job
    density = inkDensity (risoInks job !! c)
    ((bx, by), (bw, bh)) = layoutBox layout
    ((ax, ay), (aw, ah)) = layoutArt layout
    (left, top) = (max bx ax, max by ay)
    size = (min (bx + bw) (ax + aw) - left, min (by + bh) (ay + ah) - top)
    shown = part (left - ax, top - ay) size (resample False (aw, ah) original)

guideOf :: RisoJob -> Table -> Layout -> Int -> Image -> Guide
guideOf job table layout dpi original = guideFor table (map inkDensity (risoInks job)) (risoLine job) (risoLimit (risoOptions job)) radius small
  where
    (w, h) = risoArt job
    k = min 1 (1024 / fromIntegral (max w h)) :: Double
    small = held (resample False (max 1 (round (fromIntegral w * k)), max 1 (round (fromIntegral h * k))) original)
    -- A large area is one that a disc of 10 mm fits in.
    printed = fromIntegral (fst (snd (layoutArt layout))) / fromIntegral dpi * 25.4 :: Double
    radius = 5 * fromIntegral (imageWidth small) / printed

-- Checks ---------------------------------------------------------------------

-- | The checks, and how much of the finished area each ink covers, in percent.
planRiso :: RisoJob -> B.ByteString -> Either ContractError ([Check], [Double])
planRiso job small
  | B.length small /= 4 * w * h = Left (ContractError BadValue "small" "small's pixels must be 4 bytes for each")
  | otherwise = Right (general ++ concatMap ofInk (printOrder job), map share cover)
  where
    (w, h) = risoSmall job
    o = risoOptions job
    dpi = 100
    layout = layoutOf job dpi
    table = tableOf 17 job
    mm n = fromIntegral n * 25.4 / fromIntegral dpi :: Double
    ((ax, ay), (aw, ah)) = layoutArt layout
    ((bx, by), (bw, bh)) = layoutBox layout
    (sheetW, sheetH) = layoutSheet layout
    (pageW, pageH) = layoutPage layout
    -- The copy's pixels that print, with their distance from the sheet's middle.
    cells =
      [ (j * w + i, mm (2 * x - pageW) / 2, mm (2 * y - pageH) / 2)
      | j <- [0 .. h - 1]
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
        channel n = fromIntegral (BU.unsafeIndex small (4 * at + n)) / 255 :: Float
        over n = channel n * alpha + 1 - alpha
        (r, g, b) = (over 0, over 1, over 2)
    percent vs = if null vs then 0 else 100 * sum vs / fromIntegral (length vs) :: Double
    share vs = percent [v | (v, _, _) <- vs]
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
    (tw, th) = risoTrim o
    (freeW, freeH) = layoutPrintable layout
    bleed = if risoFill o then risoBleed o else 0
    reach = if risoMarks o == "none" || risoPage o == "bleed" then bleed else max bleed (bleed + 7)
    past extra = max (tw + 2 * extra - freeW) (th + 2 * extra - freeH) / 2
    general =
      [check "lowResolution" own | let own = ownDpi job, own < 240]
        ++ (if past bleed > 0.05 then [check "outside" (past bleed)] else [check "marksOutside" (past reach) | past reach > 0.05])
        ++ [check "noBleed" bleed | risoFill o, bleed < 3, tw < sheetW - 0.5 || th < sheetH - 0.5]

-- | How many of the picture's own pixels come to an inch.
ownDpi :: RisoJob -> Double
ownDpi job = 100 * fromIntegral (fst (risoArt job)) / fromIntegral (fst (snd (layoutArt (layoutOf job 100))))

-- Files ----------------------------------------------------------------------

risoKit :: RisoJob -> ([Check], [Double]) -> Image -> Kit
risoKit job (found, shares) original = Kit found (concat (map ofInk (zip [1 ..] (printOrder job))) ++ others)
  where
    o = risoOptions job
    dpi = risoDpi o
    file name code parts = [(risoName job <> "_" <> name, parts) | code `elem` risoFiles o]
    table = tableOf 33 job
    layout = layoutOf job dpi
    guide = guideOf job table layout dpi original
    black = Ink Nothing (0, 0, 0, 255) (0, 0, 0)

    sheetAt resolution at = Sheet resolution (layoutPage at) (layoutTrim at)
    marksOn at ink = [Marks (Stroke ink 0.1) (marks (risoMarks o) (if risoFill o then risoBleed o else 0) (layoutTrim at)) | risoMarks o /= "none", risoPage o /= "bleed"]
    plate c = let (at, tones) = platePage job table guide layout original c in (at, dotted c tones)
    dotted c
      | risoDots o = screened (fromIntegral dpi / risoLines o) (angleOf c)
      | otherwise = id
    -- The darkest ink at 45 degrees, where the eye sees dots least, the others 30 degrees away from it.
    angleOf c = fromMaybe 45 (lookup c (zip (reverse (printOrder job)) [45, 75, 15]))
    pageOf (at, tones) = sheetAt dpi layout [Layer "Ink" content | content <- Tint at black tones : marksOn layout black]
    grey sheet = flattened Grey (sheet {sheetLayers = []}) (map layerContent (sheetLayers sheet))

    ofInk (order, c) =
      file (stem <> ".pdf") "pdf" (pdfFile FlatX1a Grey (risoName job <> " " <> inkName ink) [page])
        ++ file (stem <> ".psd") "psd" (greyPsd dpi (grey page))
        ++ file (stem <> ".png") "png" (pngFile dpi (grey page))
      where
        ink = risoInks job !! c
        stem = T.pack (show (order :: Int)) <> "_" <> inkFile ink
        (at, tones) = plate c
        -- Kept while this ink's files are written.
        page = pageOf (at, held tones)

    others =
      file "all-inks.pdf" "together" (pdfFile FlatX1a Grey (risoName job) [pageOf (plate c) | c <- printOrder job])
        ++ file "proof.png" "proof" (pngFile 150 proof)
        ++ file "info.txt" "info" (sheetText (factSheet job found shares (map fst (concat (map ofInk (zip [1 ..] (printOrder job)))) ++ [risoName job <> "_all-inks.pdf" | "together" `elem` risoFiles o])))

    -- The inks over each other on the paper, without the machine's flaws.
    proof = foldl laid paper (printOrder job)
      where
        at = layoutOf job 150
        (r, g, b) = risoPaper job
        paper = placed (layoutPage at) [r, g, b] (0, 0) (Image 0 0 3 (\_ _ -> B.empty))
        small = guideOf job table at 150 original
        laid below c = pixels2 3 (over (inkColour (risoInks job !! c))) below (inkOn c)
        inkOn c =
          let (place, tones) = platePage job table small at original c
           in plane 1 (flattenedInk (sheetAt 150 at []) (Tint place black tones : marksOn at black))
        flattenedInk sheet contents = foldl1 (pixels2 2 strongest) (map (wholeLayer Grey sheet) contents)
        strongest p q to = do
          a <- peekByteOff p 1 :: IO Word8
          z <- peekByteOff q 1 :: IO Word8
          pokeByteOff to 0 (0 :: Word8) >> pokeByteOff to 1 (max a z)
        over (ir, ig, ib) p q to = do
          v <- peekByteOff q 0 :: IO Word8
          forM_ (zip [0 ..] [ir, ig, ib]) $ \(i, ink) -> do
            u <- peekByteOff p i :: IO Word8
            pokeByteOff to i (round (fromIntegral u * (1 - fromIntegral v / 255 * (1 - linear ink)) ** (1 / 2.2)) :: Word8)

-- | Crop marks outside the bleed, and crosses in circles halfway along every side.
marks :: Text -> Double -> (Double, Double, Double, Double) -> [[Point]]
marks kind bleed (l, b, r, t) = crop ++ (if kind == "registration" then concatMap target [(l - away, my), (r + away, my), (mx, b - away), (mx, t + away)] else [])
  where
    gap = max 2 bleed
    crop = concat [[[(x + s * gap, y), (x + s * (gap + 5), y)], [(x, y + u * gap), (x, y + u * (gap + 5))]] | (x, s) <- [(l, -1), (r, 1)], (y, u) <- [(b, -1), (t, 1)]]
    away = gap + 3
    (mx, my) = ((l + r) / 2, (b + t) / 2)
    target (x, y) = [[(x - 2.5, y), (x + 2.5, y)], [(x, y - 2.5), (x, y + 2.5)], [(x + 1.5 * cos a, y + 1.5 * sin a) | i <- [0 .. 32 :: Int], let a = fromIntegral i * pi / 16]]

-- Words ----------------------------------------------------------------------

factSheet :: RisoJob -> [Check] -> [Double] -> [Text] -> [Text]
factSheet job found shares files =
  [ s "Riso print: " "Impressão em riso: " <> risoName job
  , ""
  , s "Finished size" "Tamanho final" <> ": " <> size (risoTrim o)
  , s "Sheet" "Folha" <> ": " <> size (layoutSheet layout) <> s ", printable area " ", área imprimível " <> size (layoutPrintable layout)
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
  , ""
  , s "Inks, in printing order" "Cores, na ordem de impressão"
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
    ++ ["- " <> risoName job <> "_proof.png: " <> s "how the inks should look together. Do not print from it." "como as cores devem ficar juntas. Não imprimir a partir dela." | "proof" `elem` risoFiles o]
    ++ ["", s "Everything in the files is pixels, type included." "Tudo nos arquivos é imagem em pixels, inclusive textos."]
  where
    o = risoOptions job
    tongue = risoTongue o
    s = said tongue
    layout = layoutOf job (risoDpi o)
    size (w, h) = num 1 w <> " x " <> num 1 h <> " mm"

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
