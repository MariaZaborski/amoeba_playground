# Acrylic keychains and standees: what print shops actually ask for

Research date: 2026-12-24. Web only.

## How to read this

Evidence labels:

- **[P]** stated on the shop's own page (read directly, or extracted from it by the fetch tool).
- **[M]** measured by me in the shop's own downloadable template. Vector/path measurements are good to about 0.01 mm. Raster measurements (print-on, pixiv, Neko no Shippo, Eikou) are ±0.1–0.2 mm.
- **[S]** search-result summary only; the page itself could not be opened. Treat as a lead.
- **[U]** not verified; general knowledge or my inference.

Counts are "of the shops I could read", not a market survey. Specs change: re-check a shop's page before shipping a preset with its name on it.

**The finding that shapes the tool:** many Japanese shops only accept data placed in *their* template (Graphic, lestas, Acryl King, original-kh, Digita and others). A generic kit cannot be submitted as is to those shops. It should be laid out so each layer can be pasted into the shop's template at 100 % scale.

---

## 1. Tab and slot sizes, with tolerances per thickness

### 3 mm sheet (the only thickness with real data)

| Shop | Slot W × H (mm) | Tab (mm) | Tab minus slot, width |
|---|---|---|---|
| Acryl King [M] | 10.00 / 18.00 / 25.00 × 3.10, corner r 0.3 | for the 10 mm slot: 10.30 at widest, waist 10.00 at mid-height, height 3.02, rounded tip | +0.30 at widest, 0 at waist |
| 達人 [M] | 20.00 × 3.00, r 1.0 | 19.5 at root → 19.0 at tip, height 3.0; neck 25.82×3.0 | −0.5 to −1.0 |
| Graphic [M] | not measured; template label says "20×3mm" | 20.0, waist 19.67, tip 18.5, height 3.0; neck 28.0×3.0 | unknown |
| Eikou [M] | 15.00 × 2.97 | 15.0 → 14.2, height 3.0 | 0 to −0.8 |
| print-on [M] | ~15.0 × 3.1 | ~15.3, height ~3.4 including stroke | ~+0.3 |
| Neko no Shippo [M] | ~10.2 × 3.1 | ~9.9, height ~2.7 | ~−0.3 |
| pixiv 70 mm [M] | ~25.2 × 3.2 | ~24.9, height ~3.0 | ~−0.3 |
| original-kh [P] | ≥10 × 3 | – | – |
| Sticker Gorillas [P] | "+0.2 mm tolerance" | – | – |

These are drawn sizes. The laser removes more material, so the finished slot is larger and the finished tab smaller than drawn, unless the shop compensates.

A supplier's design note gives other figures: tabs 0.3–0.5 or 0.3–0.6 mm wider than the slot at the grip point, slot corners about R0.3 or R1.0 [P, https://nichidai-kk.com/razer/acrylic-stand-insertion-slot.html].

**There is no common standard.** Grip comes from a slightly shaped tab (taper or waist) that each shop tunes to its own cutter. The tool should not promise that a home-made tab fits. Suggested presets: width 10 / 15 / 20 / 25 mm, tab height 3.0 mm, slot 3.1 mm. Tell users to swap in the shop's own paths where the template supplies them; Graphic requires it.

Size pairing at Acryl King [M]: figure ≤70 mm → 10 mm slot, 40×40 base; 75–100 → 18 mm, 55×55; 100×140 → 25 mm, 70×70.

### Other thicknesses

**GAP.** No shop I read publishes tab/slot sizes for 2, 4 or 5 mm sheet. Only a principle: slot depth equals sheet thickness [P, Nihon Keyholder]. For other thicknesses, slot height = thickness + 0.1 mm would be an extrapolation from the 3 mm data [U].

### Placement

- Slot to base edge: ≥5 mm Acryl King, Digita; 10–15 mm 達人 [P].
- No printing within 2 mm of the slot: 達人, Acryl King, Digita, Eikou [P]. otaclub: leave 6×13 mm blank [P].
- The body's bottom edge must be flat where it meets the base [P, 達人].

---

## 2. White plate: shrink and colour rules

| Shop | Colour | Shrink | Partial or grey white |
|---|---|---|---|
| Graphic [P] | K100 | 0.1 mm | yes, lower K = thinner |
| 達人 [P] | K100 | 0.1 mm | yes (single-sided), less durable |
| lestas [P] | K100 | 0.15 mm | gradient possible, colour proof advised |
| Acryl King [P] | K100 or #000000 | 0.08 mm (~1 px) | yes, no guarantee |
| Goods King [P] | K100 only | 1 px | not stated |
| Shinwa [P] | K100 | 0.1–0.2 mm | not stated |
| original-kh [P] | K100 | 0.1 mm | **no** |
| Nihon Keyholder [P] | K100 | 0.1 mm | not stated |
| Hotmobily [P] | K100 | 0.1 mm | not stated |
| Digita [P] | K | not stated | partly semi-transparent possible |
| Acryl Factory [P] | K100 | not stated | yes, option |
| print-on [P] | solid black | not stated | **no** |
| Eikou, Lucky, Orange [P] | K100 | not stated | not stated |
| otaclub [P] | 白版 layer | not stated | art must be 100 % opaque |
| pixivFACTORY [P] | automatic | automatic | white only where opacity ≥30 % |
| Zap [P] | **100 % cyan** | 2 px (Photoshop guide) | any opacity becomes full white |
| Vograce [P] | shop makes it | – | **no** |
| WooAcry [P] | RGB 0,0,0 | automatic | not stated |

**Defaults:** K100 black, 0.1 mm shrink, binary (no greys).

White must be ≥0.5 pt (Graphic), ≥0.3 mm (Lucky), ≥0.5 mm (Vograce) [P]. White is mandatory for double-sided at Digita [P].

---

## 3. Layer names and spot colours

**Japanese**

- Front art: デザイン, カラー, 表デザイン, 表面デザイン, 正面：本体デザイン, 表面　フルカラー印刷, 本体 デザイン
- Back art: 裏デザイン, 裏面デザイン, 裏面, 裏面：本体デザイン, 裏面　フルカラー印刷
- White: 白版, 白押さえ, ホワイト版, ホワイト, 白おさえレイヤー, 正面：白版（K100）, 表面・裏面共通　白印刷
- Cut: カットパス, カットライン, カット, 正面：カットパス
- Hole: 穴位置, 金具取り付け穴, アタッチメント用穴
- Tab/slot: つめ・差込口, 差し込み口・ツメパス, 台座差込部分, 【ツメ】, 【差込口】
- Base: 台座 デザイン, 台座 白版
- Notes: 案内, 説明, ガイド, トンボと説明（削除）

**Orders (top → bottom)**

- 達人 AI: カットパス / デザイン / 白押さえ / 裏面 / 案内
- Eikou: カット / カラー / 白押さえ / 説明
- Nihon Keyholder: カットライン / デザイン(表面) / 白版 / デザイン(裏面)
- print-on: 金具取り付け穴 / カットライン / 表面　フルカラー印刷 / 白印刷 / 裏面　フルカラー印刷 / トンボと説明
- Graphic PSD: 表面デザイン / ホワイト版 / 裏面デザイン / 案内, with the cut as a Photoshop path

**Generic default:** カットライン / デザイン / 白版 / 裏面デザイン.

**English:** Cut, Cut Area, Artwork, Artwork A, Artwork B, White, White Ink, CMYK 1, CMYK 2, Front, Back, Gloss Varnish, Hole Template, Loop Template, Office Use Only.

**Portuguese:** shop pages use arte, faca / faca de corte, linha de corte, calço branco, sangria, margem de segurança, gabarito. **GAP:** no shop specified Portuguese layer names for acrylic. ARTE / CALCO_BRANCO / FACA / FURO / VERSO are my suggestion [U].

**Spot colour names:** `CutContour` (Bannershop HK, M100 Y100; IPLeiria, Portugal), Thru-cut, Kiss-cut, Die; `White`, `White Ink`, `White_Ink`, `Spot_White`, `W1`, `RDG_WHITE` (Roland, case-sensitive); `RDG_GLOSS`. Lists from https://www.digitalpolo.com/spot-uv-foil-white-ink-file-setup/ and Roland manuals. No Japanese shop asked for a spot colour, and 達人 and lestas forbid DIC/PANTONE spots.

---

## 4. File formats

| Accepts | Shops |
|---|---|
| AI only (full data) | lestas; Shinwa (+ confirmation PDF); ファンクリ (+ preview image); Lucky |
| AI or PSD template only | Graphic, Acryl King, Digita |
| PSD template or PNG | otaclub, Orange (+EPS), print-on (PSD) |
| Many formats | 達人 (jpg png PDF ai psd bmp), Raksul (ai png pdf jpeg psd), Eikou (psd png ai), Acryl Factory (PDF AI PSD ZIP) |
| One transparent PNG | pixivFACTORY, SUZURI; also enough at Vograce and 達人 |
| Layered PDF 1.5+ | Red Printing |
| Separate files | Game Crafter (SVG cut + PNG per side), Jotform shop (PNG + PDF cut), Trotec sample (`_cut`, `_white`, `_print` PDFs) |
| PDF/X-1a | FuturaIM, Printi (general print) |

---

## 5. Bleed and minimum distances

| Parameter | Range | Default | Who asks for what |
|---|---|---|---|
| Art → cut | 0.8–3 mm | **2.0 mm** | **2.0 (14):** Graphic, 達人, lestas, Acryl King, otaclub, Eikou (2–3), Lucky, Hotmobily, Digita, print-on, Orange, Vograce, Red Printing, Game Crafter. **2.5 (3):** Neko no Shippo, Nihon Keyholder, Sticker Gorillas. **1.5:** original-kh. **1–2:** Shinwa, pixiv. **1.0:** Zap, Acryl Factory. **0.8:** Sticker Mule |
| Bleed | 0–5 mm | **0; 3 mm if art reaches the edge** | Vograce borderless 0.5, Red Printing 1, 達人 3, Printi 3, MH Digital 2–3, Sereiarte 3–5, Digrafk 5 |
| Cut drift | 1–3 mm | assume 1 mm | 1: Graphic, print-on, Orange. up to 2: otaclub. up to 3: Printi (paper) |
| Gap between cut lines | 2–4 mm | **4 mm** satisfies all | 2 Orange; 3 Graphic, Vograce, 達人 (cut-outs); 4 original-kh, lestas (cut-outs) |
| Hole diameter | 2–4 mm | **3.0 mm** | **3.0 (5):** Graphic, Acryl King, Raksul, print-on, Orange. **3–4:** Shinwa. **2.5:** 達人, Red Printing. **~2:** otaclub, Sticker Mule |
| Material around hole | 2–3 mm | **2 mm** | Red Printing states 2. Outer circles: 7.0 達人/Acryl King, 7.5 print-on, 8.0 Raksul, 9 Graphic |
| Corner radius | 0.15–3 mm | **warn below 1 mm** | 3 Lucky, 1 Digita, 0.15 Vograce |
| Narrowest part | 2–10 mm | **warn <5, block ≤2** | ≤2 refused by otaclub; >5 Vograce small; ≥10 Acryl King, Digita, Vograce large |
| Smallest piece | 12–30 mm | **warn <30, block <20** | 12 達人, 20 Graphic, 30 Acryl King, Digita |
| Printed line | 0.1–0.3 mm | **0.3 mm** | 0.1 Acryl King, original-kh; 0.3 Lucky, Vograce |

Other parameters:

- **Resolution:** 350 dpi at most Japanese shops; 300 at otaclub, Lucky (minimum), Vograce, Zap, Sticker Gorillas and Brazil; pixiv templates 400 and 600.
- **Colour:** CMYK at most full-data shops. RGB fine or preferred at Eikou, pixiv, SUZURI, print-on, Orange, otaclub, Graphic (option).
- **Cut line form:** vector path at Graphic, 達人, lestas, Acryl King, Shinwa, Nihon Keyholder, Lucky, Digita, Raksul, Acryl Factory. Drawn line or fill at Eikou (0.35 mm), print-on (~1 pt red or red fill), Orange, otaclub, Zap.
- **Cut stroke:** mostly no rule. Stated: 0.25 pt Raksul [M], 0.3 pt Shinwa, 0.01 mm red Zap.
- **Hole and tab:** united with the cut path at Graphic (tab), lestas and 達人; kept separate at Digita, Acryl King, print-on, otaclub.

---

## 6. Physical facts for the simulation

**Fit**

- Kerf in 3 mm cast acrylic about 0.15 mm (0.12–0.2) [P, https://cadfold.com/guides/laser-kerf-compensation-and-press-fit-joinery-guide/].
- Nominal 3 mm sheet measures about 2.65–3.25 mm [P, cadfold]; 2.8–3.2 mm [S].
- The two faces of a slot differ slightly in size, and the tab does not reach the bottom [P, ファンクリ]. One tab design leaves the figure floating about 1 mm [P, nichidai].
- A figure may slip out of its base when lifted, because thickness varies [P, Graphic].

**Edges**

- Laser: vertical. CNC: chamfered [P, Hotmobily]. "アイスメルトカット" is a smooth clear finish [P, ファンクリ].
- A small step or nick stays where the cut starts and ends [P, otaclub, print-on].
- Haze can appear within about 3 mm of the cut [P, ファンクリ].
- **GAP:** no published bevel size.

**Print**

- Usually on the **back** of the sheet: clear → colour → white → (back colour) [P, Hotmobily, Graphic, Zap].
- Without white, colours are see-through like stained glass; with it, opaque and vivid [P, Graphic].
- On double-sided pieces a dark design can show faintly through the other side [P, lestas, Graphic].
- The back is the ink surface and looks different from the front [P, Graphic]. Less gloss and slight relief are my suggestion [U].
- **GAP:** no shop gives a numeric opacity for white ink.

**Hardware**

- Ball chain about 45 mm long when looped [P, Graphic]. Bead about 2.4 mm [U].
- Swivel clasp 35–45 mm long, inner head ~14 mm [P, Graphic]; 52–71 mm at another supplier [P].
- Split ring 20–23 mm; lower jump ring 1.4 mm wire, 5.8 mm inside; about 44 mm in total [P, supplier pages].
- Jump ring 8 mm [P, Sticker Mule].

**Thickness:** 3 mm nearly everywhere. Digita also sells 2 and 5 mm keychains; otaclub 1.5 mm; Brazil 2 to 3 mm. Zap uses a 3 mm figure in a 5 mm base.

---

## 7. Toggles, ranked by how many shops they affect (my judgement)

1. One transparent PNG, or full data (art + white + cut).
2. Container: layered PSD, layered PDF, or separate PNG + SVG.
3. Cut line: vector path, drawn line, or filled silhouette.
4. CMYK or RGB.
5. Layer-name preset.
6. Sides and back orientation. Two conventions describe the same object:
   - *Seen through the front:* back silhouette matches the front, text mirrored in the data (Graphic, print-on; 達人 keeps the outline aligned).
   - *Read from the back:* silhouette mirrored, text normal (lestas; Eikou and Nihon Keyholder ask for a mirrored back).
   - One "flip the back layer" switch covers both. Zap is the exception: it mirrors the *front* art.
7. White: full / none / partial; binary or density; shrink.
8. Cut offset: 2 / 2.5 / 1.5 / 1 / 0.8 mm.
9. Hole: 3 / 2.5 / 2 mm; merged or separate.
10. Tab and slot preset; merged or separate.
11. Resolution: 350 / 300 / 400 / 600.
12. Brazil PDF: art page, K100 white mask page, M100 faca page.
13. Spot colours: off by default.

---

## 8. What a universal kit should contain

1. `art_front.png`: transparent, RGB, final size, 350 dpi. `art_back.png` if double-sided.
2. `white.png`: solid black on transparent, already shrunk.
3. `cut.svg` and `cut.pdf`: closed path in mm, with hole and tab in merged and separate versions.
4. `cutline.png`: the same line drawn, for painted-line shops.
5. Layered PSD with the chosen names, ideally with the cut as a real Photoshop path (Graphic and 達人 read it there).
6. Layered PDF that opens in Illustrator. It is not an .ai file, and several shops accept only .ai or .psd; say so in the UI.
7. Base files for standees.
8. `preview.png`, the 完成見本. A reference or preview is asked for by ファンクリ, original-kh and Shinwa (PDF).
9. `spec.txt` in JA/EN/PT with size, thickness, sides, offset, shrink, hole, tab/slot, colour mode, dpi, back orientation.
10. All zipped, short ASCII filenames (ファンクリ limits names to 30 characters).

### Suggested presets

| Preset | Settings |
|---|---|
| JP standard | 350 dpi, CMYK, 2 mm, white K100 −0.1 mm, hole 3 mm, vector path |
| JP painted line | as above, RGB allowed, red line ~1 pt or 0.35 mm |
| Upload only | one transparent RGB PNG |
| International | 300 dpi, 2 mm, Cut / Artwork / White, hole 2.5–3 mm |
| Brazil | 300 dpi CMYK, PDF pages: art, calço branco K100, faca M100; 3 mm bleed if art reaches the edge |

The Brazil preset combines rules from general print, sticker and PVC shops. No acrylic shop confirmed it; label it "confirm with the shop".

---

## 9. Per-shop notes and URLs

### Japan

- **Graphic** https://www.graphic.jp/lineup/acrylic_key_chain · https://www.graphic.jp/lineup/acrylic_figure_with_stand · https://www.graphic.jp/comic/lineup/acrylic_goods/figure · templates https://www.graphic.jp/download/templates/124 and /273. Template mandatory. Lines or black fill as cut guide are refused; no rule on path colour or width. No inner cut-outs except the slot. Illustrator "Stylize" corners are ignored unless expanded. Sizes 50×50 to 200×300; bases 30 mm circle, 50×30 and 120×70 ellipse, 120 mm circle. A web simulator makes cut and white from an image. CLIP STUDIO users need a paid path service [S].
- **アクリルグッズの達人** https://acryltatsujin.com/guide_data_illustrator.html · /guide_data_photoshop.html · /guide_data_list.html · /guide_data_submit.html · /white_change_guide.html. Transparent PNG gets an automatic cut. No overprint. ≥1000 dpi may be refused. Cut ≥2 mm from gradient ends too. Cut-outs ≥3 mm, up to 5 free. One design per template; no special characters in filenames.
- **lestas** https://acrylic.lestas.jp/guides/data_guide. Template mandatory; zip with a hearing sheet; images embedded; no overprint.
- **アクリルキング** https://acrylking.com/user_data/draftcourse_normal. Do not rename, reorder or merge layers. PDF refused; PNG only on the "omakase" course. CLIP STUDIO paths not compatible; cut-line service ¥1,100–1,650.
- **デジタ** https://www.digitaprint.jp/acryl/tg/keyholder · /tg/stand. Ink limit 300 %; rich black C30 M15 Y15 K100. Body, base and card as separate files.
- **伸和** https://printing-shinwa.co.jp/we-craft-manual. 350–400 dpi; outlined text; no overprint.
- **original-kh.net** https://original-kh.net/draft/acrylicstand-guide. White without halftone, shadow or blur; reference image required.
- **ラッキープリント** https://www.luckyprint.jp/?mm=info&sm=131. Simplify the path; spots converted.
- **日本キーホルダー工業** https://keyholder.bz/media/p/19761. Free cut and white service; effects rasterised.
- **アクリルファクトリー** https://acryl-factory.jp/products/stand. ≤200 MB; frames 60 / 100 / 150 mm with 30 / 50 / 70 mm bases.
- **ファンクリ** https://www.utiwa.jp/f/free_ac_stand_size_dt_1. AI and preview with the same filename; ≤50 MB.
- **ラクスル** https://novelty.raksul.com/products/3681. Shop can make the cut path. Layers 説明レイヤー / デザイン / カットパス / ガイド [M].
- **プリントオン** https://print-on.jp/doujin/comic/goods/acryi-key-holder.htm · /acryi-stand_new.htm. CMYK and RGB PSD templates; shop can make cut and white.
- **栄光** https://www.eikou.com/goods/acrylic-stand/. A cut path is not needed, only the drawn line. Shop makes cut and white free.
- **おたクラブ** https://otaclub.jp/data_create/acrylic/. Canvas = size + 4 mm at 300 dpi (50 mm → 638×638 px). A PNG cannot carry white, cut or hole. Total ink under 20 % is hard to see.
- **オレンジ工房** https://www.orangekoubou.com/goods/goods_acrylic_keyholder.php. Hole must be 3 mm or the strap will not fit. CLIP STUDIO paths accepted, with a tutorial.
- **グッズキング** https://lab.printking.co.jp/acrylicdata_clipstudio/. CLIP STUDIO guide; layers デザイン / 白押さえ / カットライン.
- **pixivFACTORY** https://factory.pixiv.net/products/standard_acrylic_key_chain · /acrylic_figure. No white on lines ≤0.3 mm; stray pixels distort the cut; parts must be connected.
- **SUZURI** https://suzuri.jp/media/how-to-acrylic-stand/. Body 3688×3688 px, base 2033×2033 px; objects ≤1 mm may fail.
- **ねこのしっぽ (framed)** https://www.shippo.co.jp/neko/price/ac_frame.shtml. Shop cuts; art 10 mm apart, 13 mm at a tab.
- **ホットモバイリー** https://hotmobily.jp/lp/acrylic-guide.php. Easy route from an image, or full data.
- **MYDOO** https://mydoogoods.com/Prod/ACFG002. Shop makes cut and white; 70×70 to 130×190.

### International

- **Zap! Creatives** https://zapcreatives.com/blogs/zap-blog/how-to-create-printed-clear-acrylic-keyrings-using-adobe-illustrator · /en-us/blogs/zap-blog/how-to-create-printed-opaque-acrylic-charms-using-adobe-photoshop
- **Vograce** https://vograce.com/products/custom-clear-acrylic-keychains · /products/custom-clear-acrylic-standees. Stated size includes border and hole; quantity in the filename (CatDesign_20.png); ≤100 MB.
- **Sticker Mule** https://www.stickermule.com/support/acrylic-charms. One-sided; white mandatory. Its magenta cut line rule is for stickers and labels, not charms.
- **Red Printing** https://www.redprinting.sg/shop/item/view/acrylic-keyrings-new
- **Sticker Gorillas** https://www.stickergorillas.com/products/custom-acrylic-standees/. Keep detail >5 mm from the bottom edge.
- **WooAcry** https://ori.wooacry.com/?p=46502 · **The Game Crafter** https://help.thegamecrafter.com/article/379-custom-acrylic-shapes · **Jotform shop** https://form.jotform.com/230246022326140

### Brazil

| Shop | What it states |
|---|---|
| FuturaIM https://www.futuraim.com.br/produto/display-em-acrilico | CMYK, 300 dpi, PDF/X-1a, no overprint, type ≥8 pt. Guides: green safety, red cut, blue bleed; delete before sending. 2/3/4 mm, DTF-UV plus varnish [P]. Page 2 = magenta faca [S] |
| Printi https://www.printi.com.br/assets/final/pdf/Guia-de-impressao.pdf | 3 mm bleed, 3 mm safety, PDF/X-1a, no RGB or Pantone left [P] |
| MH Digital https://www.mhdigitalprint.com.br/pagina/fechamento-de-arquivos | Contour cut: two-page PDF, page 1 art as image, page 2 vector faca in 100 % magenta [P] |
| Sereiarte https://graficasereiarte.com.br/pagina/orientacoes-e-dicas-importantes | Cut line C0 M100 Y0 K0 [P] |
| Atual Card https://instrucoes.atualcard.com.br/montagem/pvc-transparente-branco/ | Calço branco as a separate K100 file (clear PVC, not acrylic) [P] |
| Digrafk https://www.digrafk.com/product-page/display-em-acr%C3%ADlico | Acrylic display: 5 mm bleed, PDF/JPG/PSD/Corel, fonts to curves [P] |
| Foco Laser https://www.focolaser.com.br/produtos/chaveiros-personalizados-em-acrilico/ | PDF, PNG, JPG, SVG, AI, CDR; shop fixes the art [P] |
| Nakalu https://www.nakalubrindes.com.br/chaveiro-de-acrilico-recortado-personalizado | 2 mm, UV, split ring, layout approval; no file spec [P] |
| Laser-only services | Conflict: Laserlux cuts black (0,0,0); Makers cuts red (255,0,0), DXF [P] |

---

## 10. Gaps

- Tab/slot sizes for any thickness other than 3 mm.
- Brazilian acrylic shops: no white-plate, slot, hole or layer-name specs found.
- Fogra39: not stated on any Brazilian page I read [U].
- Numeric opacity of white ink; bevel size.
- No specs published where I looked: しまうまプリント, キンコーズ, レトロ印刷 JAM (no acrylic product found).
- Site or spec page not found: あくりるや / アクリルショップ, オリジナルグッズドットコム, Make My Acrylic, CatPrint, Printful.
- Not researched: BOOTH's own requirements.
- Blocked: Vograce's file-requirements page (product pages used instead), 360imprimir/Bizay, FuturaIM's FAQ, hansokuhin.com PDF [S: hole 3 mm, cut 2 mm, white −0.1 mm].
- KWG: no acrylic keychains found.
