{-# LANGUAGE OverloadedStrings #-}

-- | Acsta studio's kit for a print shop ("Print kits" in contract/README.md): the drawing, its white plate and the
-- cut line at print size, in the formats that shops ask for, with a picture of the piece and a sheet of facts.
module Amoeba.Print.Acsta
  ( AcstaJob (..)
  , Options (..)
  , parseAcstaJob
  , planAcsta
  , acstaKit
  , standeeOutline
  , pieceCut
  , baseCut
  , slotSize
  ) where

import Amoeba.Contract (ContractError (..), ErrorCode (..))
import Amoeba.Contract.Validate (badValue, decodeWith, finiteNumber, safeInt)
import Amoeba.Plate
import Amoeba.Plate.Distance (grow)
import Amoeba.Plate.Grid (Field, Mask (..), fieldAt, fieldHeight, fieldWidth, maskFromBytes)
import Amoeba.Print.Color (toCmyk)
import Amoeba.Print.Image (Image (..), held, pixels, pixels2, plane, resample, whiteUnder)
import Amoeba.Print.Kit
import Amoeba.Print.Path
import Amoeba.Print.Pdf (PdfKind (..), pdfFile)
import Amoeba.Print.Png (pngFile)
import Amoeba.Print.Psd (psdFile)
import Amoeba.Print.Raster (flattened, wholeLayer)
import Amoeba.Print.Sheet
import Amoeba.Print.Vector (dxfFile, svgFile)
import Control.Monad (unless, when)
import Data.Aeson (Value, encode, withObject, (.:))
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Maybe (isJust)
import Data.Text (Text)
import qualified Data.Text as T
import Data.Word (Word8)
import Foreign.Storable (peekByteOff, pokeByteOff)

data AcstaJob = AcstaJob
  { jobName :: Text -- ^ the start of every file's name
  , jobPlate :: PlateRequest
  , jobThickness :: Double
  , jobWhite :: Double
  , jobBase :: Text
  , jobArt :: (Int, Int) -- ^ the drawing's size in pixels
  , jobOptions :: Options
  }

-- | What the shop wants. The README says what each one does.
data Options = Options
  { optInks :: InkSpace
  , optBlackOnly :: Bool
  , optDpi :: Int
  , optWhiteShades :: Bool
  , optWhiteShrink :: Double
  , optSpots :: Bool
  , optCutRed :: Bool
  , optCutWidth :: Double
  , optJoined :: Bool
  , optMirrored :: Bool
  , optBaseApart :: Bool
  , optPlay :: Double
  , optTongue :: Tongue
  , optNotes :: Bool
  , optFiles :: [Text]
  }

parseAcstaJob :: BL.ByteString -> Either ContractError AcstaJob
parseAcstaJob bytes = do
  ((version, name, plateValue), (thickness, white, base), (w, h), (inks, tongue, options)) <- decodeWith job bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  request <- parsePlateRequest (encode (plateValue :: Value))
  unless (thickness >= 1 && thickness <= 15) $ badValue "thickness" "thickness must be from 1 to 15"
  unless (white >= 0 && white <= 1) $ badValue "white" "white must be from 0 to 1"
  unless (base `elem` ["oval", "rectangle", "rounded" :: Text]) $ badValue "base" "base must be \"oval\", \"rectangle\" or \"rounded\""
  let side n = n >= 1 && n <= 30000
  unless (side w && side h) $ badValue "art" "art must be from 1 to 30000 pixels wide and high"
  space <- one "inks" inks [("cmyk", Cmyk), ("rgb", Rgb)]
  language <- one "language" tongue [("en", En), ("ja", Ja), ("pt", Pt)]
  let o = options {optInks = space, optTongue = language}
      from lo hi v = v >= lo && v <= hi
  unless (optDpi o >= 150 && optDpi o <= 1200) $ badValue "options.dpi" "dpi must be from 150 to 1200"
  unless (from 0 1 (optWhiteShrink o)) $ badValue "options.whiteShrink" "whiteShrink must be from 0 to 1"
  unless (from 0.01 2 (optCutWidth o)) $ badValue "options.cutWidth" "cutWidth must be from 0.01 to 2"
  unless (from 0 1 (optPlay o)) $ badValue "options.play" "play must be from 0 to 1"
  pure (AcstaJob (fileStem "acsta" name) request thickness white base (fromIntegral w, fromIntegral h) o)
  where
    one at v choices = maybe (badValue ("options." <> at) (at <> " must be one of " <> T.intercalate ", " (map fst choices))) pure (lookup (v :: Text) choices)
    job = withObject "AcstaJob" $ \o -> do
      art <- o .: "art"
      options <- o .: "options"
      (,,,)
        <$> ((,,) <$> explicitParseField safeInt o "version" <*> o .: "name" <*> o .: "plate")
        <*> ((,,) <$> explicitParseField finiteNumber o "thickness" <*> explicitParseField finiteNumber o "white" <*> o .: "base")
        <*> ((,) <$> explicitParseField safeInt art "width" <*> explicitParseField safeInt art "height")
        <*> optionsParser options
    optionsParser = withObject "Options" $ \o -> do
      inks <- o .: "inks"
      tongue <- o .: "language"
      options <-
        Options Cmyk
          <$> o .: "blackOnly"
          <*> (fromIntegral <$> explicitParseField safeInt o "dpi")
          <*> o .: "whiteShades"
          <*> explicitParseField finiteNumber o "whiteShrink"
          <*> o .: "spots"
          <*> o .: "redCut"
          <*> explicitParseField finiteNumber o "cutWidth"
          <*> o .: "joined"
          <*> o .: "mirrored"
          <*> o .: "baseApart"
          <*> explicitParseField finiteNumber o "play"
          <*> pure En
          <*> o .: "notes"
          <*> o .: "files"
      pure (inks, tongue, options)

-- Geometry -----------------------------------------------------------------

-- | The outline with a standee's tab under its foot, as deep as the base is thick.
standeeOutline :: Double -> Double -> [Point] -> [Point]
standeeOutline tab deep loop = drop first rest ++ take first rest ++ dense ((-tab / 2, 0) : [(-tab / 2, -deep), (tab / 2, -deep), (tab / 2, 0)])
  where
    -- The foot is flat and wider than the tab, so what the tab replaces is one run of points at y = 0.
    behind (x, y) = abs x <= tab / 2 + 0.2 && y < 1
    rest = filter (not . behind) loop
    -- The loop is counterclockwise: it goes on from the tab's right side.
    first = length (takeWhile (/= start) rest)
    start = case dropWhile behind (dropWhile (not . behind) (loop ++ loop)) of
      p : _ -> p
      [] -> (0, 0)
    dense ps = concat (zipWith steps ps (drop 1 ps)) ++ take 1 (reverse ps)
    steps (ax, ay) (bx, by) =
      let n = max 1 (ceiling (sqrt ((bx - ax) ^ (2 :: Int) + (by - ay) ^ (2 :: Int)) / 0.2)) :: Int
       in [(ax + (bx - ax) * t, ay + (by - ay) * t) | i <- [0 .. n - 1], let t = fromIntegral i / fromIntegral n]

data Part = Cut | Hole_ | Joint
  deriving (Eq)

-- | What to cut out of the sheet for the piece, in the plate's millimetres. Joined, the tab and the hole belong to
-- the cut; otherwise they are parts of their own, for shops that put in theirs.
pieceCut :: AcstaJob -> Plate -> [(Part, [Path])]
pieceCut job plate = case (plateStand plate, plateHole plate) of
  (Just stand, _)
    | joined -> [(Cut, [smooth (standeeOutline (standTab stand) deep (plateOutline plate))])]
    | otherwise -> [(Cut, [outside]), (Joint, [roundedBox (0, (1 - deep) / 2) (standTab stand, deep + 1) 0])]
  (_, Just (centre, diameter))
    | joined -> [(Cut, [outside, circle centre (diameter / 2)])]
    | otherwise -> [(Cut, [outside]), (Hole_, [circle centre (diameter / 2)])]
  _ -> [(Cut, [outside])]
  where
    joined = optJoined (jobOptions job)
    deep = jobThickness job
    outside = smooth (plateOutline plate)
    smooth = smoothLoop 0.03 0.8

-- | The base, around a point.
baseCut :: AcstaJob -> Stand -> Point -> [(Part, [Path])]
baseCut job stand centre
  | optJoined (jobOptions job) = [(Cut, [edge, slot])]
  | otherwise = [(Cut, [edge]), (Joint, [slot])]
  where
    size@(w, d) = standBase stand
    slot = roundedBox centre (slotSize job stand) 0
    edge = case jobBase job of
      "oval" -> ellipse centre (w / 2) (d / 2)
      "rounded" -> roundedBox centre size baseCorner
      _ -> roundedBox centre size 0

-- | The slot is as deep as the sheet is thick, and a little larger all in all, so that the tab goes in.
slotSize :: AcstaJob -> Stand -> (Double, Double)
slotSize job stand = (standTab stand + play, jobThickness job + play)
  where
    play = optPlay (jobOptions job)

type Bounds = (Double, Double, Double, Double)

boundsOf :: [(Part, [Path])] -> Bounds
boundsOf cut = foldr1 (\(a, b, c, d) (e, f, g, h) -> (min a e, min b f, max c g, max d h)) (map pathBounds (concatMap snd cut))

joinParts' :: [(Part, [Path])] -> [(Part, [Path])] -> [(Part, [Path])]
joinParts' a b = [(part, ps) | part <- [Hole_, Joint, Cut], let ps = concat [q | (p, q) <- a ++ b, p == part], not (null ps)]

-- Checks -------------------------------------------------------------------

planAcsta :: AcstaJob -> B.ByteString -> Either ContractError (Plate, [Check])
planAcsta job alpha = do
  plate <- cutPlate (jobPlate job) alpha
  pure (plate, checks job alpha plate)

-- | How many of the drawing's own pixels come to an inch.
ownDpi :: AcstaJob -> Plate -> Double
ownDpi job plate = min (across' / (w / 25.4)) (down / (h / 25.4))
  where
    (_, _, w, h) = plateDrawing plate
    (across', down) = (fromIntegral (fst (jobArt job)), fromIntegral (snd (jobArt job)))

checks :: AcstaJob -> B.ByteString -> Plate -> [Check]
checks job alpha plate =
  concat
    [ [check "lowResolution" dpi | let dpi = ownDpi job plate, dpi < 250]
    , [check "margin" margin | let margin = reqMargin (jobPlate job), margin < 2]
    , [check "bridges" (fromIntegral (plateBridges plate)) | plateBridges plate > 0]
    , [check "narrow" 4 | narrow plate]
    , [check "small" (min w h) | min w h < 30]
    , [check "hole" d | Just (_, d) <- [plateHole plate], d < 2.5 || d > 4]
    , [check "leaning" lean | Just stand <- [plateStand plate], let lean = fst (middle (plateOutline plate)), abs lean > 0.35 * fst (standBase stand)]
    , [check "seeThrough" share | share > 3, jobWhite job > 0]
    , [check "noWhite" 0 | jobWhite job <= 0]
    , [check "partWhite" (100 * jobWhite job) | jobWhite job > 0, jobWhite job < 1 || optWhiteShades (jobOptions job)]
    ]
  where
    (l, b, r, t) = boundsOf (pieceCut job plate)
    (w, h) = (r - l, t - b)
    share = 100 * count (\a -> a >= 26 && a < 230) / max 1 (count (>= 26)) :: Double
    count test = fromIntegral (B.length (B.filter test alpha))

-- | Whether some part of the piece is less than 4 mm across: a spot that no disc of that size reaches.
narrow :: Plate -> Bool
narrow plate = or [d < -0.4 && B.index reached (j * w + i) == 0 && not (byHole i j) | j <- [0 .. h - 1], i <- [0 .. w - 1], let d = fieldAt field i j]
  where
    field = plateDistance plate :: Field
    (w, h) = (fieldWidth field, fieldHeight field)
    (x0, y0, wide, _) = plateBox plate
    cell = wide / fromIntegral w
    deep = B.pack [if fieldAt field i j <= -1.9 then 1 else 0 | j <- [0 .. h - 1], i <- [0 .. w - 1]]
    reached = maskCells (grow (2.6 / cell) (maskFromBytes w h deep))
    -- The rim of a keychain's hole is meant to be thin.
    byHole i j = case plateHole plate of
      Nothing -> False
      Just ((x, y), diameter) -> (x0 + cell * (fromIntegral i + 0.5) - x) ^ (2 :: Int) + (y0 + cell * (fromIntegral j + 0.5) - y) ^ (2 :: Int) < (diameter / 2 + 4) ^ (2 :: Int)

-- | The middle of a loop's area, where the piece's weight is.
middle :: [Point] -> Point
middle loop = (sum (map (\(c, x, _) -> c * x) wedges) / (3 * twice), sum (map (\(c, _, y) -> c * y) wedges) / (3 * twice))
  where
    wedges = [(ax * by - bx * ay, ax + bx, ay + by) | ((ax, ay), (bx, by)) <- zip loop (drop 1 loop ++ take 1 loop)]
    twice = sum (map (\(c, _, _) -> c) wedges)

-- Sheets -------------------------------------------------------------------

-- | A sheet's own millimetres and pixels, laid so that the drawing falls on whole pixels.
data Frame = Frame
  { frameSize :: (Int, Int)
  , frameArt :: ((Int, Int), (Int, Int)) -- ^ the drawing's place and size in pixels
  , framePoint :: Point -> Point -- ^ from the plate's millimetres to the sheet's
  }

frameAround :: Int -> Bool -> Double -> Bounds -> Box -> Frame
frameAround dpi mirrored room (l, b, r, t) (x, y, w, h) = Frame (wide, high) ((if mirrored then wide - left - artW else left, top), (artW, artH)) point
  where
    k = fromIntegral dpi / 25.4 :: Double
    (artW, artH) = (max 1 (round (w * k)), max 1 (round (h * k)))
    left = ceiling ((x - l + room) * k) :: Int
    top = ceiling ((t + room - y - h) * k) :: Int
    wide = left + ceiling ((r + room - x) * k)
    high = top + ceiling ((y + h - b + room) * k)
    point (u, v) = (if mirrored then fromIntegral wide / k - u' else u', fromIntegral (high - top) / k + v - y - h)
      where
        u' = fromIntegral left / k + u - x

-- | The drawing and everything about it at one size.
data Scene = Scene
  { sceneFrame :: Frame
  , sceneDpi :: Int
  , sceneCut :: [(Part, [Path])] -- ^ in the sheet's millimetres
  , sceneBoxes :: [Bounds] -- ^ of the piece and the base, likewise
  }

scene :: Int -> Bool -> Bool -> [[(Part, [Path])]] -> Box -> Scene
scene dpi mirrored notes pieces drawing = Scene frame dpi (map moved (foldr1 joinParts' pieces)) (map (boundsOf . map moved) pieces)
  where
    frame = frameAround dpi mirrored (if notes then 10 else 5) (boundsOf (concat pieces)) drawing
    moved (part, paths) = (part, map (mapPath (framePoint frame)) paths)

sheetOf :: Scene -> [Layer] -> Sheet
sheetOf s = Sheet (sceneDpi s) (frameSize (sceneFrame s)) (foldr1 (\(a, b, c, d) (e, f, g, h) -> (min a e, min b f, max c g, max d h)) (sceneBoxes s))

-- Files --------------------------------------------------------------------

acstaKit :: AcstaJob -> (Plate, [Check]) -> Image -> Kit
acstaKit job (plate, found) original = Kit found (concat (pieceFiles ++ baseFiles ++ [file "preview.png" "preview" preview, file "info.txt" "info" facts]))
  where
    o = jobOptions job
    dpi = optDpi o
    wanted code = code `elem` optFiles o
    file name code parts = [(jobName job <> "_" <> name, parts) | wanted code]
    title = jobName job
    tongue = optTongue o

    piece = pieceCut job plate
    beside = case plateStand plate of
      Nothing -> Nothing
      Just stand ->
        let (_, b, r, _) = boundsOf piece
            (w, d) = standBase stand
         in Just (baseCut job stand (r + (if optNotes o then 14 else 6) + w / 2, b + d / 2))
    whole notes = scene dpi (optMirrored o) notes (piece : [b | Just b <- [beside], not (optBaseApart o)]) (plateDrawing plate)
    main_ = whole (optNotes o)

    -- The drawing at print size, kept because most files need it.
    art = held (resample (optMirrored o) (snd (frameArt (sceneFrame main_))) original)
    place = fst (frameArt (sceneFrame main_))
    inked Cmyk = toCmyk (optBlackOnly o) art
    inked _ = art
    white
      | jobWhite job <= 0 = Nothing
      | otherwise = Just (held (atLevel (jobWhite job) under))
    inset = optWhiteShrink o * fromIntegral dpi / 25.4
    under
      | optWhiteShades o = pixels2 1 (\a b to -> (min <$> (peekByteOff a 0 :: IO Word8) <*> peekByteOff b 0) >>= pokeByteOff to 0) (plane 3 art) (whiteUnder 1 inset art)
      | otherwise = whiteUnder 77 inset art

    black = Ink Nothing (0, 0, 0, 255) (0, 0, 0)
    whiteInk = if optSpots o then Ink (Just "White") (50, 10, 0, 0) (190, 225, 250) else black
    cutInk
      | optSpots o = Ink (Just "CutContour") (0, 255, 0, 0) (236, 0, 140)
      | optCutRed o = Ink Nothing (0, 255, 255, 0) (255, 0, 0)
      | otherwise = Ink Nothing (0, 255, 0, 0) (236, 0, 140)
    cutStroke = Stroke cutInk (optCutWidth o)

    whiteLayer ink = [Layer (word tongue "white") (Tint place ink w) | Just w <- [white]]
    artLayer space = Layer (word tongue "art") (Picture place (inked space))
    cutLayers s = [Layer (partName part) (Lines cutStroke paths) | (part, paths) <- sceneCut s]
    noteLayers s = [Layer (word tongue "notes") (Marks (Stroke (Ink Nothing (0, 0, 0, 153) (102, 102, 102)) 0.15) (concatMap measures (sceneBoxes s))) | optNotes o]
    partName part = word tongue (case part of Cut -> "cut"; Hole_ -> "hole"; Joint -> "joint")

    pieceSheet space = sheetOf main_ (noteLayers main_ ++ whiteLayer whiteInk ++ [artLayer space] ++ cutLayers main_)
    sizeOf s = let sheet = sheetOf s [] in (sheetWidth sheet, sheetHeight sheet)
    drawing s suffix =
      [ file ("cut" <> suffix <> ".svg") "svg" [svgFile (sizeOf s) (inkRgb cutInk) (optCutWidth o) [(partName part, paths) | (part, paths) <- sceneCut s]]
      , file ("cut" <> suffix <> ".dxf") "dxf" [dxfFile [(plainName part, paths) | (part, paths) <- sceneCut s]]
      , file ("cutline" <> suffix <> ".png") "cutline" (pngFile dpi (wholeLayer Rgb (sheetOf s []) (Lines (Stroke (Ink Nothing (0, 255, 255, 0) (255, 0, 0)) 0.35) (concatMap snd (sceneCut s)))))
      ]
    -- Old cutters read plain letters only.
    plainName part = case part of Cut -> "CUT"; Hole_ -> "HOLE"; Joint -> "SLOT"
    psd sheet = psdFile (optInks o) (/= word tongue "white") [(partName part, paths) | (part, paths) <- cutOf sheet] sheet
    cutOf sheet = [(part, ps) | Layer name (Lines _ ps) <- sheetLayers sheet, part <- [Cut, Hole_, Joint], partName part == name]

    pieceFiles =
      [ file "artwork.png" "art" (pngFile dpi (wholeLayer Rgb (sheetOf main_ []) (Picture place art)))
      , concat [file "white.png" "white" (pngFile dpi (wholeLayer Rgb (sheetOf main_ []) (Tint place black w))) | Just w <- [white]]
      ]
        ++ drawing main_ ""
        ++ [ file "layers.psd" "psd" (psd (pieceSheet (optInks o)))
           , file "layers.pdf" "pdf" (pdfFile Layered (optInks o) title [pieceSheet (optInks o)])
           , file "pages.pdf" "pages" (pdfFile FlatX1a Cmyk title pages)
           ]
    -- One page for each thing the shop does: print, white, cut.
    pages =
      [sheetOf main_ [artLayer Cmyk]]
        ++ [sheetOf main_ (whiteLayer whiteInk) | Just _ <- [white]]
        ++ [sheetOf s (cutLayers s) | s <- main_ : apart]

    -- The base in files of its own.
    apart = [scene dpi False (optNotes o) [baseCut job stand (0, 0)] (0, 0, 1, 1) | optBaseApart o, Just stand <- [plateStand plate]]
    baseFiles =
      concat
        [ drawing s "-base"
            ++ [ file "layers-base.psd" "psd" (psd sheet)
               , file "layers-base.pdf" "pdf" (pdfFile Layered (optInks o) title [sheet])
               ]
        | s <- apart
        , let sheet = sheetOf s (noteLayers s ++ cutLayers s)
        ]

    -- The finished piece, with its sizes, for the shop to compare with.
    preview = pngFile 200 (flattened Rgb (sheetOf small []) [Picture (fst (frameArt (sceneFrame small))) (resample False (snd (frameArt (sceneFrame small))) original), Lines (Stroke (Ink Nothing (0, 0, 0, 0) (236, 0, 140)) 0.25) (concatMap snd (sceneCut small)), Marks (Stroke (Ink Nothing (0, 0, 0, 255) (60, 60, 60)) 0.2) (concatMap measures (sceneBoxes small))])
    small = scene 200 False True (piece : [b | Just b <- [beside]]) (plateDrawing plate)

    facts = sheetText (factSheet job plate found (map fst (concat (pieceFiles ++ baseFiles))))

-- | A one-channel image, weaker.
atLevel :: Double -> Image -> Image
atLevel level
  | level >= 1 = id
  | otherwise = pixels 1 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 0 . weaker)
  where
    share = round (level * 256) :: Int
    weaker v = fromIntegral ((fromIntegral v * share + 128) `div` 256) :: Word8

measures :: Bounds -> [[Point]]
measures (l, b, r, t) = across (b - 3) l r ++ upward (l - 3) b t

-- | The names of layers, as shops write them.
word :: Tongue -> Text -> Text
word tongue key = case (tongue, key) of
  (Ja, "art") -> "デザイン"
  (Ja, "white") -> "白版"
  (Ja, "cut") -> "カットライン"
  (Ja, "hole") -> "穴位置"
  (Ja, "joint") -> "差し込み口・ツメ"
  (Ja, _) -> "案内"
  (Pt, "art") -> "ARTE"
  (Pt, "white") -> "CALCO_BRANCO"
  (Pt, "cut") -> "FACA"
  (Pt, "hole") -> "FURO"
  (Pt, "joint") -> "ENCAIXE"
  (Pt, _) -> "GABARITO"
  (En, "art") -> "Artwork"
  (En, "white") -> "White"
  (En, "cut") -> "Cut"
  (En, "hole") -> "Hole"
  (En, "joint") -> "Tab and slot"
  (En, _) -> "Notes"

-- Words --------------------------------------------------------------------

factSheet :: AcstaJob -> Plate -> [Check] -> [Text] -> [Text]
factSheet job plate found files =
  [ if isJust (plateHole plate) then s "Acrylic keychain: " "Chaveiro de acrílico: " <> jobName job else s "Acrylic standee: " "Display de acrílico com base: " <> jobName job
  , ""
  , s "Piece as cut" "Peça cortada" <> ": " <> size (r - l) (t - b)
  , s "Drawing" "Desenho" <> ": " <> size w h
  , s "Clear margin around the drawing" "Margem transparente em volta do desenho" <> ": " <> num 2 (reqMargin (jobPlate job)) <> " mm"
  , s "Sheet: clear acrylic, " "Chapa: acrílico cristal, " <> num 1 (jobThickness job) <> " mm"
  ]
    ++ [s "Hole" "Furo" <> ": " <> num 1 d <> " mm" | Just (_, d) <- [plateHole plate]]
    ++ concat
      [ [ s "Tab under the foot" "Pino sob o pé" <> ": " <> size (standTab stand) (jobThickness job)
        , s "Slot in the base" "Encaixe na base" <> ": " <> uncurry size (slotSize job stand)
        , s "Base: " "Base: " <> shape <> ", " <> uncurry size (standBase stand) <> s ", from the same sheet" ", da mesma chapa"
        ]
      | Just stand <- [plateStand plate]
      ]
    ++ [ ""
       , s "Printing: one side, color first and white behind it" "Impressão: um lado, primeiro a cor e o branco por trás"
       , if optMirrored o
          then s "The files are mirrored, for printing on the back of the sheet. Do not mirror them again." "Os arquivos estão espelhados, para imprimir no verso da chapa. Não espelhe de novo."
          else s "The files show the piece as seen from the front. Mirror all of them if you print on the back of the sheet." "Os arquivos mostram a peça vista de frente. Espelhe todos se for imprimir no verso da chapa."
       , s "White plate" "Calço branco" <> ": " <> whiteWords
       , s "Color" "Cor" <> ": " <> (if optInks o == Cmyk then s "CMYK for coated paper (FOGRA39), at most 300% ink" "CMYK para papel couché (FOGRA39), no máximo 300% de tinta" else "RGB (sRGB)")
       , s "Resolution" "Resolução" <> ": " <> num 0 (fromIntegral (optDpi o)) <> " dpi. " <> s "The drawing itself has " "O desenho em si tem " <> num 0 (ownDpi job plate) <> " dpi" <> s " at this size." " neste tamanho."
       , s "Cut line" "Linha de corte" <> ": " <> cutWords
       ]
    ++ [s "The tab and the slot are a starting point: every shop tunes them to its own cutter. Use yours if you have them." "O pino e o encaixe são um ponto de partida: cada gráfica ajusta os seus à própria máquina. Se tiver os seus, use-os." | isJust (plateStand plate)]
    ++ (if null found then [] else ["", s "To look at before ordering" "Para conferir antes de pedir"] ++ map (("- " <>) . checkWords tongue) found)
    ++ ["", s "Files" "Arquivos"]
    ++ map (\f -> "- " <> f <> ": " <> fileWords (T.drop (T.length (jobName job) + 1) f)) files
    ++ ["", s "The piece's files share one frame: laid on top of each other at 100%, they line up." "Os arquivos da peça têm a mesma moldura: um sobre o outro a 100%, eles se alinham."]
  where
    o = jobOptions job
    tongue = optTongue o
    s = said tongue
    (l, b, r, t) = boundsOf (pieceCut job plate)
    (_, _, w, h) = plateDrawing plate
    size a c = num 1 a <> " x " <> num 1 c <> " mm"
    shape = case jobBase job of
      "oval" -> s "oval" "oval"
      "rounded" -> s "rectangle with rounded corners" "retângulo com cantos arredondados"
      _ -> s "rectangle" "retângulo"
    whiteWords
      | jobWhite job <= 0 = s "none, the ink stays see-through" "nenhum, a tinta fica translúcida"
      | otherwise =
          (if optSpots o then s "spot ink \"White\" in the PDFs, black in the other files" "cor especial \"White\" nos PDFs, preto nos outros arquivos" else s "drawn in black (K 100%)" "desenhado em preto (K 100%)")
            <> (if optWhiteShades o then s ", in shades that follow the drawing" ", em tons que acompanham o desenho" else s ", solid" ", chapado")
            <> (if jobWhite job < 1 then s ", at " ", a " <> num 0 (100 * jobWhite job) <> "%" else "")
            <> s ", smaller than the drawing by " ", menor que o desenho em " <> num 2 (optWhiteShrink o) <> s " mm on every side" " mm de cada lado"
    cutWords =
      (if optSpots o then s "spot ink \"CutContour\"" "cor especial \"CutContour\"" else if optCutRed o then s "red" "vermelha" else "magenta (M 100%)")
        <> ", " <> num 2 (optCutWidth o) <> " mm, "
        <> if optJoined o then s "tab and hole are part of it" "pino e furo fazem parte dela" else s "tab, slot and hole on their own layer" "pino, encaixe e furo em camada própria"
    fileWords f
      | "artwork" `T.isPrefixOf` f = s "the drawing in RGB on a clear background" "o desenho em RGB com fundo transparente"
      | "white" `T.isPrefixOf` f = s "the white plate, in black on a clear background" "o calço branco, em preto com fundo transparente"
      | "cutline" `T.isPrefixOf` f = s "the cut line drawn in red" "a linha de corte desenhada em vermelho"
      | ".svg" `T.isSuffixOf` f = s "the cut line as curves, for Illustrator, CorelDRAW and Inkscape" "a linha de corte em curvas, para Illustrator, CorelDRAW e Inkscape"
      | ".dxf" `T.isSuffixOf` f = s "the cut line for laser cutters, in millimeters" "a linha de corte para corte a laser, em milímetros"
      | ".psd" `T.isSuffixOf` f = s "layers for Photoshop, with the cut line also as a path" "camadas para Photoshop, com a linha de corte também como demarcador"
      | "pages" `T.isPrefixOf` f = s "one page each for the drawing, the white and the cut, by the rules of PDF/X-1a:2001" "uma página para o desenho, uma para o branco e uma para o corte, pelas regras do PDF/X-1a:2001"
      | otherwise = s "layers that open in Illustrator" "camadas que abrem no Illustrator"

checkWords :: Tongue -> Check -> Text
checkWords tongue (Check code v _) = case code of
  "lowResolution" -> s ("The drawing has only " <> num 0 v <> " dpi at this size; shops ask for 300 to 350.") ("O desenho tem só " <> num 0 v <> " dpi neste tamanho; as gráficas pedem de 300 a 350.")
  "margin" -> s ("The clear margin is " <> num 1 v <> " mm; most shops ask for 2 mm or more.") ("A margem transparente é de " <> num 1 v <> " mm; a maioria das gráficas pede 2 mm ou mais.")
  "bridges" -> s (num 0 v <> " loose part(s) of the drawing were joined with clear acrylic.") (num 0 v <> " parte(s) solta(s) do desenho foram unidas com acrílico transparente.")
  "narrow" -> s "Some part of the piece is less than about 4 mm wide and may snap." "Alguma parte da peça tem menos de cerca de 4 mm de largura e pode quebrar."
  "small" -> s ("The piece is only " <> num 0 v <> " mm on its shorter side; some shops start at 30 mm.") ("A peça tem só " <> num 0 v <> " mm no lado menor; algumas gráficas começam em 30 mm.")
  "hole" -> s ("The hole is " <> num 1 v <> " mm; most shops make 3 mm holes.") ("O furo é de " <> num 1 v <> " mm; a maioria das gráficas faz furos de 3 mm.")
  "leaning" -> s "The piece's weight is far from the middle of its base, so it may tip over." "O peso da peça está longe do meio da base, e ela pode tombar."
  "seeThrough" -> s (num 0 v <> "% of the drawing is partly see-through; some shops refuse that.") (num 0 v <> "% do desenho é semitransparente; algumas gráficas recusam.")
  "noWhite" -> s "There is no white behind the ink, so the colors will be see-through." "Não há branco por trás da tinta, então as cores ficam translúcidas."
  "partWhite" -> s "The white is not solid everywhere; some shops print only solid white." "O branco não é chapado em tudo; algumas gráficas só imprimem branco chapado."
  _ -> code
  where
    s = said tongue
