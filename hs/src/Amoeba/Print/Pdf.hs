{-# LANGUAGE OverloadedStrings #-}

-- | PDF files for print shops, written in one pass without holding them. A layered file has one optional content
-- group per layer; a flat one follows the rules of PDF/X-1a:2001 (ISO 15930-1): PDF 1.3, no transparency, layers or
-- RGB, only CMYK and spot inks, and the printing condition named.
module Amoeba.Print.Pdf
  ( PdfKind (..)
  , pdfFile
  ) where

import Amoeba.Export.Deflate (zlibParts)
import Amoeba.Print.Color (Press (..))
import Amoeba.Print.Image (Image (..), pixels, plane)
import Amoeba.Print.Path (Path (..), Point, Segment (..))
import Amoeba.Print.Png (filtered)
import Amoeba.Print.Sheet
import qualified Data.ByteString as B
import qualified Data.ByteString.Char8 as BC
import Data.List (intersperse, nub)
import Data.Maybe (mapMaybe)
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Data.Word (Word8)
import Foreign.Storable (peekByteOff, pokeByteOff)
import Numeric (showFFloat, showHex)

data PdfKind = Layered | FlatX1a
  deriving (Eq, Show)

-- | One object of the file: its number, its dictionary or value, and a stream's data.
data Object = Object Int [B.ByteString] (Maybe [B.ByteString])

-- | One page per sheet. Pictures must already be in the given space.
pdfFile :: PdfKind -> Press -> InkSpace -> Text -> [Sheet] -> [B.ByteString]
pdfFile kind press space title sheets = start : write (B.length start) [] objects
  where
    start = (if kind == FlatX1a then "%PDF-1.3\n%" else "%PDF-1.6\n%") <> B.pack [0xe2, 0xe3, 0xcf, 0xd3] <> "\n"

    -- Each stream's length goes in the object after it, known only once the stream is written.
    write at seen [] = [xref at (reverse seen)]
    write at seen (Object n dictionary Nothing : rest) =
      let bytes = B.concat ([shown n, " 0 obj\n"] ++ dictionary ++ ["\nendobj\n"])
       in bytes : write (at + B.length bytes) ((n, at) : seen) rest
    write at seen (Object n dictionary (Just parts) : rest) =
      let open = B.concat ([shown n, " 0 obj\n<< "] ++ dictionary ++ [" /Length ", ref (n + 1), " >>\nstream\n"])
       in open : stream at seen n (B.length open) 0 parts rest
    stream at seen n opened size (p : ps) rest = p : let size' = size + B.length p in size' `seq` stream at seen n opened size' ps rest
    stream at seen n opened size [] rest =
      let close = "\nendstream\nendobj\n"
          from = at + opened + size + B.length close
       in close : write from ((n, at) : seen) (Object (n + 1) [shown size] Nothing : rest)

    xref at places =
      B.concat $
        ["xref\n0 ", shown (length places + 1), "\n0000000000 65535 f \n"]
          ++ [padded 10 offset <> " 00000 n \n" | n <- [1 .. length places], Just offset <- [lookup n places]]
          ++ ["trailer\n<< /Size ", shown (length places + 1), " /Root 1 0 R /Info 2 0 R /ID [", identity, identity, "] >>\nstartxref\n", shown at, "\n%%EOF\n"]
    padded k n = let s = shown n in BC.replicate (k - B.length s) '0' <> s
    -- Any 16 bytes will do; the same file always gets the same ones.
    identity = "<" <> hex (B.take 16 (TE.encodeUtf8 title <> BC.replicate 16 '.')) <> ">"

    layers = [(p, l) | (p, sheet) <- zip [0 :: Int ..] sheets, l <- sheetLayers sheet]
    names = nub (map (layerName . snd) layers)
    spots = nub (mapMaybe (spotOf . layerContent . snd) layers)
    spotOf c = case c of
      Tint _ ink _ -> spotted ink
      Lines s _ -> spotted (strokeInk s)
      Marks s _ -> spotted (strokeInk s)
      Picture _ _ -> Nothing
    spotted ink = ink <$ inkSpot ink

    -- Objects 1 to 4 are fixed; then groups, spot inks, two graphics states, pages and pictures.
    groupAt i = 5 + i
    spotAt i = groupAt (if kind == Layered then length names else 0) + i
    statesAt = spotAt (length spots)
    pageAt p = statesAt + 1 + sum [3 + sum (map numbersOf (pictures s)) | s <- take p sheets]

    objects =
      [ Object 1 catalog Nothing
      , Object 2 info Nothing
      , Object 3 (["<< /Type /Pages /Count ", shown (length sheets), " /Kids ["] ++ intersperse " " [ref (pageAt p) | p <- [0 .. length sheets - 1]] ++ ["] >>"]) Nothing
      , Object 4 ["<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (", condition, ") /RegistryName (http://www.color.org) /OutputCondition (Offset printing on coated paper) /Info (", conditionName, ") >>"] Nothing
      ]
        ++ [Object (groupAt i) ["<< /Type /OCG /Name ", textString name, " >>"] Nothing | kind == Layered, (i, name) <- zip [0 ..] names]
        ++ [Object (spotAt i) (separation ink) Nothing | (i, ink) <- zip [0 ..] spots]
        -- Everything overprints: a spot plate under the art must not be cut out by it.
        ++ [Object statesAt ["<< /Type /ExtGState /OP true /op true /OPM 1 >>"] Nothing]
        ++ concat [page (pageAt p) sheet | (p, sheet) <- zip [0 ..] sheets]

    -- As the ICC's registry of printing conditions names them.
    (condition, conditionName) = case press of
      Fogra39 -> ("FOGRA39", "Coated FOGRA39")
      Gracol -> ("CGATS TR 006", "Coated GRACoL 2006")

    catalog =
      ["<< /Type /Catalog /Pages 3 0 R"]
        ++ [" /OutputIntents [4 0 R]" | space /= Rgb]
        ++ (if kind == Layered then [" /PageMode /UseOC /OCProperties << /OCGs [", groups, "] /D << /Name (Layers) /Order [", B.concat (intersperse " " (reverse groupRefs)), "] /ON [", groups, "] >> >>"] else [])
        ++ [" >>"]
    groupRefs = [ref (groupAt i) | i <- [0 .. length names - 1]]
    groups = B.concat (intersperse " " groupRefs)
    info =
      ["<< /Title ", textString title, " /Creator (Amoeba Playground) /Producer (Amoeba Playground) /CreationDate (D:20000101000000Z) /ModDate (D:20000101000000Z) /Trapped /False"]
        ++ [" /GTS_PDFXVersion (PDF/X-1:2001) /GTS_PDFXConformance (PDF/X-1a:2001)" | kind == FlatX1a]
        ++ [" >>"]
    separation ink =
      ["[/Separation /", nameOf (maybe "" id (inkSpot ink)), if space == Rgb then " /DeviceRGB" else " /DeviceCMYK", " << /FunctionType 2 /Domain [0 1] /N 1 /C0 [", none, "] /C1 [", colour ink, "] >>]"]
    none = if space == Rgb then "1 1 1" else "0 0 0 0"
    colour ink = case space of
      Grey -> "0"
      Cmyk -> let (c, m, y, k) = inkCmyk ink in B.concat (intersperse " " (map unit [c, m, y, k]))
      Rgb -> let (r, g, b) = inkRgb ink in B.concat (intersperse " " (map unit [r, g, b]))
    unit :: Word8 -> B.ByteString
    unit v = number (fromIntegral v / 255)

    -- A page, its content and the pictures it draws, numbered from `n` on.
    page n sheet =
      [ Object
          n
          ( ["<< /Type /Page /Parent 3 0 R /MediaBox [0 0 ", pt (sheetWidth sheet), " ", pt (sheetHeight sheet), "] /TrimBox [", trim, "] /Contents ", ref (n + 1), " /Resources << /ProcSet [/PDF /ImageC /ImageB] /ExtGState << /Over ", ref statesAt, " >>"]
              ++ (if null spots then [] else [" /ColorSpace <<"] ++ concat [[" /Ink", shown i, " ", ref (spotAt i)] | i <- [0 .. length spots - 1]] ++ [" >>"])
              ++ (if kind == Layered then [" /Properties <<"] ++ concat [[" /Layer", shown i, " ", ref (groupAt i)] | i <- [0 .. length names - 1]] ++ [" >>"] else [])
              ++ [" /XObject <<"]
              ++ concat [[" /Picture", shown i, " ", ref number_] | (i, number_) <- pictureNumbers (n + 3) sheet]
              ++ [" >> >>"]
              ++ [" /Group << /S /Transparency /CS " <> colours <> " >>" | kind == Layered]
              ++ [" >>"]
          )
          Nothing
      , Object (n + 1) ["/Filter /FlateDecode"] (Just (zlibParts [content sheet]))
      ]
        ++ pictureObjects (n + 3) sheet
      where
        (l, b, r, t) = sheetTrim sheet
        trim = B.concat (intersperse " " (map pt [l, b, r, t]))

    -- Every picture takes two numbers, for itself and its length, and two more for its alpha.
    pictureNumbers n sheet = take (length (pictures sheet)) (zip [0 :: Int ..] (scanl (+) n (map numbersOf (pictures sheet))))
    numbersOf (Picture _ _) | kind == Layered = 4
    numbersOf _ = 2 :: Int
    pictures sheet = [c | Layer _ c <- sheetLayers sheet, isPicture c]
    isPicture c = case c of
      Picture _ _ -> True
      Tint {} -> True
      _ -> False
    pictureObjects n sheet = concat [objectOf number_ c | ((_, number_), c) <- zip (pictureNumbers n sheet) (pictures sheet)]
    objectOf n (Picture _ image)
      | kind == Layered = [imageObject n colours [" /SMask ", ref (n + 2)] (withoutAlpha image), imageObject (n + 2) "/DeviceGray" [] (plane (imageChannels image - 1) image)]
      | otherwise = [imageObject n colours [] (onPaper image)]
    objectOf n (Tint _ ink image) = case (spotted ink, space) of
      (Just spot, _) -> [imageObject n (ref (spotAt (indexOf spot spots))) [] image]
      (Nothing, Cmyk) -> [imageObject n "/DeviceCMYK" [] (inBlack image)]
      _ -> [imageObject n "/DeviceGray" [] (pixels 1 (\from to -> (peekByteOff from 0 :: IO Word8) >>= pokeByteOff to 0 . (255 -)) image)]
    objectOf _ _ = []
    colours = case space of Rgb -> "/DeviceRGB"; Cmyk -> "/DeviceCMYK"; Grey -> "/DeviceGray"
    imageObject n colourSpace more image =
      Object
        n
        ( ["/Type /XObject /Subtype /Image /Width ", shown (imageWidth image), " /Height ", shown (imageHeight image), " /BitsPerComponent 8 /ColorSpace ", colourSpace]
            ++ more
            ++ [" /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors ", shown (imageChannels image), " /Columns ", shown (imageWidth image), " >>"]
        )
        (Just (zlibParts (filtered image)))

    content sheet = B.concat (["/Over gs\n"] ++ go 0 (sheetLayers sheet))
      where
        go :: Int -> [Layer] -> [B.ByteString]
        go _ [] = []
        go k (Layer name c : rest) = layered name (drawn k c) ++ go (if isPicture c then k + 1 else k) rest
        layered name ops
          | kind == Layered = ["/OC /Layer", shown (indexOf name names), " BDC\n"] ++ ops ++ ["EMC\n"]
          | otherwise = ops
        drawn k c = case c of
          Picture at image -> picture k at image
          Tint at _ image -> picture k at image
          Lines s paths -> stroked s (concatMap pathOps paths)
          Marks s runs -> stroked s (concatMap runOps runs)
        picture k (x, y) image =
          ["q ", px (imageWidth image), " 0 0 ", px (imageHeight image), " ", px x, " ", px (snd (sheetPixels sheet) - y - imageHeight image), " cm /Picture", shown k, " Do Q\n"]
        px n = number (fromIntegral n * 72 / fromIntegral (sheetDpi sheet))
        stroked s ops = ["q ", strokeColour (strokeInk s), pt (strokeWidth s), " w 1 j 1 J\n"] ++ ops ++ ["Q\n"]
        strokeColour ink = case spotted ink of
          Just spot -> "/Ink" <> shown (indexOf spot spots) <> " CS 1 SCN "
          Nothing -> colour ink <> (case space of Rgb -> " RG "; Cmyk -> " K "; Grey -> " G ")
    pathOps (Path from segments) = [point from, " m\n"] ++ concatMap segment segments ++ ["h S\n"]
    segment (Line p) = [point p, " l\n"]
    segment (Curve a b p) = [point a, " ", point b, " ", point p, " c\n"]
    runOps [] = []
    runOps (p : ps) = [point p, " m\n"] ++ concat [[point q, " l\n"] | q <- ps] ++ ["S\n"]

indexOf :: Eq a => a -> [a] -> Int
indexOf x xs = length (takeWhile (/= x) xs)

-- | A picture's colours without its alpha.
withoutAlpha :: Image -> Image
withoutAlpha image = pixels n (\from to -> mapM_ (\i -> (peekByteOff from i :: IO Word8) >>= pokeByteOff to i) [0 .. n - 1]) image
  where
    n = imageChannels image - 1

-- | A CMYK picture on bare paper: less ink where it is clear.
onPaper :: Image -> Image
onPaper = pixels 4 $ \from to -> do
  a <- peekByteOff from 4 :: IO Word8
  mapM_ (\i -> (peekByteOff from i :: IO Word8) >>= \v -> pokeByteOff to i (scaled v a)) [0 .. 3 :: Int]

scaled :: Word8 -> Word8 -> Word8
scaled v a = fromIntegral ((fromIntegral v * fromIntegral a + 127) `div` 255 :: Int)

-- | One channel as the black of CMYK.
inBlack :: Image -> Image
inBlack = pixels 4 $ \from to -> do
  v <- peekByteOff from 0 :: IO Word8
  mapM_ (\i -> pokeByteOff to i (0 :: Word8)) [0 .. 2 :: Int]
  pokeByteOff to 3 v

pt :: Double -> B.ByteString
pt mm = number (mm * 72 / 25.4)

point :: Point -> B.ByteString
point (x, y) = pt x <> " " <> pt y

-- | A number with up to four decimals, never in scientific notation, which PDF does not know.
number :: Double -> B.ByteString
number v
  | abs v < 0.00005 = "0"
  | otherwise = BC.pack (trimmed (showFFloat (Just 4) v ""))
  where
    trimmed s = case reverse (dropWhile (== '0') (reverse s)) of
      t | not (null t), last t == '.' -> init t
        | otherwise -> t

shown :: Int -> B.ByteString
shown = BC.pack . show

ref :: Int -> B.ByteString
ref n = shown n <> " 0 R"

hex :: B.ByteString -> B.ByteString
hex = B.concatMap (\w -> BC.pack (if w < 16 then '0' : showHex w "" else showHex w ""))

-- | Text as UTF-16 with its byte order mark.
textString :: Text -> B.ByteString
textString t = "<feff" <> hex (TE.encodeUtf16BE t) <> ">"

-- | A name, with anything but plain letters and digits escaped.
nameOf :: Text -> B.ByteString
nameOf t = B.concat (map escaped (B.unpack (TE.encodeUtf8 (T.strip t))))
  where
    escaped w
      | (w >= 48 && w <= 57) || (w >= 65 && w <= 90) || (w >= 97 && w <= 122) = B.singleton w
      | otherwise = "#" <> hex (B.singleton w)
