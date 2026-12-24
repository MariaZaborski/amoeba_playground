{-# LANGUAGE OverloadedStrings #-}

-- | Acsta studio's kit for a print shop ("Print kits" in contract/README.md): the drawing, its white plate and the
-- cut line at print size, in the formats that shops ask for, with a picture of the piece and a sheet of facts. The
-- back and the base can have drawings of their own.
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
import Amoeba.Print.Color (Press (..), toCmyk)
import Amoeba.Print.Image hiding (part)
import qualified Amoeba.Print.Image as Image
import Amoeba.Print.Kit
import Amoeba.Print.Path
import Amoeba.Print.Pdf (PdfKind (..), pdfFile)
import Amoeba.Print.Png (pngFile)
import Amoeba.Print.Psd (psdFile)
import Amoeba.Print.Raster (flattened, wholeLayer)
import Amoeba.Print.Sheet
import Amoeba.Print.Vector (dxfFile, svgFile)
import Control.Monad (forM_, join, unless, when)
import Data.Aeson (Value, encode, withObject, (.:))
import qualified Data.Aeson.Key as K
import Data.Aeson.Types (explicitParseField)
import qualified Data.ByteString as B
import qualified Data.ByteString.Lazy as BL
import Data.Maybe (fromMaybe, isJust)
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
  , jobBack :: Maybe (Int, Int) -- ^ of the drawing on the back, as it is seen from behind
  , jobBaseArt :: Maybe (Int, Int) -- ^ of the drawing on the base, as it is seen from above
  , jobMask :: Maybe (Int, Int) -- ^ of the picture of where white may go, laid over the drawing
  , jobOptions :: Options
  }

-- | What the shop wants. The README says what each one does.
data Options = Options
  { optInks :: InkSpace
  , optPress :: Press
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
  , optInches :: Bool -- ^ in the words and the measures; the files themselves are at real size either way
  , optTongue :: Tongue
  , optNotes :: Bool
  , optFiles :: [Text]
  }

parseAcstaJob :: BL.ByteString -> Either ContractError AcstaJob
parseAcstaJob bytes = do
  ((version, name, plateValue), (thickness, white, base), sizes, (inks, press, tongue, options)) <- decodeWith job bytes
  when (version /= 1) $ Left (ContractError BadVersion "version" "expected version 1")
  request <- parsePlateRequest (encode (plateValue :: Value))
  unless (thickness >= 1 && thickness <= 15) $ badValue "thickness" "thickness must be from 1 to 15"
  unless (white >= 0 && white <= 1) $ badValue "white" "white must be from 0 to 1"
  unless (base `elem` ["oval", "rectangle", "rounded" :: Text]) $ badValue "base" "base must be \"oval\", \"rectangle\" or \"rounded\""
  let side n = n >= 1 && n <= 30000
  forM_ sizes $ \(at, given) -> forM_ given $ \(w, h) -> unless (side w && side h) $ badValue at (at <> " must be from 1 to 30000 pixels wide and high")
  space <- one "inks" inks [("cmyk", Cmyk), ("rgb", Rgb)]
  paper <- one "press" press [("fogra39", Fogra39), ("gracol", Gracol)]
  language <- one "language" tongue [("en", En), ("ja", Ja), ("pt", Pt)]
  let o = options {optInks = space, optPress = paper, optTongue = language}
      from lo hi v = v >= lo && v <= hi
  unless (optDpi o >= 150 && optDpi o <= 1200) $ badValue "options.dpi" "dpi must be from 150 to 1200"
  unless (from 0 1 (optWhiteShrink o)) $ badValue "options.whiteShrink" "whiteShrink must be from 0 to 1"
  unless (from 0.01 2 (optCutWidth o)) $ badValue "options.cutWidth" "cutWidth must be from 0.01 to 2"
  unless (from 0 1 (optPlay o)) $ badValue "options.play" "play must be from 0 to 1"
  let sized at = fmap (\(w, h) -> (fromIntegral w, fromIntegral h)) (join (lookup at sizes))
  pure (AcstaJob (fileStem "acsta" name) request thickness white base (fromMaybe (1, 1) (sized "art")) (sized "back") (if reqPiece request == Standee then sized "baseArt" else Nothing) (sized "whiteMask") o)
  where
    one at v choices = maybe (badValue ("options." <> at) (at <> " must be one of " <> T.intercalate ", " (map fst choices))) pure (lookup (v :: Text) choices)
    job = withObject "AcstaJob" $ \o -> do
      art <- o .: "art"
      more <- mapM (\at -> (,) at <$> (o .: K.fromText at >>= mapM size)) ["back", "baseArt", "whiteMask"]
      options <- o .: "options"
      (,,,)
        <$> ((,,) <$> explicitParseField safeInt o "version" <*> o .: "name" <*> o .: "plate")
        <*> ((,,) <$> explicitParseField finiteNumber o "thickness" <*> explicitParseField finiteNumber o "white" <*> o .: "base")
        <*> ((\whole -> ("art", Just whole) : more) <$> size art)
        <*> optionsParser options
    size v = (,) <$> explicitParseField safeInt v "width" <*> explicitParseField safeInt v "height"
    optionsParser = withObject "Options" $ \o -> do
      inks <- o .: "inks"
      press <- o .: "press"
      tongue <- o .: "language"
      options <-
        Options Cmyk Fogra39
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
          <*> o .: "inches"
          <*> pure En
          <*> o .: "notes"
          <*> o .: "files"
      pure (inks, press, tongue, options)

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
ownDpi job plate = minimum (front : [front * fromIntegral (fst size) / fromIntegral (fst (within size (jobArt job))) | Just size <- [jobBack job]])
  where
    (_, _, w, h) = plateDrawing plate
    (wide, high) = (fromIntegral (fst (jobArt job)), fromIntegral (snd (jobArt job)))
    front = min (wide / (w / 25.4)) (high / (h / 25.4))

-- | A picture's size once it fits in another's, as large as it goes.
within :: (Int, Int) -> (Int, Int) -> (Int, Int)
within (w, h) (wide, high) = (max 1 (min wide (round (fromIntegral w * k))), max 1 (min high (round (fromIntegral h * k))))
  where
    k = min (fromIntegral wide / fromIntegral w) (fromIntegral high / fromIntegral h) :: Double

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
    , [check "twoSides" 0 | isJust (jobBack job)]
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

-- | The files, from the pictures in the job's order: the drawing, then those of the back, the base and the white that
-- the job names.
acstaKit :: AcstaJob -> (Plate, [Check]) -> [Image] -> Kit
acstaKit _ (_, found) [] = Kit found []
acstaKit job (plate, found) (original : more) = Kit found (concat (pieceFiles ++ baseFiles ++ [file "preview.png" "preview" preview, concat [file "preview-back.png" "preview" behind | isJust backOriginal], file "info.txt" "info" facts]))
  where
    o = jobOptions job
    dpi = optDpi o
    wanted code = code `elem` optFiles o
    file name code parts = [(jobName job <> "_" <> name, parts) | wanted code]
    title = jobName job
    tongue = optTongue o

    (backOriginal, baseOriginal, maskOriginal) = (given jobBack [], given jobBaseArt [isJust (jobBack job)], given jobMask [isJust (jobBack job), isJust (jobBaseArt job)])
    given :: (AcstaJob -> Maybe (Int, Int)) -> [Bool] -> Maybe Image
    given which before = more !! length (filter id before) <$ which job

    piece = pieceCut job plate
    beside = [(stand, (r + (if optNotes o then 14 else 6) + w / 2, b + d / 2)) | Just stand <- [plateStand plate], let (_, b, r, _) = boundsOf piece, let (w, d) = standBase stand]
    whole notes = scene dpi (optMirrored o) notes (piece : [baseCut job stand at | (stand, at) <- beside, not (optBaseApart o)]) (plateDrawing plate)
    main_ = whole (optNotes o)

    -- The drawing at print size, kept because most files need it.
    art = held (resample (optMirrored o) (snd (frameArt (sceneFrame main_))) original)
    place = fst (frameArt (sceneFrame main_))
    inked Cmyk = toCmyk (optPress o) (optBlackOnly o)
    inked _ = id
    -- The back's drawing lies in the middle of the front's place. All plates show the piece from the front, so it is
    -- turned over.
    backAt mirrored size@(w, h) image = placed size [0, 0, 0, 0] ((w - bw) `div` 2, (h - bh) `div` 2) (resample mirrored (bw, bh) image)
      where
        (bw, bh) = within (imageWidth image, imageHeight image) size
    back = held . backAt (not (optMirrored o)) (snd (frameArt (sceneFrame main_))) <$> backOriginal
    white
      | jobWhite job <= 0 = Nothing
      | otherwise = Just (held (atLevel (jobWhite job) (allowed under)))
    -- White goes under both drawings.
    printed = maybe art (pixels2 4 (\a b to -> (max <$> (peekByteOff a 3 :: IO Word8) <*> peekByteOff b 3) >>= pokeByteOff to 3) art) back
    allowed = case maskOriginal of
      Nothing -> id
      Just mask -> \w -> pixels2 1 (\a b to -> (peekByteOff b 3 :: IO Word8) >>= \m -> (if m >= 128 then peekByteOff a 0 else pure 0) >>= \v -> pokeByteOff to 0 (v :: Word8)) w (resample (optMirrored o) (snd (frameArt (sceneFrame main_))) (pixels 4 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 3) mask))
    inset = optWhiteShrink o * fromIntegral dpi / 25.4
    under
      | optWhiteShades o = pixels2 1 (\a b to -> (min <$> (peekByteOff a 0 :: IO Word8) <*> peekByteOff b 0) >>= pokeByteOff to 0) (plane 3 printed) (whiteUnder 1 inset printed)
      | otherwise = whiteUnder 77 inset printed

    black = Ink Nothing (0, 0, 0, 255) (0, 0, 0)
    whiteInk = if optSpots o then Ink (Just "White") (50, 10, 0, 0) (190, 225, 250) else black
    cutInk
      | optSpots o = Ink (Just "CutContour") (0, 255, 0, 0) (236, 0, 140)
      | optCutRed o = Ink Nothing (0, 255, 255, 0) (255, 0, 0)
      | otherwise = Ink Nothing (0, 255, 0, 0) (236, 0, 140)
    cutStroke = Stroke cutInk (optCutWidth o)

    whiteLayer ink = [Layer (word tongue "white") (Tint place ink w) | Just w <- [white]]
    artLayer space = Layer (word tongue "art") (Picture place (inked space art))
    backLayer space = [Layer (word tongue "back") (Picture place (inked space image)) | Just image <- [back]]

    -- The base's drawing and its white, around the base's middle on a scene's sheet.
    baseLayers s = [(baseAt, held picture) | Just image <- [baseOriginal], (stand, at) <- beside, let (baseAt, picture) = basePicture (optMirrored o) s stand (if optBaseApart o then (0, 0) else at) image]
    basePicture mirrored s stand at image = ((round (x * k - wide / 2), snd (frameSize (sceneFrame s)) - round (y * k + deep / 2)), onBase job stand k (Image.part ((cw - w) `div` 2, (ch - h) `div` 2) (w, h) (resample mirrored (cw, ch) image)))
      where
        k = fromIntegral (sceneDpi s) / 25.4 :: Double
        (x, y) = framePoint (sceneFrame s) at
        (wide, deep) = (k * fst (standBase stand), k * snd (standBase stand))
        (w, h) = (round wide, round deep) :: (Int, Int)
        cover = max (fromIntegral w / fromIntegral (imageWidth image)) (fromIntegral h / fromIntegral (imageHeight image)) :: Double
        (cw, ch) = (max w (round (fromIntegral (imageWidth image) * cover)), max h (round (fromIntegral (imageHeight image) * cover)))
    baseArt space s = [Layer (word tongue "baseArt") (Picture at (inked space image)) | (at, image) <- baseLayers s]
    baseWhite s = [Layer (word tongue "baseWhite") (Tint at whiteInk (atLevel (jobWhite job) (whiteUnder 77 inset image))) | jobWhite job > 0, (at, image) <- baseLayers s]
    cutLayers s = [Layer (partName part) (Lines cutStroke paths) | (part, paths) <- sceneCut s]
    noteLayers s = [Layer (word tongue "notes") (Marks (Stroke (Ink Nothing (0, 0, 0, 153) (102, 102, 102)) 0.15) (concatMap (measures (optInches o)) (sceneBoxes s))) | optNotes o]
    partName part = word tongue (case part of Cut -> "cut"; Hole_ -> "hole"; Joint -> "joint")

    pieceSheet space = sheetOf main_ (noteLayers main_ ++ backLayer space ++ whiteLayer whiteInk ++ [artLayer space] ++ (if optBaseApart o then [] else baseWhite main_ ++ baseArt space main_) ++ cutLayers main_)
    sizeOf s = let sheet = sheetOf s [] in (sheetWidth sheet, sheetHeight sheet)
    drawing s suffix =
      [ file ("cut" <> suffix <> ".svg") "svg" [svgFile (sizeOf s) (inkRgb cutInk) (optCutWidth o) [(partName part, paths) | (part, paths) <- sceneCut s]]
      , file ("cut" <> suffix <> ".dxf") "dxf" [dxfFile [(plainName part, paths) | (part, paths) <- sceneCut s]]
      , file ("cutline" <> suffix <> ".png") "cutline" (pngFile dpi (wholeLayer Rgb (sheetOf s []) (Lines (Stroke (Ink Nothing (0, 255, 255, 0) (255, 0, 0)) 0.35) (concatMap snd (sceneCut s)))))
      ]
    -- Old cutters read plain letters only.
    plainName part = case part of Cut -> "CUT"; Hole_ -> "HOLE"; Joint -> "SLOT"
    psd sheet = psdFile (optInks o) (`notElem` map (word tongue) ["white", "baseWhite", "back"]) [(partName part, paths) | (part, paths) <- cutOf sheet] sheet
    cutOf sheet = [(part, ps) | Layer name (Lines _ ps) <- sheetLayers sheet, part <- [Cut, Hole_, Joint], partName part == name]

    pieceFiles =
      [ file "artwork.png" "art" (pngFile dpi (wholeLayer Rgb (sheetOf main_ []) (Picture place art)))
      , concat [file "artwork-back.png" "art" (pngFile dpi (wholeLayer Rgb (sheetOf main_ []) (Picture place image))) | Just image <- [back]]
      , concat [file "white.png" "white" (pngFile dpi (wholeLayer Rgb (sheetOf main_ []) (Tint place black w))) | Just w <- [white]]
      ]
        ++ (if optBaseApart o then [] else baseDrawn main_)
        ++ drawing main_ ""
        ++ [ file "layers.psd" "psd" (psd (pieceSheet (optInks o)))
           , file "layers.pdf" "pdf" (pdfFile Layered (optPress o) (optInks o) title [pieceSheet (optInks o)])
           , file "pages.pdf" "pages" (pdfFile FlatX1a (optPress o) Cmyk title pages)
           ]
    baseDrawn s =
      [ concat [file "artwork-base.png" "art" (pngFile dpi (wholeLayer Rgb (sheetOf s []) content)) | Layer _ content <- baseArt Rgb s]
      , concat [file "white-base.png" "white" (pngFile dpi (wholeLayer Rgb (sheetOf s []) (Tint at black image))) | Layer _ (Tint at _ image) <- baseWhite s]
      ]
    -- One page for each thing the shop does: print, white, the back, cut.
    pages =
      [sheetOf main_ (artLayer Cmyk : (if optBaseApart o then [] else baseArt Cmyk main_))]
        ++ [sheetOf main_ (whiteLayer whiteInk ++ (if optBaseApart o then [] else baseWhite main_)) | Just _ <- [white]]
        ++ [sheetOf main_ (backLayer Cmyk) | isJust back]
        ++ concat [[sheetOf s (baseArt Cmyk s) | isJust baseOriginal] ++ [sheetOf s (baseWhite s) | isJust baseOriginal, jobWhite job > 0] | s <- apart]
        ++ [sheetOf s (cutLayers s) | s <- main_ : apart]

    -- The base in files of its own.
    apart = [scene dpi False (optNotes o) [baseCut job stand (0, 0)] (0, 0, 1, 1) | optBaseApart o, (stand, _) <- beside]
    baseFiles =
      concat
        [ baseDrawn s
            ++ drawing s "-base"
            ++ [ file "layers-base.psd" "psd" (psd sheet)
               , file "layers-base.pdf" "pdf" (pdfFile Layered (optPress o) (optInks o) title [sheet])
               ]
        | s <- apart
        , let sheet = sheetOf s (noteLayers s ++ baseWhite s ++ baseArt (optInks o) s ++ cutLayers s)
        ]

    -- The finished piece, with its sizes, for the shop to compare with, and the same from behind.
    preview = pngFile 200 (flattened Rgb (sheetOf small []) ([Picture (fst (frameArt (sceneFrame small))) (resample False (snd (frameArt (sceneFrame small))) original)] ++ [Picture at image | Just picture <- [baseOriginal], (stand, middle') <- beside, let (at, image) = basePicture False small stand middle' picture] ++ outlined small))
    small = scene 200 False True (piece : [baseCut job stand at | (stand, at) <- beside]) (plateDrawing plate)
    behind = pngFile 200 (flattened Rgb (sheetOf turned []) ([Picture (fst (frameArt (sceneFrame turned))) (backAt False (snd (frameArt (sceneFrame turned))) image) | Just image <- [backOriginal]] ++ outlined turned))
    turned = scene 200 True True [piece] (plateDrawing plate)
    outlined s = [Lines (Stroke (Ink Nothing (0, 0, 0, 0) (236, 0, 140)) 0.25) (concatMap snd (sceneCut s)), Marks (Stroke (Ink Nothing (0, 0, 0, 255) (60, 60, 60)) 0.2) (concatMap (measures (optInches o)) (sceneBoxes s))]

    facts = sheetText (factSheet job plate found (map fst (concat (pieceFiles ++ baseFiles))))

-- | What is left of a picture on the base: clear acrylic stays along the edge and around the slot. The picture is as
-- large as the base, at so many pixels to a millimetre.
onBase :: AcstaJob -> Stand -> Double -> Image -> Image
onBase job stand k image = pixelsAt 4 step image
  where
    (w, d) = standBase stand
    (slotW, slotD) = slotSize job stand
    step i j from to = do
      let x = (fromIntegral i + 0.5 - fromIntegral (imageWidth image) / 2) / k
          y = (fromIntegral j + 0.5 - fromIntegral (imageHeight image) / 2) / k
          edge = case jobBase job of
            "oval" -> inOval x y
            "rounded" -> boxed (w / 2 - baseCorner) (d / 2 - baseCorner) x y - baseCorner
            _ -> boxed (w / 2) (d / 2) x y
          inside = min (-edge) (boxed (slotW / 2) (slotD / 2) x y) - rim
          share = max 0 (min 1 (inside * k + 0.5)) :: Double
      forM_ [0 .. 2] $ \c -> (peekByteOff from c :: IO Word8) >>= pokeByteOff to c
      a <- peekByteOff from 3 :: IO Word8
      pokeByteOff to 3 (round (share * fromIntegral a) :: Word8)
    rim = 1
    boxed a b x y = let (p, q) = (abs x - a, abs y - b) in sqrt (max p 0 ^ (2 :: Int) + max q 0 ^ (2 :: Int)) + min (max p q) 0
    inOval x y =
      let (a, b) = (w / 2, d / 2)
          (m, n) = (sqrt ((x / a) ^ (2 :: Int) + (y / b) ^ (2 :: Int)), sqrt ((x / (a * a)) ^ (2 :: Int) + (y / (b * b)) ^ (2 :: Int)))
       in if n < 1e-6 then -(min a b) else m * (m - 1) / n

-- | A one-channel image, weaker.
atLevel :: Double -> Image -> Image
atLevel level
  | level >= 1 = id
  | otherwise = pixels 1 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 0 . weaker)
  where
    share = round (level * 256) :: Int
    weaker v = fromIntegral ((fromIntegral v * share + 128) `div` 256) :: Word8

measures :: Bool -> Bounds -> [[Point]]
measures inches (l, b, r, t) = across inches (b - 3) l r ++ upward inches (l - 3) b t

-- | The names of layers, as shops write them.
word :: Tongue -> Text -> Text
word tongue key = case (tongue, key) of
  (Ja, "art") -> "デザイン"
  (Ja, "white") -> "白版"
  (Ja, "back") -> "裏面デザイン"
  (Ja, "baseArt") -> "台座デザイン"
  (Ja, "baseWhite") -> "台座白版"
  (Ja, "cut") -> "カットライン"
  (Ja, "hole") -> "穴位置"
  (Ja, "joint") -> "差し込み口・ツメ"
  (Ja, _) -> "案内"
  (Pt, "art") -> "ARTE"
  (Pt, "white") -> "CALCO_BRANCO"
  (Pt, "back") -> "ARTE_VERSO"
  (Pt, "baseArt") -> "ARTE_BASE"
  (Pt, "baseWhite") -> "CALCO_BRANCO_BASE"
  (Pt, "cut") -> "FACA"
  (Pt, "hole") -> "FURO"
  (Pt, "joint") -> "ENCAIXE"
  (Pt, _) -> "GABARITO"
  (En, "art") -> "Artwork"
  (En, "white") -> "White"
  (En, "back") -> "Back artwork"
  (En, "baseArt") -> "Base artwork"
  (En, "baseWhite") -> "Base white"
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
  , s "Clear margin around the drawing" "Margem transparente em volta do desenho" <> ": " <> len (reqMargin (jobPlate job))
  , s "Sheet: clear acrylic, " "Chapa: acrílico cristal, " <> len (jobThickness job)
  ]
    ++ [s "Hole" "Furo" <> ": " <> len d | Just (_, d) <- [plateHole plate]]
    ++ concat
      [ [ s "Tab under the foot" "Pino sob o pé" <> ": " <> size (standTab stand) (jobThickness job)
        , s "Slot in the base" "Encaixe na base" <> ": " <> uncurry size (slotSize job stand)
        , s "Base: " "Base: " <> shape <> ", " <> uncurry size (standBase stand) <> s ", from the same sheet" ", da mesma chapa"
        ]
      | Just stand <- [plateStand plate]
      ]
    ++ [ ""
       , if isJust (jobBack job)
          then s "Printing: drawings on both sides, with the white between them. Seen through the sheet: the front's drawing, the white, the back's drawing" "Impressão: desenhos na frente e no verso, com o branco entre eles. Vistos através da chapa: o desenho da frente, o branco, o desenho do verso"
          else s "Printing: one side, color first and white behind it" "Impressão: um lado, primeiro a cor e o branco por trás"
       , if optMirrored o
          then s "The files are mirrored, for printing on the back of the sheet. Do not mirror them again." "Os arquivos estão espelhados, para imprimir no verso da chapa. Não espelhe de novo."
          else s "The files show the piece as seen from the front. Mirror all of them if you print on the back of the sheet." "Os arquivos mostram a peça vista de frente. Espelhe todos se for imprimir no verso da chapa."
       ]
    ++ [s "The back's drawing is shown as it lies on the front view, so its texts read backwards in the files. That is right." "O desenho do verso aparece como fica na vista de frente, então os textos dele saem ao contrário nos arquivos. Está certo assim." | isJust (jobBack job), not (optMirrored o)]
    ++ [s "The base has a drawing too, seen from above, with 1 mm left clear along its edge and around the slot" "A base também tem desenho, visto de cima, com 1 mm transparente na borda e em volta do encaixe" | isJust (jobBaseArt job)]
    ++ [ s "White plate" "Calço branco" <> ": " <> whiteWords
       , s "Color" "Cor" <> ": " <> (if optInks o == Cmyk then s ("CMYK for coated paper (" <> pressName <> "), at most 300% ink") ("CMYK para papel couché (" <> pressName <> "), no máximo 300% de tinta") else "RGB (sRGB)")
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
    size a c
      | optInches o = num 2 (a / 25.4) <> " x " <> num 2 (c / 25.4) <> " in (" <> num 1 a <> " x " <> num 1 c <> " mm)"
      | otherwise = num 1 a <> " x " <> num 1 c <> " mm"
    len v
      | optInches o = num 3 (v / 25.4) <> " in (" <> num 2 v <> " mm)"
      | otherwise = num 2 v <> " mm"
    shape = case jobBase job of
      "oval" -> s "oval" "oval"
      "rounded" -> s "rectangle with rounded corners" "retângulo com cantos arredondados"
      _ -> s "rectangle" "retângulo"
    pressName = case optPress o of
      Fogra39 -> "FOGRA39"
      Gracol -> "GRACoL 2006"
    whiteWords
      | jobWhite job <= 0 = s "none, the ink stays see-through" "nenhum, a tinta fica translúcida"
      | otherwise =
          (if optSpots o then s "spot ink \"White\" in the PDFs, black in the other files" "cor especial \"White\" nos PDFs, preto nos outros arquivos" else s "drawn in black (K 100%)" "desenhado em preto (K 100%)")
            <> (if optWhiteShades o then s ", in shades that follow the drawing" ", em tons que acompanham o desenho" else s ", solid" ", chapado")
            <> (if jobWhite job < 1 then s ", at " ", a " <> num 0 (100 * jobWhite job) <> "%" else "")
            <> s ", smaller than the drawing by " ", menor que o desenho em " <> num 2 (optWhiteShrink o) <> s " mm on every side" " mm de cada lado"
            <> (if isJust (jobMask job) then s ". I left some parts without white on purpose" ". Deixei partes sem branco de propósito" else "")
    cutWords =
      (if optSpots o then s "spot ink \"CutContour\"" "cor especial \"CutContour\"" else if optCutRed o then s "red" "vermelha" else "magenta (M 100%)")
        <> ", " <> num 2 (optCutWidth o) <> " mm, "
        <> if optJoined o then s "tab and hole are part of it" "pino e furo fazem parte dela" else s "tab, slot and hole on their own layer" "pino, encaixe e furo em camada própria"
    fileWords f
      | "artwork-back" `T.isPrefixOf` f = s "the back's drawing in RGB, as it lies on the front view" "o desenho do verso em RGB, como fica na vista de frente"
      | "artwork-base" `T.isPrefixOf` f = s "the base's drawing in RGB" "o desenho da base em RGB"
      | "artwork" `T.isPrefixOf` f = s "the drawing in RGB on a clear background" "o desenho em RGB com fundo transparente"
      | "white-base" `T.isPrefixOf` f = s "the base's white plate, in black on a clear background" "o calço branco da base, em preto com fundo transparente"
      | "white" `T.isPrefixOf` f = s "the white plate, in black on a clear background" "o calço branco, em preto com fundo transparente"
      | "cutline" `T.isPrefixOf` f = s "the cut line drawn in red" "a linha de corte desenhada em vermelho"
      | ".svg" `T.isSuffixOf` f = s "the cut line as curves, for Illustrator, CorelDRAW and Inkscape" "a linha de corte em curvas, para Illustrator, CorelDRAW e Inkscape"
      | ".dxf" `T.isSuffixOf` f = s "the cut line for laser cutters, in millimeters" "a linha de corte para corte a laser, em milímetros"
      | ".psd" `T.isSuffixOf` f = s "layers for Photoshop, with the cut line also as a path" "camadas para Photoshop, com a linha de corte também como demarcador"
      | "pages" `T.isPrefixOf` f = s "a page for each plate: the drawings, the white and the cut, by the rules of PDF/X-1a:2001" "uma página para cada chapa: os desenhos, o branco e o corte, pelas regras do PDF/X-1a:2001"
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
  "twoSides" -> s "The back is printed too. Some shops charge for the second side or print only one." "O verso também é impresso. Algumas gráficas cobram pelo segundo lado ou só imprimem um."
  "noWhite" -> s "There is no white behind the ink, so the colors will be see-through." "Não há branco por trás da tinta, então as cores ficam translúcidas."
  "partWhite" -> s "The white is not solid everywhere; some shops print only solid white." "O branco não é chapado em tudo; algumas gráficas só imprimem branco chapado."
  _ -> code
  where
    s = said tongue
