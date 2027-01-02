# Competitors of the six tools: what they have, what we lack, what is left to do

Research date: 2027-01-02, with all six tools online. It updates "Competitors and references" in `docs/mvp-scope.md`. It recommends; it decides nothing.

**Labels:** **[V]** read on the product's own page. **[S]** seen only in search results. **[M]** measured or checked here, on our live site or in our code. **[A]** our reading. Sizes of work are guesses **[A]**: S is a small change in one place, M touches several parts, L is a milestone of its own.

**Limits.** No rival was used on real art, no paid one was bought, and nothing was tried at a print shop. Section 12, added later the same day, has hands-on tests of three rivals on made-up pictures. A feature missing from a page is "not stated", not proven absent. Pages that refused us or failed are listed at the end.

## 1. In short

1. **"Free, local, in the browser" no longer sets us apart.** Every tool now has a free or cheap rival that also keeps files on the device. What still does: depth, real production files, and no watermark.
2. **Three claims in the scope are out of date.** Spectrolite now runs on Windows too; Impact Frames has a direct free rival; and the browser has watercolor simulators with more pigments and tools than ours.
3. **The most urgent gap is ours, not a rival's.** Impact Frames, Manga / Riso and Anime Cel shrink pictures to 1920 px on the longer side and do not say so. A 3000 × 2400 PNG came out of Impact Frames and Anime Cel at 1920 × 1536, while the export dialog says "full size, lossless" **[M]**. *Fixed later the same day for single PNGs: see `docs/decisions.md`. Video and animations stay at 1920 px, and the dialog says so.*
4. **Nobody can see what the tools do.** The home page has no picture, every tool opens empty, and a shared link has no preview card **[M]**. Yet our own decision of 2026-12-03 says discovery relies on shared links.
5. **Work is lost when the tab closes.** No tool can save a project and open it again; Watercolor at least warns before closing **[M]**. Several rivals save.

Where we look strongest **[A]**: the riso and acrylic print kits, light falling on a subject in Impact Frames, a tachie whose face does not stretch, dust and shadow that follow film's own timing, and water that stops at the artist's own lines.

## 2. Gaps shared by all tools

| Gap | Evidence | Who has it | Work |
|---|---|---|---|
| Pictures cut to 1920 px, unsaid | `MAX_LONG_SIDE` in `web/src/core/still.ts`; export test **[M]** | The `impact-frames` project: up to 3840 px [S]. VINXLE: "4K and beyond" [V]. Vayce: full resolution [V] | S to say it, M to fix it |
| No saved project | Only settings links; `localStorage` holds the language and print settings **[M]** | Watercolor Lab, Aquarelle, Acryse (`.p2a`), WaveSpeed [V] | M |
| No example to try or see | Home and tools have none **[M]** | Acrylish opens with a sample; Cut Press brings 8 characters [V] | S, once an artist provides art |
| No link preview, description, sitemap or 404 page | No `og:` tags; unknown addresses answer with the home page and status 200 **[M]** | Most rivals have a page that explains the tool [V] | S |
| No way to reach us | The home page has only tool and language links **[M]** | | S |
| Cannot copy a result to the clipboard, or share it from the phone | Only links are copied **[M]** | Effect Line Maker copies the picture [V] | S |
| No removal of a plain background | Acsta cuts such a picture as a rectangle; Anime Cel asks for a cut-out **[M]** | Atomm, Acrylish, Cut Press, アクリル工房 (AI) [V, last one S] | M: Impact Frames already finds a background from the edges, without AI |

The demo picture was removed on 2026-12-25 because it was AI art. Something drawn by one of us, or licensed from an artist, would solve it.

## 3. Impact Frames

| Rival | What it is | Price |
|---|---|---|
| [`impact-frames` by Onuhoang](https://github.com/Onuhoang/impact-frames) [S] | **The direct one.** A photo or short video becomes impact frames, in one offline HTML file, nothing uploaded | Free |
| [Effect Line Maker](https://uhiyama-lab.com/en/tools/effect-line-maker/) [V] | Focus, speed and flash lines as a still, transparent PNG; v1.0.0 of 2026-07-03 | Free, commercial use allowed |
| [Framer Pack](https://mnrtmo.com/products/framer-pack) [V] | 24 one-frame hits and 4 shakes for After Effects | $37 |
| [Genkai](https://higgsfield.ai/genkai) [V] | AI remakes a 3 to 44 s clip as anime, impact frames included | Plans, price not seen |
| PSOFT FocusLines and SpeedLines; Blender add-ons such as [Anime FX Explosion](https://superhivemarket.com/products/anime-fx-explosion) [S] | Plugins for people who already composite or work in 3D | Anime FX Explosion $6.50 |
| [Clip Studio Paint](https://www.clipstudio.net/en/comics-manga/tool/effects-tones/) [V] | Focus and speed lines with spacing and thickness, drawn by hand | Paid app |

**They have, we lack**

- Likely hits marked on the timeline of a clip, and a timing file beside the frames ZIP for video editors (`impact-frames`) [S].
- Number, thickness, variation and color of the lines, an empty ellipse in the middle, and a shuffle for a new pattern (Effect Line Maker) [V]. We have shape and length only **[M]**.
- One-frame looks beyond tone: distortion, glow burst, color boost (Framer Pack) [V]. Shockwave ring, aura and effect lettering (neta.art, AI) [V].

**We have, they do not state:** light and shadow drawn on the subject from the point of impact, masks with brushes, held frames with the sound paused, a limit on flashes that is on by default (`impact-frames` carries a warning [S]), lossless MOV, lines alone as a PNG.

**Improve, in order**

1. Line count, thickness, clear center and "new pattern". Artists know these from Clip Studio. The seed is fixed today. (M, contract change)
2. Finish the moving impact point, [issue #24](https://github.com/MariaZaborski/amoeba_playground/issues/24): Haskell has it since 2026-12-17, the page does not use it **[M]**. (M)
3. Suggest frames for impacts in a clip from how much the picture changes, and sound peaks. No AI needed. (M)
4. A timing file in the frames ZIP. (S)
5. Shockwave ring and one-frame distortion. (M)
6. Hand-drawn style lettering (ドン, バキ) as the artist's own PNG, placed on the impact. (M)

## 4. Manga / Riso

The most crowded field.

| Rival | What it is | Price |
|---|---|---|
| [Spectrolite](https://spectrolite.app/) [V] | The riso community's reference: separation, palettes, overprint chart, PSD export. **Mac and Windows** | Free |
| [Layout Department](https://spectrolite.app/) [V], by the same people | Page order for zines and books | Paid licence |
| [Spot Ink Print](https://dithereffect.com/risograph-effect/) [V] | Ink choice, grain or dots, shift, paper; grey plates in a ZIP; local | Free |
| [Studio·ITY](https://studio-ity.com/riso/) [V] | 2 to 4 inks on pictures **and video**; free output is 600 px with a watermark | €9 once |
| [effect.app](https://effect.app/effects/risograph) [V] | 35 inks, up to 4 channels, video, keyframes, Photoshop plugin | Plans |
| [VINXLE](https://www.vinxle.com/filters/risograph) [V] | Five ink pairs, video up to 20 s, animated loops | Free |
| [CMYK Halftone Emulator](https://cgworld.jp/flashnews/01-202512-HalftoneEmu.html) [V] | CMYK dots with angle per plate, rough edges, MP4 | Free, MIT |
| [LlamaGen halftone](https://llamagen.ai/tools/halftone-preview) [V] | Manga tone by DPI, LPI, angle and shape, on selected areas; SVG and PNG; moiré checker | Free |
| [RizzCraft](https://www.truegrittexturesupply.com/products/rizzcraft) [V] | Brushes and 79 ink colors for Photoshop, Procreate, Clip Studio and others | $36 an app |
| [二色分版ツール](https://scrapbox.io/sonoka/%E4%BA%8C%E8%89%B2%E5%88%86%E7%89%88%E3%83%84%E3%83%BC%E3%83%AB) [V] | A personal two-ink separator with dot gain | Not stated |
| [Super Collage](https://supercollage.art/) [S] | Layout helper, 600 dpi plates, one PNG per ink | Free |

**They have, we lack**

- Video as input (Studio·ITY, effect.app, VINXLE). Ours takes stills and moves them with the boil.
- More inks: 35 and 79 against our 16 **[M]**. No free color either, though the scope promises it.
- CMYK with dots, and PSD with a layer per ink. Both are in the scope for v1.1.
- A hand-made rule for where a color goes: channel mixers (effect.app), "closest colors" or "split tones" (Spot Ink Print).
- Tone only on selected areas, other dot shapes and angles (LlamaGen). A moiré warning.
- An overprint chart, and palettes for Procreate and Adobe (Spectrolite).

**We have, they do not state:** line art kept on one ink with the rest registered to it, page wear, and a print kit with marks, bleed, a limit for solids, measured gain, booklets, and warnings before sending.

**Improve, in order**

1. More inks, then a free color. Check each ink's color against a source first. (S)
2. A manual map from color to ink. The design of 2026-12-17 already names it as the next step if separation is not enough. (L)
3. Tone for manga on chosen areas, with dots, lines and angle, and a moiré warning. Our manga mode is a preset of the riso page with one kind of dot **[M]**. (L)
4. An overprint chart to print. Studios and teachers use them, and the kit already prints tone steps. (S)
5. Short clips, reusing the input of Impact Frames. (L)
6. PSD, then CMYK, as planned. (L)

## 5. Acsta studio

| Rival | What it is | Price |
|---|---|---|
| [Acryse](https://acryse.ryoyaks.com/) [V] | **The closest.** Several pieces and bases in one figure, own cut file, 300 or 600 dpi PNG, cut SVG, **GLB**, project file; local; English, Chinese, Japanese | Not stated |
| [Acrylish](https://acrylish.com/) [V] | Standee from a picture, many support shapes, 3D view, asset pack; local | Not stated |
| [アクリル工房](https://weva.cloud/app/acrylic-stand-maker) [S] | 3D picture of a stand, a bargain bin or a bag charm; AI cut-out; no shop files | Free |
| [Atomm standee and keychain](https://www.atomm.com/creativetools/community/standee-and-keychain-maker) [V] | For home cutters: kerf, white, slotted base, DXF and SVG | Not stated |
| [Charmie](https://heycharmie.com/blogs/news/design-custom-acrylic-keychain-online-3d-preview) [V] | A shop's editor: turning 3D view, scenes, clasps, epoxy, two holographic finishes, rainbow acrylic | From $1.20 a keychain |
| [ACRY](https://apps.apple.com/JP/app/id1584308730) [V] | iPhone app that makes and orders; about 42,000 ratings, 4.5 of 5 | Free app |
| [アクリルグッズの達人](https://acryltatsujin.com/category/acrylic_figure.html) [V] | Shop with automatic cut line and white; aurora, matte, 8 mm block and more | From ¥1,485 for one |

**They have, we lack**

- Several pieces on one base, and a diorama (Acryse). Linked keychains (ZoArtix).
- Materials people order: holographic, rainbow or aurora, glitter, epoxy, matte, thick block (Charmie, 達人).
- Scenes, such as a shelf, a desk or a bag (アクリル工房, Charmie). We have a cutting mat, a color or nothing.
- A choice of clasp (Charmie). 3D file for AR or a web shop (Acryse).
- An own cut line (Acryse) and kerf for a laser at home (Atomm).
- A price and an order button. Out of our scope.

**We have, they do not state:** light bending through the plate and coloring the table, a turning loop as MP4, GIF or transparent APNG, and a kit with CMYK, layered PDF and PSD, page-per-plate PDF, white brush, and warnings such as "may tip over".

**Improve, in order**

1. Holographic and aurora film, already planned as v1.1. It is what shops sell and what shows best in a turning video. (L)
2. Remove a plain background, without AI. (M)
3. Two or three scenes for posts, drawn or photographed by us, and a strap or clasp to choose. (M)
4. Several pieces on one base. (L)
5. Exports above 1080 px wide. All three frames stop there **[M]**. (S)
6. Kerf, for the DXF. (S)
7. The shaker, v1.2. (L)

## 6. Living Tachie

| Rival | What it is | Price |
|---|---|---|
| [動く立ち絵メーカー](https://booth.pm/ja/items/9449901) [V] | 6 motions on the whole picture, 7 presets, blink and talk, up to 40 pictures at once, fits 1 to 10 MB | ¥500 |
| [立ち絵ゆらゆらメーカー](https://booth.pm/ja/items/9495605) [V] | Up to 30 sway lines with own strength and speed, **blink and mouth from boxes on one picture**, 12 expressions, **room ZIP**, microphone mode for OBS | ¥0 to try, ¥980 |
| [Cut Press](https://booth.pm/ja/items/9281964) [V] | 32 cut-in effects with sound, sets named for dice results, WebP, APNG, GIF, WebM, MP4 | ¥150 launch price |
| [カットインメーカー](https://booth.pm/ja/items/8638449) [V] | Text cut-ins, 8 effects, APNG | ¥500 |
| [場面転換素材メーカー](https://shiki365.github.io/scene-transition-maker/) [V] | Scene transitions in the browser, v2.8 of 2026-12-24 | Free |
| [ぽよたち](https://booth.pm/ja/items/9433147) [V] | Talking picture for OBS, from a microphone or sound file, with vowels | ¥0, ¥1,000 |
| [ウゴメキ](https://booth.pm/ja/items/8064115) [V] | Reads a **PSD** and writes parts for the video editor YMM4 | Free |

Both direct rivals are checked on Windows with Chrome or Edge, and the first rules out phones, Safari and Firefox [V].

**They have, we lack**

- **Room ZIP**, which saves registering each picture by hand. Format undocumented, and importing it can overwrite the open room [V].
- **Blink and talk from a single picture.** We need a closed-eye and an open-mouth drawing.
- Other motions (float, hop, tremble) and mood presets (cheerful, sad, angry).
- Strength and speed for each lock of hair; zones that stay still.
- Microphone mode, WebM and MP4, cut-ins with sound.
- PSD as input.

**We have, they do not state:** a head that only moves as a whole, half-closed eyes and half-open mouths made from the artist's drawings, speech in phrases with pauses, drawings sorted and checked with a reason when one is wrong, and use without a download. Against the two direct rivals, ours is the one that saves its full result for free.

**CCFOLIA.** The release notes from v1.34 to v1.38 (2026-12-16) mention no change to portrait size, file limits or animated formats [V]. v1.37 puts the character's picture in exported logs [V]; how an animated portrait looks there is not known.

**Improve, in order**

1. ~~Test in a real room.~~ Done: one of us used the files in CCFOLIA without problems (reported 2027-01-02). Which plan, and which sizes, was not noted.
2. Motion presets and two or three more motions: float, hop, tremble. Keep the face from stretching. (M)
3. MP4 or WebM for social media and OBS. (S for MP4, since the writer exists; transparent WebM needs a check)
4. PSD as input. It would also serve Manga / Riso. (L)
5. Room ZIP, with a warning that the format may change. (M)
6. Cut-ins. The field is crowded and cheap, so only with a look of our own, such as Impact Frames' lines and light. (L)

Blink from one picture would mean inventing a closed eye. Without AI it is a moved lid line at best, so it is worth a trial, not a promise **[A]**.

## 7. Anime Cel

No tool that treats an artist's own drawing as a cel on a camera stand turned up, in English or Japanese. The rivals are parts of it.

| Rival | What it is | Price |
|---|---|---|
| [Retro Effects V2.5](https://assets.clip-studio.com/en-us/detail?id=2246546) [V] | Clip Studio auto actions: color, line, blur, VHS. **143,168 downloads** | Free |
| Clip Studio's own filters, as in [this tutorial](https://tips.clip-studio.com/en-us/articles/9163) [V] | Chromatic aberration, retro film, noise, by hand | In the app |
| [ntsc-rs](https://ntsc.rs/) [V] | VHS and analog TV, v0.9.7; web app, standalone, plugins | Free, Apache-2.0 |
| [Dehancer](https://www.dehancer.com/features) [V] | 60+ film profiles, grain, halation, bloom, weave, breath, dust, hair, scratches, film edges, by gauge (8 to 65 mm); also online | Price not seen |
| PSOFT CelMX and CelFX [S] | After Effects plugins for anime compositing | Not seen |
| [Genkai](https://higgsfield.ai/genkai), [C2Anime](https://c2anime.com/styles/retro-90s-anime) and others [V] | AI with a "90s cel" style | Plans |

The download count shows that illustrators want this look **[A]**.

**They have, we lack**

- Clips as input (ntsc-rs, Dehancer). Ours takes up to 24 drawings.
- Film breath, slow changes of exposure; hair on the film; film edges and perforations (Dehancer).
- Color fringes and VHS, which artists mix into "90s anime". Our research calls them lens and tape, not cel, and we point to ntsc-rs.
- A palette that pulls colors to old paints. We left it out because it changes the artist's colors.
- Subtitles and a 4:3 "screenshot" frame, which artists add by hand. We have the 4:3 shape only **[M]**.

**We have, they do not state:** the cel's shadow on a painted background, dust that stays with its drawing, twos and threes, transmitted light.

**Improve, in order**

1. Stills at the drawing's own size. Here it matters most: the traces are 1 to 2 px wide. (M)
2. A "screenshot" option: 4:3, subtitle with the artist's text, in a typeface whose licence we check. (S to M)
3. An optional VHS look, or at least one-click advice for ntsc-rs. It is out of scope by decision, so ask first. (L)
4. Snapping to the 567 measured Taiyo paints, off by default and shown side by side. No rival seen has it, and the research is done. (M)
5. Film breath and hair. (S)
6. Several cel layers, and light from outside the picture (入射光). (L)

## 8. Watercolor

The scope's line "No web version with lineart as a barrier" still seems true, but the browser is no longer empty.

| Rival | What it is | Price |
|---|---|---|
| [Watercolor Lab by Vizarts](https://www.vizarts.in/s/pages/watercolor-lab) [V] | **The one to match**, and not the same app as the next row: see section 12 | Free |
| [Watercolor Lab by ryankm](https://watercolor.ryankm.com/) [V] | Same basis as ours (Curtis 1997, Kubelka-Munk, WebGL2), **36 pigments**, mixing well, round, mop, rigger, dry brush, spatter, **lift, salt**, dry now, stay wet, rain, views of the water; saves in the browser | Free |
| [Aquarelle](https://aquarelle-self.vercel.app/) [V] | 20 pans, mixing well, 7 brushes, **masking fluid**, lift, salt, smudge, dry now, pan and zoom, **coloring pages** with ink lines | Not stated |
| [Weekend Studio](https://weekendstudio.app/watercolor-painting) [V] | Watercolor brush in an editor with layers, pressure, PSD | Free |
| [Rebelle 8](https://www.escapemotions.com/products/rebelle/about) [V] | The desktop reference: granulation, drips, tilt, blow, masking fluid, 260+ brushes, time-lapse | $89.99, Pro $149.99 at launch [S] |
| [Adobe Fresco](https://adobe.com/products/fresco.html) [V] | Live watercolor, unlimited layers, **"Paint Inside"** closed areas | Free |

Neither Watercolor Lab, by Vizarts or by ryankm, nor Aquarelle shows a button to open one's own lineart, and neither says that its lines hold water [V].

**They have, we lack** **[M]** for our side

- **Lift**: taking paint away. Ours has clear water and undo only, so a mistake found late cannot be corrected.
- **Dry now**, and its opposite, staying wet. We show whether the paper is wet and ask the artist to wait.
- **More pigments at once.** 12 in all and 4 in a painting, and one that was used cannot be swapped. They offer 20 and 36, with a mixing well.
- Dry brush, spatter, salt, masking fluid, tilt. Strength of water and pigment in the brush.
- Smooth zoom and moving about. We have three zoom steps.
- Saving a painting.

**We have, they do not state:** the artist's own lineart as walls with small gaps closed, a leaking slider, paint alone as a transparent PNG at the lineart's size, and a time-lapse video with no recording to start.

**Improve, in order**

1. **Dry now** and **Lift**. They are the two a painter misses first **[A]**. (S and M)
2. Sliders for water and pigment. The brush has only its size. (S)
3. Save and reopen a painting on the device. The strokes file already holds most of it. (M)
4. Masking fluid and fill with a wash: a click that wets one closed area. The walls are known, so this is where our lineart pays off. (M)
5. Pinch zoom and pan inside the page. (M)
6. More than four pigments. Each layer's texture holds four, so this needs a second texture or a mixing well that stores mixes. Measure on a phone first. (L)
7. Salt, dry brush and spatter. (M)

## 9. What was still open before this research

| Item | State | Source |
|---|---|---|
| Domain and home page | Open | [#37](https://github.com/MariaZaborski/amoeba_playground/issues/37) |
| Presets tuned on real art | Open | [#30](https://github.com/MariaZaborski/amoeba_playground/issues/30) |
| Moving impact point in the page | Haskell done, page not | [#24](https://github.com/MariaZaborski/amoeba_playground/issues/24) |
| Japanese read by a fluent person | Open; the page says it is a draft | `decisions.md`, 2026-12-24 |
| Permission for Japan Color data | Waiting for JPMA | `decisions.md`, 2026-12-24 |
| PDF/X files checked by a preflight tool | Not done | `decisions.md`, 2026-12-24 |
| A kit sent to a real acrylic shop and a riso studio | No record of it | |
| Tachie files in a real CCFOLIA room | Done, no problems (reported 2027-01-02) | |
| Watercolor: timings on a phone, 20 minutes of painting | Not done; 3 minutes ran well | `decisions.md`, 2027-01-02 |
| Watercolor: shader compared with the Haskell model in CI | Not built **[M]** | Watercolor design |
| App icons | Placeholders | `decisions.md`, 2026-12-15 |
| TypeScript stand-ins for the timeline, riso and ZIP | Three `TODO(hs-port)` left **[M]** | `web/src/core` |
| CMYK and PSD; holographic card; shaker; cut-ins | Planned for later | `mvp-scope.md` |

## 10. Suggested order

**First: fix and show what exists.**
1. Say when a picture is reduced, then export stills at their own size.
2. Real-world tests: one acrylic shop, one riso studio, a PDF preflight.
3. Home page with a real result of each tool, an example to open, link previews, contact; then the domain (#37).
4. Get the Japanese checked. Four of the six tools speak mainly to Japanese readers **[A]**.

**Next: the gaps an artist meets in the first session.**
5. Watercolor: dry now, lift, water and pigment sliders.
6. Impact Frames: line controls, and the moving point.
7. Riso: more inks.
8. Saved projects, starting with Watercolor.
9. Plain background removal without AI, for Acsta, Cel and Tachie.

**Then: what would set us apart.**
10. Acsta: holographic and aurora film.
11. Riso: manual ink map, then PSD, which Tachie can use too.
12. Manga tone on chosen areas.
13. Anime Cel: Taiyo palette and the screenshot frame.

**Leave aside** **[A]**: AI redrawing (our rule), selling or ordering prints, live microphone avatars (a different product, with good free ones), and matching Rebelle brush for brush.

## 11. Pages that could not be read

- `impact-frames` on GitHub: access to the repository was not granted in this session, so everything about it comes from search results. It is the most important rival to try by hand.
- Refused automated reading: Super Collage, アクリル工房, One2Motion, Fresco's help, a Superhive page, madegooddesigns.
- Failed: PSOFT's pages (503), cgtrader (empty), a fork of watercolor-playground (429), the color/shift profiles for riso (address not found), Pixelcut's impact frames (removed).
- Prices not shown: Dehancer, effect.app, Higgsfield, Acryse, Acrylish.

## 12. Hands-on tests, later on 2027-01-02

Made-up strokes and a made-up picture, in Chromium with a software renderer. They show behavior, not speed. We looked at what the apps do, not at how their code does it, and nothing of theirs was copied.

### Watercolor Lab by Vizarts (beta 1.0)

It opens on a blank sheet, ready to paint **[M]**.

| | Theirs **[M]** | Ours **[M]** |
|---|---|---|
| Sheet | Cream cold press by default, its fibre lit from the side; hot press and rough too | Pure white; the grain shows only through the paint |
| Start | Paint at once | A lineart has to be opened first |
| Board | Tilts from 0 to 90°, 15° by default; paint gathers along the lower edge and runs | Flat |
| Brush | An oval that tilts and turns, from a stylus or from sliders; water and pigment of its own. With little water it skips over the paper's tooth | Round; only its size |
| Color | 22 pigments at once; three wells to mix in; a jar and a paper towel | 12 pigments, 4 in a painting |
| Corrections | Lift, hair dryer, humidity, speed of time | Clear water, undo |
| Same stroke | Strong color, visible grain | Pale and even |
| Lineart, MP4, paint alone | No button for any | Yes |

At 80° the lower edge broke into a comb of many short runs in the time we could simulate. A few long runs would look more like paint, so there is room to do better **[A]**. The page states no licence: take the ideas, write our own code **[A]**.

### Spectrolite (Windows version)

Its Windows window closed by itself under Wine, so we ran its interface on Linux and its engine under Wine. The engine made plates; the interface failed to show them, which may come from our setup.

- 80 inks, and inks of one's own. Color profiles for the palette are computed on the spot **[M]**.
- Styles: regular, CMYK-like with a choice of ink for each channel, halftone with an angle per ink and LPI, posterize, and at least 8 kinds of dithering for one ink **[M]**.
- Trapping from 2 to 8 px. Export as PNG, PDF or PSD, the PSD with layers, curves, levels, Procreate or CMYK plus spot channels **[M]**.
- With blue, fluorescent pink and yellow, its proof stayed close to the picture: dark green hair of sRGB (39, 74, 58) came out as (34, 75, 60). On our page the same hair turned brownish grey, about (78, 83, 75), and browner still with "Split like any color", so the line art rule is not the cause **[M]**. Ours also imitates grain and flaws, so the two are not the same kind of picture, but the change of hue needs a look.

Spectrolite prepares plates and has no look of a worn print; ours has the look. Worth taking: the closer color, trapping, angle per ink, more inks.

### Acryse

- Accessories, all placed by dragging onto a plate: hanging ring for one plate or two, slim swivel clasp, metal chain, and a bearing that joins two plates so that one turns **[M]**.
- Dimensions drawn on the piece in mm, and the overall size in cm **[M]**.
- A base is a picture of one's own, cut to its shape. Ours makes the base by itself but only as an oval, a rectangle or a rounded rectangle, with a picture printed on it **[M]**.
