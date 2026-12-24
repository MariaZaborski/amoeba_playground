# Risograph print studios: file requirements and physical facts

Research date: 2026-12-24. Web only.

**Evidence labels**
- **[V]** I read this on the cited page or in the cited PDF.
- **[V-s]** Seen only through a tool that summarises and quotes the page (JAM pages: server refused direct download; Spectrolite how-to pages: JavaScript-only, seen as search extracts). Re-check the wording before quoting it in public.
- **[C]** Computed here from verified numbers.
- **[A]** My recommendation or engineering assumption. No source states it.
- **[GAP]** Looked for, not found.

---

## 0. Coverage

| Requested | Result |
|---|---|
| レトロ印刷JAM (Osaka/Tokyo) | Full specs [V-s] |
| Hand Saw Press Tokyo | Specs [V]; it recommends JAM's how-to page for data preparation |
| Other Japan | Try Many Times Club (Tokyo), 石引パブリック, 中野活版印刷店 [V] |
| Risotto (Glasgow) | Full specs [V] (3 web pages + Print Bible PDF, 2021) |
| Out of the Blueprint (Edinburgh) | Full specs [V] |
| Tiny Splendor (Berkeley/LA) | Partial [V] |
| Knust/Extrapool (Nijmegen) | Paper and ink facts only [V]; file specs [GAP] |
| Risotrip (Brazil) | Full specs [V] |
| Hato Press | Its guide URL (hatopress.net/printing) is now 404 [GAP] |
| Colorama | Print pages carry no specs or are 404 [GAP]. Stencil.wiki says it measures skew per drum |
| Perfectly Acceptable, Risolve | Sites unreachable from here [GAP] |
| Other Brazilian studios | No specs found [GAP]. Risotropical and Estúdio Missô: opened, no print specs. Entrecampo: homepage returned 404. Estúdio Pilha, Fuio: unreachable. Defei.to: no readable text. Meli-Melo, Selva, Volúsia, Riso Ativa: only social/blog links on stencil.wiki, not opened |
| Sala Aberta, Banca Tatuí, Gráfica Fábrica | Not listed on stencil.wiki's Brazil page; no riso specs surfaced in the general Brazil searches (not searched individually) [GAP] |
| "Hurricane?" | Probably Hurrikan Press (Hungary, on stencil.wiki); site unreachable [GAP] |
| RISO manuals | SF9350 EII, MH, driver guides for EZ/MZ10 and MH/MF/SF, Mac driver [V] |

Added because they publish real specs: Good Press (Glasgow), Kaki Press (UK), Oxford GreenPrint (UK), Risofort (Germany), Terry Bleu (NL), Ki-Lab (Lithuania), ARRRE (Madrid), Helio Press (Australia), Moniker Press and Possible Worlds (Canada), Outlet PDX, Martian Press, Reprographixxx, Risolana (US), and the SAIC, MCAD, MICA, FIT university print labs (US).

**Brazil caveat:** only one Brazilian studio's published spec was found. Do not describe a "Brazilian norm" from it. Ask Meli-Melo, Entrecampo and Selva directly.

---

## 1. Per-studio specs

### Japan

**レトロ印刷JAM** [V-s]
https://retroinsatsu.com/howto/ · /howto/check/ · /howto/filetype/ · /howto/ordertype/ · /howto/grayscale/ · /howto/book/ · /about/quality/ · /paperink/ink-list/ · /paperink/ink-feature/
- Format: AI, PSD, JPG accepted. **PDF is discouraged** ("非推奨": density/transparency shifts; excluded from reprint guarantee). PNG is not mentioned.
- **1版1ファイル**: one file per ink; layered or multi-artboard files are sent back.
- 300–600 dpi. PSD: グレースケール or モノクロ2階調, flattened. JPG: maximum quality. Avoid "Save for web"/quick export because it drops to 72 dpi. They do not scale files.
- Density comes from K value, not opacity.
- Bleed product (裁ち落とし): canvas = trim + 6 mm (3 mm each side); keep content 3 mm inside trim. Custom size 30×55 mm to **277×400 mm**.
- Border product (フチあり): 5 mm border on thin/medium stock; 10 mm on thick A3.
- Crop marks (トンボ): only for Illustrator bleed files. **Not needed** for PSD/JPG/PDF; not needed for border jobs.
- Large solids: lower to **K80–90%**.
- Gradients: tones around 3–5% break off to white; set the lower limit at 5%.
- Tone differences of 5–10% may not show; for pale/bright inks use ≥30% difference.
- Customer halftone in Clip Studio: keep under 60 lines.
- Misregistration: up to **2–3 mm** is outside the guarantee. Trimming can also be off 2–3 mm.
- Roller dirt: "タイヤ跡" about **30 mm wide**, on A3/B4/J1/J2 with 3+ colours on one side or double-sided.
- File name must contain the ink's chip code. Examples: `omote-kuro.pdf`, `ura-ao.pdf`; `wakaba.pdf`, `ao.pdf`, `kuro.pdf`.
- Finished sample (仕上がり見本) accepted as reference. Without it, JAM prints text/key lines on top. Gold always ends on top.
- Books: saddle stitch = multiple of 4, submitted as the unbound sheet spreads (customer appears to impose; the page contrasts it with other bindings that need no 面付け). Names follow **sheet order, not page number**: `honbun01_omote_<ink>`, `honbun01_ura_<ink>`. Two folders: 印刷用データ and 見本, zipped. Perfect binding: ~10 mm clear at the gutter.
- 30+ inks. Chip codes: Ku黒 Hai灰 Nibi鈍色 Shi白 Tm透明 Gold金 Cha茶 Oud黄土 Miz水 Sky Ao青 Kon紺 Nk濃紺 Mu紫 Brdボルドー Lav Moもも Ak赤 Shu朱 Dai橙 Ki黄 Kim黄緑 Wa若葉 Mid緑 Lamu Mnt Cit Aqa Cor K-R/K-P/K-O/K-G/K-Y (fluorescent red/pink/orange/green/yellow).

**Hand Saw Press Tokyo** [V] http://www.handsawpresstokyo.com/riso-print.html
- Separate grayscale image per colour. For several colours it is "better to **add registration marks**".
- Sheet sizes B5, A4, B4, A3; custom 100×246 to 320×432 mm. Uncoated only, 46–210 g/m².
- Links to JAM's how-to page as recommended data guide. Printable margin is not stated.

**Try Many Times Club, Tokyo** [V] https://trymanytimes.club/pages/riso入稿データの作り方
- Opposite packaging rule: **one file, one artboard per ink**; do not split files. Grayscale or 2-level.
- ≥5 mm clear margin. Embed images, outline text.
- Solids: at most ~**70% of the image area and ~70% density**.
- Paper up to 329×483 mm, master A3. About 55–300 kg (Japanese ream weight). No coated stock.

**石引パブリック** [V] https://ishipub-printing.com/risograph_printing/about/
- Random misregistration **1–2 mm**. Large 100% solids may be unprintable.
- Customer picks halftone: **106, 71 or 43 lines**; not selectable when the plate has small text.

**中野活版印刷店** (letterpress.so) [V] https://www.letterpress.so/service/risograph/
- 5 mm unprintable on all sides. Accepts .ai .psd .indd .jpeg; **avoid PDF** (driver trouble). CMYK or grayscale.
- Outline text and attach a PDF of the finished image.
- Large 100% solids curl the paper and leave needle marks (針跡). Roller marks if ink is not dry; suggests printing over two days.

### United Kingdom and Europe

**Risotto, Glasgow** [V] https://risottostudio.com/pages/basic-print-setup · /pages/advanced-print-setup · /pages/printing-faq · Print Bible: https://cdn.shopify.com/s/files/1/0549/0003/1648/files/RISOTTO_Studio_PRINT_GUIDE_2021_DIGITAL.pdf
- Flattened PDF per colour, greyscale, 300 dpi, A3 size, **10 mm clear border**.
- Bleed **4 mm**, must stay inside printable area. A3 full-bleed poster ends at about 270×393 mm.
- Marks: none for A3 posters ("no need to add crop marks or registration marks"); crop marks required on trimmed products.
- Coverage: never 100% over the whole sheet; drop to 75%. Large solids 75–85%. Solids over ~3 cm²: 95%. Borders 75%.
- Gradients 10–90%; machine does not print 10→0% well. Rasterise gradients.
- Type: min 7 pt; knocked-out text ≥8 pt. Lines min 0.5 pt (web) or 0.25 pt (2021 PDF): the two disagree. Registration black for small type; K100 for ≥14 pt.
- Max 4 inks per side recommended.
- Shift **2–3 mm**.
- Halftone by machine. Offers Grain, Screen 43, 71, 106 and describes each (section 5.3).
- Names: `Peter_Red_A.pdf`, `Peter_Blue_B.pdf`, `Peter_proof.pdf`; double-sided `Peter_Side1_Red_A.pdf`. Letter = plate/order. Full-colour proof requested.

**Out of the Blueprint, Edinburgh** [V] https://outoftheblueprint.org/files/
- Greyscale PDF per ink, A3, 300 dpi, flattened. 10 mm margins → **400×277 mm**.
- **≤75% ink coverage per layer.** Reduce or invert if too much solid black (can crash the driver).
- Heavy ink at the top edge causes marks; rotate 180° if the bottom is lighter.
- Registration black for text ≤12 pt. Avoid knocked-out text.
- Shift up to **3 mm** in any direction.
- Grain Touch by default or Screen-covered; studio chooses unless told.
- Name `artworkname_inkcolour.pdf`. Full-colour proof required.
- Booklets: customer paginates; multiple of 4; up to 40 pages stapled; templates supplied.

**Good Press, Glasgow** [V] https://goodpress.co.uk/pages/file-preparation
- PDF, B/W or greyscale, 300 dpi, one file per colour. Printable **281×404 mm**. Bleed 5 mm. Crop marks if trimmed.
- Type ≥8 pt, registration black. Low-res mock-up if >1 colour.
- Books: inner pages as **single-page PDF**; cover as a spread.
- Names `ABC_ARTWORK_A3_YELLOW.pdf`.

**Kaki Press, UK** [V] https://kakipress.uk/riso-print-guide/
- A3, 300 dpi, outer 5 mm unprintable → **287×410 mm**. Template marks the central roller zone.
- Names by ink (`fluopink.pdf`, `aqua.pdf`) plus `proof.jpg`.

**Oxford GreenPrint, UK** [V] https://oxfordgreenprint.com/home/design-for-riso/
- **283×406 mm**; leave ≥7 mm, 10 mm preferred. PDF or high-res JPG per colour. 600 dpi ideal, 300 fine.
- Big blocks <70%. Shift 1–2 mm. Keep ~5 mm between text and an enclosing box of another colour.

**Risofort, Germany** [V] https://risofort.press/wp-content/uploads/2022/02/Print-Guide_web_02-2022.pdf
- Greyscale PDF **600 dpi**, one layer/page per colour. **410×287 mm**; 404×281 with 3 mm bleed.
- **Crop marks wanted** if >2 colours, bleed, trimming, or double-sided; offset 3 mm.
- Up to 1 mm inaccuracy. 60–300 g/m².

**Terry Bleu, Netherlands** [V] https://www.terrybleu.com/pages/riso-printing
- **287×410 mm**; 5 mm margin, 10 mm if heavily inked. 300 dpi. Flats 80–90%, never 100%. Text ≥6 pt, lines ≥0.25 pt. Rollers 2 cm wide. 60–250 g/m².

**Ki-Lab, Lithuania** [V] https://www.kilab.lt/riso-printing-guide
- States **291×413 mm**, yet asks for a 10 mm blank border. PDF in **CMYK mode, K channel only**. 300 dpi.
- Large areas ≤80%, block colour ≤75%. Tolerance 1–3 mm. Colour JPEG required.

**ARRRE, Madrid** [V] https://www.arrrre.com/guia-de-impresion
- 7 mm margins → **283×406 mm**. Greyscale PDF per colour, ≥300 dpi, plus colour proof. Max 4 inks per side.
- Type 7–8 pt in one colour, **≥20 pt in several colours**. Lines <0.5 pt may vanish. 75–200 g/m².

**Knust / Extrapool, Nijmegen** [V] https://extrapool.nl/about-knust-press/
- 40+ drums in A3 and **A2**. Rice-oil ink "in principle does not dry". Uncoated only. File specs [GAP].

### North America and Australia

**Moniker Press, Vancouver** [V] https://monikerpress.ca/file-setup
- PDF preferred; **TIF, PSD, PNG ok**. 300–600 dpi. Greyscale/K. To-size plus 0.125″ bleed.
- **Do not include crop, registration or bleed marks.** Print area 10.5×16.5″. Safe zone 0.25–0.5″.
- Names `1A_GRY_AndersArt.pdf` (print number + side, 3-letter ink, project). Books `inkcolour_projecttitle.pdf`.
- Books: **single pages in reading order**, blanks included, one PDF per ink. No bleed on the spine for saddle stitch. Studio imposes.
- Colour mock-up required for books with 2+ colours.
- Grain-touch for graphics/scans, halftone for photos.

**Outlet PDX, Portland** [V] https://www.outletpdx.com/file-setup
- PDF per ink; 10.5×16.5″; 300–600 dpi; **no marks**; type ≥6 pt; lines ≥0.5 pt.

**Possible Worlds, Ottawa** [V] https://possibleworldsshop.com/risograph-set-up
- Greyscale PDF, 300–600 dpi, 10.5×16.5″. Large areas ≤**50%**. Type ≥6 pt, lines ≥0.25 pt. Black as **RGB 0,0,0**. Shift 1–3 mm. Name with colour + A/B order. Colour mock-up.

**Martian Press** [V] https://www.martian.press/print
- 10.75×16.75″. PDF per ink; booklets single pages in reading order or packaged INDD. Notes ink is **not lightfast**.

**Reprographixxx, Bay Area** [V] https://reprographix.ink/risograph-printing/guide/
- **PDF only, not JPG or PNG.** 0.25″ margin. 71 LPI default. Name "Maria – green.pdf".

**Risolana, New Mexico** [V] https://www.risolana.org/printing
- JPEG, PNG or PDF; 300–600 dpi; 0.25–0.5″ border; large areas ≤80%; type ≥6 pt; `SunsetPicture_2022_SCARLET.pdf`.

**Tiny Splendor** [V] https://www.tinysplendor.com/print-services
- PSD or JPEG preferred; also PDF, AI, PNG. **Separations as layers in one PSD.** 300 dpi, 600 for detail. 11×17″ max. No ink cap.

**SAIC Service Bureau** [V] https://sites.saic.edu/servicebureau/wp-content/uploads/sites/20/2025/03/EverythingRiso_2024.pdf
- 10.25×16.25″. Bleed 0.125″. Solids 70–85%; ~50% across a full page. Max 80 gsm (stricter than anyone else). Composite required. `Lastname_Filename_Color_Quality_Side.pdf`.

**MCAD** [V] https://intranet.mcad.edu/sites/default/files/knowledgeBase/riso-info-booklet-f23.pdf
- 10.25×16.25″. Native layered files or TIFF preferred. Keep ink out of a 1″-wide strip down the middle and of the lead edge. Light colours first. Type ≥6 pt. Colour mock-up.

**MICA GradLab** [V] https://gradlab.mica.edu/RisoPrinting
- 600 dpi recommended. ≥0.25″ margin, 1″ recommended. Roller path **1″ down the centre**. 46–210 gsm. +25 spare sheets per pass.

**FIT** [V] https://www.fitnyc.edu/documents/printfx/pfx-guide-riso.pdf
- Large flats 80–90%, never 100%. 4–8 h before colours 3/4.

**Helio Press, Australia** [V] https://static1.squarespace.com/static/58107f74c534a5c1440c5ebd/t/59f7ca6de31d194935e950e4/1509411490584/helio+riso+guide.pdf
- **287×410 mm**; bleed 4 mm; crop marks inside printable area; 300–600 dpi.
- <60% dense area per layer, or ≤75% density. Rollers grab the top **5 cm**: keep light.
- Shift 1–3 mm; suggests **0.5 mm overlap**. Customer imposes zines. `Saturn_Ashley_Seafoam.pdf` + `Saturn_Ashley_Preview.jpg`.

### Brazil

**Risotrip** [V] https://risotrip.co/Impressao · https://risotrip.co/Duvidas-Frequentes
- **PDF/X-1a:2001**, greyscale, 300 dpi, one per colour. 10 mm margins → **277×400 mm** (20 mm sides if heavy solids).
- Bleed ≥3 mm; 5 mm safe zone. Crop marks, bleed and registration marks must sit inside the print area; crop marks unnecessary without trimming.
- Max density 96% generally, **85% for solids**. Gradients 10–90%.
- Type ≥6 pt; knocked-out ≥8 pt; registration black under 12 pt; lines ≥0.25 pt.
- No halftone in the file: driver does it, studio picks AM or FM.
- Accepts **2–3 mm** registration variation as normal. Dry ~24 h between passes.
- `seunome_azul.pdf` + colour simulation. 80–210 g. Books: multiple of 4.
- No multiply/transparency left in the export.

---

## 2. Parameter table

| Parameter | Observed range | Suggested default [A] | Notes |
|---|---|---|---|
| Files per ink | One per ink: nearly all. Exceptions: Tiny Splendor (one layered PSD), Try Many Times (one file, artboards), MCAD (layered native) | One per ink | |
| Format | PDF: most Western studios. PSD/JPG/AI: JAM, Nakano (both advise against PDF). TIF/PSD/PNG tolerated: Moniker. PNG/JPEG: Risolana. PDF only: Reprographixxx | PDF; PSD preset for Japan | Largest regional split |
| Colour mode | 8-bit greyscale; K-only CMYK (Ki-Lab); RGB 0,0,0 (Possible Worlds) | DeviceGray, no profile conversion | RISO driver guide: K100 in CMYK may print hatched; use RGB 0/0/0 [V] |
| Resolution | 300 min; 300–600 common; 600 required by Risofort | 600 | 300 option for file size |
| Sheet | A3 / 11×17″; A2 at Knust and Drucken3000 | A3 | |
| Unprintable margin | 3–5 mm (machine) to 10 mm (Risotto, OOTB, Risotrip) | 10 mm = 277×400 | Accepted by every A3 studio that states an area |
| Max area | 277×400 / 281×404 / 283×406 / 287×410 / 291×413; US 10.25×16.25″ to 10.75×16.75″ | 277×400; US 10.25×16.25″ | |
| Bleed | 3 mm (JAM, Risotrip, Risofort), 0.125″ (N. America), 4 mm (Risotto, Helio), 5 mm (Good Press) | 3 mm, choices 4 and 5 | Must fit inside printable area |
| Safe zone | 3 mm (JAM), 5 mm (Risotrip), 6–13 mm (Moniker) | 5 mm | |
| Registration marks | Wanted: Hand Saw Press. Forbidden: Moniker, Outlet. Unneeded: Risotto | Off | |
| Crop marks | Wanted when trimming: Risotto products, Good Press, Risofort, SAIC. Forbidden: Moniker, Outlet. Not needed for raster: JAM | Off; on when trimming | |
| Max tone in large solids | 50% (Possible Worlds), 70% (Oxford, Try Many Times), 75–85% (Risotto), 80–90% (JAM, FIT, Terry Bleu), 85% (Risotrip, Exploriso) | 85%, warn above | Small type and lines stay at 100% |
| Dense area per plate | ≤60% (Helio), ≤70% (Try Many Times), ≤75% (OOTB) | Warn at 60%, strong warning at 75% | |
| Min printable tone | 3–5% (JAM), 0–5% (Exploriso), 10% (Risotto, Risotrip) | Warn for 1–9% | |
| Min positive type | 6–8 pt | 7 pt | |
| Min knocked-out type | 8 pt (Risotto, Risotrip) | 8 pt, bold | |
| Multicolour type | ≥20 pt (ARRRE); others say do not | One plate only | |
| Min line | 0.25–0.5 pt | 0.5 pt (0.18 mm) | |
| Trap | 0.5 mm (Helio); 0.1–0.35 mm presets, max 0.5 mm (Spectrolite) | 0.3 mm, range 0–1 | Trap cannot cover a 2–3 mm shift |
| Colours | ~4 per side (Risotto, ARRRE); no cap (Tiny Splendor) | Warn above 4 | |
| Halftone | Studio/machine makes it: nearly all. JAM accepts customer dots <60 lines. Ishibiki offers 106/71/43 | Continuous tone | |
| Composite | Required or requested by most | Always include | |
| Zine pages | Single pages, studio imposes: Good Press (inners), Moniker, Martian. Customer imposes: OOTB, Helio, JAM saddle stitch (inferred) | Single pages in reading order | |
| Paper | 46–210 g/m² official; studios claim up to 300–350 | Uncoated, 80–200 | |

---

## 3. Toggles, ranked by how many studio differences they resolve [A]

1. **Printable area**: 10 / 8 / 7 / 5 mm / machine maximum, plus US tabloid presets.
2. **File type**: greyscale PDF / flattened greyscale PSD / TIFF / PNG / max-quality JPG.
3. **Marks**: none / crop only / crop + registration.
4. **Trim and bleed**: bordered print, or bleed 3 / 4 / 5 mm.
5. **Solid limit**: off / 90 / 85 / 75 / 70 %, applied to large areas only.
6. **Resolution**: 600 / 300.
7. **Naming preset**: generic / JAM chip codes / Risotto / Moniker.
8. **Tone**: continuous (default) / pre-screened 1-bit with lpi and angle.
9. **Pages**: single pages / imposed A3 sheets.
10. **Packaging**: file per ink / one layered PSD / one multi-page PDF.

1–5 cover almost every conflict found among the studios with published specs. Studio presets (JAM, Risotto, OOTB, Risotrip, generic A3, generic tabloid) are friendlier than ten raw switches.

---

## 4. Universal kit

```
<project>_riso-kit.zip
  print/
    <project>_A3_front_01_blue.pdf
    <project>_A3_front_02_fluopink.pdf
  proof/
    <project>_A3_front_proof.jpg      colour simulation
  kit.txt                             plain-text job sheet
```

**Filename**: `<project>_<size>_<side>_<order>_<ink>.<ext>`. ASCII, no spaces. Ink always last, because ink in the name is the one near-universal rule. For books, use `sheet01-front` for imposed work or one multi-page PDF per ink for reading order. JAM preset: replace ink with the chip code (`Ao`, `K-P`).

**Each plate**: identical pixel size on every plate; black = ink, white = none; flattened, no alpha, no colour profile; physical size embedded.

**Pixel sizes at 600 dpi [C]**: A3 sheet 7016×9921 (~70 MB uncompressed, 8-bit); 277×400 mm 6543×9449; 287×410 mm 6780×9685. At 300 dpi, A3 is 3508×4961.

**kit.txt**: sheet and trim size, bleed, dpi, inks with stencil.wiki hex and nearest Pantone, order, coverage % per plate, halftone preference, trap, quantity and paper left blank for the artist, preset used. Keep it short.

**Preflight warnings [A thresholds]**: large area above the solid limit; heavy ink in the central 30 mm strip or the leading 50 mm; tones of 1–9%; near-white background dirt; lines <0.5 pt; art outside the printable area; >4 inks.

**Raster limitation**: Risotto, OOTB, Moniker and Exploriso all say the machine treats live/vector text as line work and raster text as image. A raster-only kit must say so. Export at 600 dpi and keep line art at exactly 100% black. Exact solid behaviour depends on the driver's line-art mode.

---

## 5. Physical simulation targets

### 5.1 Resolution
- 600×600 dpi: MZ970/990/1070/1090, ME9350/9450, MF9350/9450, SF9350/9450, MD6650. 300×600: SF5xxx. "600e" (rectangular 600×300): MZ770/790, ME6350, MD5650. [V] stencil.wiki series pages and Elongation page.
- One 600 dpi pixel = 0.042 mm [C].

### 5.2 Printable area
- RISO SF9350 EII and MH manuals: maximum **291×413 mm** (Ledger drum 291×425). Margins on standard paper: **5 mm lead edge, 2 mm trailing, 3 mm each side**; 5 mm sides on custom sizes. [V]
  https://www.riso.com/download/manual/sfeii/UsersGuide_RISO%20SF9350EIIAG_ENG.pdf · https://www.riso.com/download/manual/mh/UsersGuide_RISO%20MH_ENG.pdf

### 5.3 Tone
- **Grain-touch** = FM: varies the *number* of dots. **Screen-covered** = AM: varies dot *size*. [V] RISO driver guides.
- Screen 38–200, **default 71**; angle 0–90°, **default 45°**. The Mac driver offers only 43/71/106. [V]
  https://www.riso.com/download/manual/mh/UsersGuide_PrinterDriver_ENG.pdf · https://www.riso.com/download/manual/sfeii/PrinterDriver_UsersGuide_MAC_ENG.pdf
- Look: grain is softer and lighter; 43 is chunky and lighter overall; 71 is the middle; 106 is boldest with the most gradient stepping (Risotto) [V]. Grain is "small, almost squiggly shapes" (Moniker) [V].
- Exploriso: 38 coarsest, 60 compromise, 90–105 all-round, >120 only for flat images. [V]
- Angles: 4 inks 45 darkest / 75 / 15 / 0 lightest; 3 inks 45/75/15. For 2 inks Exploriso puts the darker at 75 and lighter at 45; Spectrolite [V-s] reverses this. Keep ≥30° apart (Spectrolite).
- Highlights: cut to paper below ~5%; unreliable to 10%.
- **Dot gain: no measured riso figure found [GAP].** Do not copy an offset value and call it riso. Expose one curve parameter and calibrate it from a scanned step wedge.

### 5.4 Registration
| Component | Number | Source |
|---|---|---|
| Overall shift between passes | ≤1 (Risofort), 1–2 (Ishibiki, Oxford), 1–3 (Helio, Ki-Lab, Possible Worlds), 2–3 (JAM, Risotto, Risotrip), ≤3 mm (OOTB) | [V], JAM [V-s] |
| Operator adjustment step | 0.5 mm; 0.1 mm in fine mode | [V] stencil.wiki Print position |
| Skew | "a fraction of a degree", differs per drum | [V] stencil.wiki Skew |
| Stretch along feed | 0–3 mm if uncalibrated | [V] stencil.wiki Elongation |
| Two inks in one pass | Very consistent with each other; the pair still wanders on the sheet | [V] stencil.wiki Ink layer order |

- 0.1° skew across 420 mm moves the far edge 0.73 mm [C].
- Studio figures are tolerances, not measured distributions.
- Suggested model [A]: per plate fixed offset (σ≈0.4 mm) + per sheet jitter (σ≈0.3 mm) + skew ±0.1° + feed-direction stretch 0–0.1%. Normal view under 1 mm; "worst accepted" preset 2–3 mm. All from the preset seed.

### 5.5 Ink on paper
- Inks are translucent; every studio recommends **Multiply** as the preview. Paper colour tints everything. [V]
- **Metallic Gold is nearly opaque** and looks on top whatever the order. Cornflower, Bubblegum, Mint and Bisque are listed as more opaque. White is not fully opaque (Martian). [V]
- Second ink is accepted less well over the first; order shifts the hue. [V] Exploriso, stencil.wiki
- Improvement on flat Multiply [A]: multiply per halftone dot, not on averaged tones; reduce second-ink strength slightly on overlaps; near-opaque blend for gold.
- Ink **never fully dries** (soy or rice-bran oil/water emulsion, absorbed). Uncoated paper only. [V]

### 5.6 Print order: sources disagree
- Light first: MCAD. Dark first for halftones, but light first when the dark plate is heavy: Exploriso.
- Stencil.wiki: no fixed rule. Low coverage first, more opaque inks first, fluorescents and warm colours late.
- Default [A]: lightest coverage first, key/text plate last, user can reorder.

### 5.7 Defects
| Defect | Fact | Simulate as |
|---|---|---|
| Uneven solids | Never even at 100%; flooding, pinholes, "tide marks" at 90–100% | Low-frequency density variation + pinholes, growing with coverage and paper texture |
| Drum bands | Full flats show **three slightly darker fields** (three nozzles) | Three faint bands [V stencil.wiki Glossary]; direction not stated |
| Tyre marks | Central strip: 20 mm (Terry Bleu), 25 mm (MCAD, MICA), ~30 mm (JAM); from wet ink on later passes; erasable | Faint strip on later passes only |
| Needle mark | Scratch/drag line at the lead edge or centre with heavy ink | Thin line, only with heavy lead-edge ink |
| Set-off | Ink transfers to the back of the next sheet; stronger on two-sided/heavy work | Off by default |
| Lead edge | Top 50 mm sensitive (Helio) | Preflight, not visual |

No source gives a percentage for density variation [GAP]. ±3–6% on solids is a starting guess [A].

### 5.8 Paper
- RISO: 46–210 g/m², no coated, art, thermal or deckle-edged stock. [V] Studios report 50–300; Exploriso tested 350.

### 5.9 Inks
Source: stencil.wiki https://stencil.wiki/wiki/Category:Riso_inks and each ink's page [V]. CC BY-NC-SA 4.0: check the licence before shipping the table in a product. Hex values are approximations. Lab and Pantone as printed there.

| Ink | Hex | Lab | Pantone | Active studios |
|---|---|---|---|---|
| Black | #000000 | – | Black U | 89% |
| **Fluorescent Pink** | #FF48B0 | 71, 75, -16 | 806 U | 78% |
| Yellow | #FFE800 | 90, -3, 90 | Yellow U | 74% |
| Blue | #0078BF | – | 3005 U | 58% |
| Green | #00A95C | 58, -52, 19 | 354 U | 51% |
| Bright Red | #F15060 | 55, 66, 35 | 032 U | 40% |
| **Fluorescent Orange** | #FF7477 | 75, 61, 35 | 805 U | 37% |
| Medium Blue | #3255A4 | 36, 14, -48 | 286 U | 31% |
| Teal | #00838A | 37, -30, -9 | 321 U | 31% |
| Red | #FF665E | 62, 63, 43 | Warm Red U | 30% |
| Orange | #FF6C2F | 67, 56, 63 | Orange 021 U | 28% |
| Aqua | #5EC8E5 | 71, -30, -26 | 637 U | 28% |
| Sunflower | #FFB511 | – | 116 U | 27% |
| Purple | #765BA7 | 33, 16, -22 | 2685 U | 26% |
| Flat Gold | #BB8B41 | 44, 6, 30 | 126 U | 22% |
| Metallic Gold | #AC936E | 67, 8, 20 | 874 U | 22% |
| Mint | #82D8D5 | 82, -31, -7 | 3242 U | 20% |
| Federal Blue | #3D5588 | 37, 2, -38 | 281 U | 18% |
| Violet | #9D7AD2 | 55, 23, -41 | 2097 U | 17% |
| Burgundy | #914E72 | 41, 23, 6 | 235 U | 17% |
| Cornflower | #62A8E5 | 64, -11, -36 | 292 U | 15% |
| Brown | #925F52 | 35, 8, 15 | 7526 U | 14% |
| Hunter Green | #407060 | 34, -12, -1 | 330 U | 14% |
| Kelly Green | #67B346 | 64, -45, 41 | 368 U | 14% |
| Light Gray | #88898A | 65, 2, 0 | 424 U | 14% |
| Light Teal | #009DA5 | 58, -44, -14 | 320 U | 12% |
| **Fluorescent Green** | #44D62C | 85, -47, 33 | 802 U | 10% |
| White | #FFFFFF | 95, 0, 0 | – | 9% |
| Bubblegum | #F984CA | 71, 52, -13 | 212 U | 8% |
| Crimson | #E45D50 | 58, 56, 37 | 485 U | 6% |
| **Fluorescent Red** | #FF4C65 | 69, 67, 20 | 812 U | 5% |
| **Fluorescent Yellow** | #F7FF00 | 97, -19, 51 | 803 U | 5% |
| Coral | #FF8E91 | 78, 38, 16 | 177 U | 3% |
| Sky Blue | #4982CF | 55, -3, -42 | 285 U | 3% |
| Turquoise | #00AA93 | 54, -51, 6 | 3275 U | 3% |
| Marine Red | #D2515E | 54, 54, 23 | 186 U | 2% |

- The five fluorescents match JAM's five (K-R, K-P, K-O, K-G, K-Y). They cannot be shown correctly on an sRGB screen (Risotto and Risofort both warn about this).
- Hex and Lab columns do not always describe the same colour, so pick one as the source of truth.
- Risotrip's Flat Gold is Pantone 1245 U, not 126 U: references vary between studios.
- Lagoon's hex and RGB disagree on the wiki page. Do not import blindly.

### 5.10 Comparable tool
Spectrolite [V-s] (https://spectrolite.app/how-to/color/trapping, /how-to/color/halftone); trap sizes also [V] in https://www.newsletter.anemone.studio/p/dithering-and-trapping-and-other
- Trap 2/4/6/8 px (~0.1–0.35 mm), max 12 px (~0.5 mm at 600 dpi). Lighter colour grows under darker. Rightmost ink is the key and stays unchanged. Graphic work, not photos. Trap slightly above measured misregistration (0.2 mm → 0.25 mm).
- Halftone default: largest dot ~8 px (0.33 mm at 600 dpi). Darkest ink 45°.

---

## 6. Open items
1. Brazilian studios other than Risotrip: ask directly.
2. Dot gain and solid variation: print and scan a step wedge plus registration marks on ~20 consecutive sheets. This replaces every [A] number in 5.4–5.7.
3. JAM and Spectrolite quotes: re-check on the live pages.
4. JAM saddle-stitch imposition: confirm who imposes.
5. Stencil.wiki licence (non-commercial, share-alike).
6. Hato, Risolve, Perfectly Acceptable, Colorama, Knust specs: ask or retry from another network.
