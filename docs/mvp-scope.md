# Web micro-tools for artists: MVP scope (v2)

Translated from the original Portuguese document (Amoeba, 2026-12-03) and updated where `docs/decisions.md` changed the scope. Updates are marked **(updated)**.

## Overview

A suite of six web micro-tools for artists, all in the browser, with no login and no AI. Version 2 of the scope changes two things: the order now starts with the tool that builds the shared core and tests distribution, and Haskell moves from being "the Acsta library" (about 10 to 20% of the code) to about 30 to 40%, present in every tool.

Principles shared by all six:

- **Zero friction:** drag and drop or Ctrl+V straight onto the start screen, with no account and no menus. On Android, the installed app also receives images from the gallery's Share menu.
- **Everything on the client:** the art never leaves the user's machine, and there is no server cost.
- **The artist's own art:** effects enhance the artist's drawing, with no generative or editing AI.
- **Ready-to-use exports:** formats that work on social media and, where it makes sense, at the print shop.
- **GPU preview, exact final file:** what appears on screen is a shader approximation; the file exported for printing is computed by pure, deterministic, testable Haskell code.

| # | Tool | Role in the suite | Originality | Haskell's part |
|---|---|---|---|---|
| 1 | Animated Impact Frames | Builds the core and tests distribution | Medium | Preset timelines, flash limiter |
| 2 | Manga / Risograph simulator | Production + viral | High as a tool | Separation, halftone, print files |
| 3 | Acsta studio | Production: 3D preview + print-shop files | High | Geometry, 白版, 面付け, PDF and SVG |
| 4 | Living tachie (TRPG / CCFOLIA) | TRPG niche, an audience that already buys tools | Medium | Blink schedule, color quantization, APNG |
| 5 | Anime Cel | Viral | Medium | 2s/3s rhythm, weave, dust seeds |
| 6 | Watercolor | Technical showcase | High | Native reference model for tuning parameters |

**Why this order:** the core is built for animated effects (shaders, loop, encoders), and Acsta barely uses it. Starting with Impact Frames validates the core and distribution with the fastest tool. Acsta comes third, once the Haskell module is running with the riso tool. Watercolor, the biggest schedule risk, comes last.

## Shared core

Almost every tool uses the same base. For Impact Frames, Anime Cel, Tachie and the riso simulation, each new tool becomes a shader, an interface and a timeline preset. Acsta and Watercolor have their own cores (geometry and 3D; a stateful simulation) and use only input and the encoders.

1. **Input:** drag and drop, Ctrl+V, file picker and Web Share Target on Android. Accepts PNG, JPEG and WebP, preserving alpha.
2. **Effects pipeline:** a chain of WebGL2 shader passes, with parameters bound to interface controls. Optionally, shaders can be written in a Haskell EDSL that generates GLSL at build time.
3. **Loop recorder:** renders the N frames of one full cycle, with control over frame rate and duration. The time of each frame comes from a timeline computed in Haskell from the preset.
4. **Encoders:** MP4 through WebCodecs for social media; APNG and animated WebP for CCFOLIA, OBS and Discord; GIF as an alternative; PNG for still images. APNG, GIF and color quantization come from Haskell; animated WebP needs libwebp compiled to WebAssembly.
5. **Presets in the URL:** parameters compressed into the hash, so the artist can share their own filter as a link. The preset schema, validation and serialization are defined once, in Haskell.
6. **Print export:** a Haskell WebAssembly module, loaded only when the user asks for a production file, that processes the image in tiles and returns the final bytes.

APNG does not animate on most social networks (X, for example, shows it as a still PNG). That is why MP4 is the default format for social media.

## 1. Animated Impact Frames

The MVP turns an illustration or a short clip into an impact animation, from presets with fine adjustment. It is the fastest tool to build: it builds the core, tests the suite's distribution, and debuts the Haskell timeline language.

### Inputs

- A single image, or a character as a transparent PNG over an uploaded or generated background, so the lines pass behind the character.
- **(updated)** A clip of up to 60 seconds and 500 MB: MP4, MOV, WebM or GIF. Longer clips open with a trim step that keeps a minute; clips larger than 1080p are scaled down on import.

### Effects

- **Focus lines (集中線), animated:** draggable center, spinning or pulsing.
- **Speed lines:** horizontal or diagonal, moving.
- **Impact frames:** single inverted or high-contrast frames, sakuga style.
- **Camera shake and zoom:** synchronized with the impact frames. **(updated)** Each impact's shake can be adjusted: strength, how long it lasts, direction (both ways, sideways, up and down) and how often it moves.
- **(updated) Impact point.** Each impact has a point where the hit lands, picked on the frame itself, and every effect starts from it: lines, glow, flare, zoom and shake. The point can move during the impact: the user sets it on a few frames and it is interpolated between them. Contract v1 already has one fixed point per impact (`center`); moving it is a contract change for 1a or 1b.
- **(updated) Burst look**, for a result close to classic sakuga impact frames:
  - a white glow at the impact point with a jagged edge;
  - burst lines: thick, tapered black spikes from the point, longer along one axis (usually horizontal), not only thin even focus lines;
  - a flare cross: thin white horizontal and vertical streaks through the point;
  - frame looks: bleached black and white, a two-tone tint (for example white and blue-violet) with a halo around the point, and the frame inverted;
  - flash frames in full white and full black, besides inverted and high contrast. They count as flashes for the limit below.
- **(updated) Light and shadow frames.** The frames where the hit lands turn two-tone, lit from the impact point: a light frame (light on black, only what faces the point lights up) and a shadow frame (shadow on white, what faces away goes dark), alternated by the preset. Smear and burst lines leave the point in the same direction as the light. Per impact, the user picks the light's direction (every direction, or a cone with aim and width), how deep and how far it reaches, the burst, the smear length, the line shape and the two tones.
- **(updated) Masking.** The light falls on a subject mask: automatic (transparency, or everything but the background around the edges), dark areas, or the whole picture, corrected with brushes that add to the subject, remove from it, or protect areas from the effect entirely.

### Editing

Ready-made presets (for example punch, reveal, transformation) with sliders for intensity, length and timing of each effect. There is no free timeline. **(updated)** The user places impacts as markers on chosen frames and picks a preset and sliders for each.

- **(updated)** Undo and redo for every change, with buttons and Ctrl+Z / Ctrl+Shift+Z.
- **(updated)** A layout like a video editor: preview, a transport with play and frame steps, and a ruler with the flash frames, the held frames and the impacts.
- **(updated)** Hold frames on clips: up to 3 frames per clip stay on screen longer (0.1 to 1 s each), making the video longer; the sound pauses during a hold and goes on after it.

### Outputs

- Silent MP4 for social media, and GIF, from the core. **(updated)** For a clip, the MP4 keeps the clip's original sound, untouched, with the same length and size. Animated WebP moves to the Tachie milestone.
- **(updated)** One Export dialog for MP4, lossless MOV, GIF, APNG and PNG frames, with an estimated file size and a closed Advanced part: MP4 sound on or off, codec (H.264, VP9, AV1 where the browser can encode them) and quality, each with its size, starting at "Like the original" for a clip; MOV sound on or off; GIF and APNG colors, dithering and size. GIF and APNG are written by Haskell in a separate wasm module loaded only for them.
- **(updated)** Every frame as a separate PNG, in one ZIP, for animators who bring frames back into their own software.
- A transparent PNG of the lines alone, for use in other art.
- **(updated)** No watermark or mark in any exported file.

### Haskell's part

- Each preset is a value in a small timeline language (events, durations, curves). Haskell takes the preset and the sliders and returns the parameters of each frame; the shader only draws.
- The flash limiter lives in the same layer as a checkable rule: at most 3 flashes per second in the default mode (the WCAG criterion), with a property test guaranteeing that no preset exceeds it.

### Out of scope

Audio effects and audio editing, a free timeline, and PSD import.

### Risks

- **Photosensitivity:** flashing inverted frames can affect photosensitive people; the 3-flashes-per-second limit is the default, and intense mode is an explicit choice.
- **(updated) The burst look and the flash limit:** the reference cuts alternate light and dark frames faster than 3 per second. The default mode will thin them out; only intense mode can reproduce them in full.
- **Haskell on the path of the first tool:** if the WebAssembly build is late, the timeline can start in TypeScript and be swapped later, because the boundary is the same.

## 2. Manga / Risograph simulator

The MVP has two modes (black-and-white manga and risograph), an animated loop of the print, and export of real files for printing. The real export is what sets it apart from ordinary filters, and it is computed entirely in Haskell.

### Modes

| Mode | Simulation (GPU) | Output for the print shop (Haskell) |
|---|---|---|
| B&W manga | Halftone by luminance, newsprint paper, ink bleed | 1-bit bitmap with configurable DPI and LPI (for example 600 dpi) |
| Risograph | 2 to 4 spot inks, misregistration, stencil grain, uneven coverage | One grayscale file per ink |
| CMYK / magazine (v1.1) | C, M, Y and K halftones at angles, registration error | One file per channel |

### Inputs

- Color art (PNG, JPEG, WebP): the tool separates the inks automatically.
- Layered PSD, where the artist maps each layer to an ink, moves to v1.1.

### Features

- **Riso inks:** a list of known riso inks, plus free colors.
- **Paper:** color, fiber texture and ink absorption.
- **Animated loop ("boil"):** halftone and registration vary between frames; exports MP4 and GIF through the core.
- **Overprint preview:** shows how the inks will mix on paper.

### Outputs

- PNG of the simulation (still) and MP4/GIF of the loop.
- Real separations according to the mode (table above), in a ZIP with standardized names. **(updated)** The print kit makes a grey page per ink as PDF, PSD or PNG, with marks, bleed, a limit for large solids and dots of pure black if a studio wants them, plus a proof and an info sheet. An ink for lines only makes up to 4 inks. A kit can hold more pictures: prints with a back, and zines in the order that folding needs. A sheet of tone steps measures how dark a machine prints, and the files allow for it. Black-and-white manga goes through the same kit, with one ink and dots.

### Haskell's part

- **Automatic spot-ink separation:** the numerical inverse problem that was already planned.
- **Print halftone:** the 1-bit halftone at 600 dpi and the grayscale per ink are generated in Haskell, in tiles. The on-screen preview stays in the shader; the final file is exact and does not depend on the user's GPU.
- **Packaging:** standardized names and the ZIP, built in the same module.

### Out of scope

CMYK mode and PSD (v1.1), and ICC color profiles. **(updated)** Zine and booklet imposition came in with the print kit.

### Risks

- **Automatic separation:** decomposing color art into arbitrary spot inks is an inverse problem; the result may need manual adjustment per ink.
- **Print resolution:** a B5 page at 600 dpi is about 4300 × 6070 px (26 million pixels), above the texture limit of many phones and the canvas area limit of iOS Safari. Tiled processing in Haskell solves both.
- **WebAssembly performance:** generating 26 million pixels off the GPU can take a few seconds; measure in the prototype and show progress.
- **CMYK without ICC:** conversion in the browser is approximate; that is why the mode left the MVP and, when it comes, will be labeled as a proof, not professional production.

## 3. Acsta studio

Version 1 covers a standee with a base and a keychain, with a 3D preview for promotion and production files for any print shop. It comes after the riso tool, once the Haskell module, the WebAssembly build and CI are proven. **(updated)** The first release is the look for posting: the standee and the keychain in 3D, the turning loop and the stills. The print-shop files (white plate layers, SVG, PDF) came after it, as the print kit.

| Phase | Scope |
|---|---|
| v1 | Standee with base + keychain: 3D preview, 白版, cut line, export |
| v1.1 | Holographic card (effect reacting to the mouse and the gyroscope) |
| v1.2 | Shaker: acrylic layers with 2D physics for loose pieces and glitter |

### Inputs

- Art as a PNG or WebP with transparency. **(updated)** A JPEG, which has none, becomes a rectangular plate.
- Optional art for the standee base.

### Features of v1

- **Cut line:** contour taken from the alpha, smoothed, with an offset in mm. **(updated)** In the first release. Loose parts of a drawing are joined with narrow bridges of clear acrylic, so the piece stays whole.
- **白版 (white plate):** generated from the alpha with a shrink in mm; a brush to paint and erase areas by hand. **(updated)** The first release has one slider for how much white is behind the ink, from full to none; the plate itself is in the print kit. The brush takes white away by hand and puts it back.
- **Standee base:** ready-made shapes (oval, rectangle, rounded) with a slot sized by the acrylic thickness; accepts the artist's art. **(updated)** The first release has the three shapes, all clear, with a tab and a slot whose sizes can be set. A picture can go on a standee's base.
- **Keychain:** a placeable hole with configurable diameter and minimum margin. **(updated)** The hole, its ring and its place are in the first release.
- **Generic print-shop parameters:** thickness (mm), DPI, cut offset, bleed and white shrink, with presets saved in the URL. **(updated)** The first release has size, thickness and clear margin; DPI, white shrink, slot play, colors and names are in the print kit, which remembers them on the device instead of the URL. There is no bleed: the art ends inside the clear margin.
- **3D preview:** an extruded piece with translucent material, 360° rotation and adjustable light. **(updated)** In the first release, on a cutting mat, a plain colour or nothing. Light bends through the plate, gathers in its edges and carries the colours of the ink onto the table; the back shows the front mirrored, plain white or a drawing of its own.

### Outputs

- Cut line as SVG. **(updated)** Also DXF.
- PDF with separate layers: art, 白版 and cut. **(updated)** Also a PDF with a page per plate and a PSD with layers.
- One PNG per layer.
- **(updated)** A picture of the piece with its sizes and an info sheet for the shop. All of these are in the print kit's ZIP.
- MP4 and GIF of the 360° rotation. **(updated)** Also APNG with transparency, PNG frames in a ZIP and a still PNG. These were the first release's exports.

### Haskell's part

- **Geometry:** contour by marching squares, simplification, cut-line offset, 白版 shrink, hole position and base slot.
- **Files:** the cut SVG and the PDF with optional layers are built in Haskell. This resolves the v1 inconsistency where the PDF appeared both in a JS library and in Haskell.
- **Property tests (QuickCheck):** the offset never self-intersects, the 白版 always stays inside the art, the hole respects the minimum margin, the slot follows the thickness.
- **Stays in TypeScript:** the 3D preview (**(updated)** our own renderer) and the 白版 brush.

### Planned stack

**(updated)** Our own WebGL2 renderer for flat plates, in place of Three.js and earcut: it follows light through the plate using the distance to the cut line that the Haskell module measures. The Haskell module does the geometry now and the documents later. In v1.2, a 2D physics engine for the shaker.

### Out of scope for v1

Holographic card, shaker, price calculation, and sending the order straight to the print shop.

### Risks

- **Formats print shops accept:** many acrylic print shops ask for their own template, usually an .ai file with specific layers and line colors. Gather the requirements of 3 to 5 target shops before fixing the PDF.
- **CMYK:** print shops usually ask for CMYK, and the browser works in RGB.
- **Weak phones:** the translucent material is heavy; a simplified mode is needed.

## 4. Living tachie (TRPG / CCFOLIA)

The MVP animates a still portrait with breathing, swaying hair, blinking and a talking mouth, and generates a cut-in, all exported as loops for CCFOLIA. It uses the variants (差分) drawn by the artist. **(updated 2026-12-25)** Half closed eyes and half open mouths are moved from those drawings. Cut-ins come after the first release: see `docs/superpowers/specs/2026-12-24-tachie-design.md`. It moves up to fourth place because this audience already buys tools on Booth.

### Inputs

- Base tachie as a transparent PNG.
- Closed-eye and open-mouth 差分, supplied by the artist, for as many expressions as they like.
- The tool finds the eyes and the mouth by comparing the drawings; a brush limits what a 差分 may change.
- Hair and cloth that sway, painted over in the tool.

### Animations

- **Breathing:** the chest rises and the head rides on it without changing shape; the legs stay still.
- **Sway:** a slight lean, and hair and cloth that follow from their roots.
- **Blinking:** switches to the closed-eye 差分 at irregular intervals, adjusted so the loop closes.
- **Talking mouth:** phrases of open and closed shapes, with pauses.
- **Cut-in:** a highlight band with action lines, entering and leaving the screen.

### Outputs

- Animated tachie as APNG, WebP or GIF (formats CCFOLIA accepts), with a transparent background.
- Cut-in as a separate file, or together with the tachie in one animation: the user chooses at export.
- MP4 for promotion on social media, after the first release.

### Haskell's part

- **Blink schedule:** generating irregular intervals that look natural and still close the loop is a small constraint problem, solved in the timeline language.
- **File size:** color quantization and an APNG encoder in Haskell, with a size target chosen by the user (the tool reduces colors until it fits).

### Out of scope

State variants (damage, sepia, silence): 立ち絵よろず変換 already covers them. Mouth synced to live audio is also out.

### Risks

- **File size:** a long APNG with transparency gets heavy; keep loops short and use the size target above.
- **Effect name:** avoid "Persona" in the product name and the preset names.

## 5. Anime Cel

**(updated)** Called "90s anime cel" until 2026-12-25. The corrections below come from `docs/research/2026-12-25-anime-cel.md`; read it before designing this tool.

The MVP simulates the acetate and film of hand-made animation, without VHS. For VHS, ntsc-rs is already the reference and users will be pointed to it.

### Inputs

- Character as a transparent PNG (the cel). **(updated)** Or up to 24 drawings from one canvas, which play in the order of their names.
- A separate background, uploaded by the artist or generated: **(updated)** a painted sky with brush strokes, or one color.

### Effects

- **Cel shadow:** **(updated)** the shadow the sheet and its paint cast on the painted background. It was a fault: 1 to 2 px at 1440 px wide when the cel lay flat, much wider when it lifted. Artists may want far more than the real amount.
- **Dust and scratches:** **(updated)** dirt on the cel stays while its drawing is held and moves with it, dirt on the background stays for the whole cut, and only dirt on the film changes every frame.
- **Film grain and gate weave:** **(updated)** soft 16/35mm grain, and the slow, slight weave of camera, printer and telecine, about half a pixel at 1440 px wide.
- **Telecine color:** **(updated)** the lifted, reddish blacks and faded colors of old transfers to video. This is one look among several: 35mm films and remasters are not faded.
- **Animation on 2s/3s:** **(updated)** each drawing is held for 2 or 3 frames, and swapping the cel shifts it very slightly. A held cel does not drift by itself.
- **Transmitted light (透過光):** **(added)** one part of the drawing shines, as in a second exposure lit from below. It is chosen by its color or painted by hand, and stays off when it would flash more than 3 times a second.

### Outputs

- MP4 of the loop for social media, GIF and animated WebP from the core.
- PNG of a single frame.

### Haskell's part

- The 2s/3s rhythm, the gate weave and the dust and scratch seeds of each frame come from the timeline language. With deterministic seeds, the same preset always produces the same loop, which makes the preset link reproducible.

### Out of scope

VHS and analog TV (ntsc-rs), PSD import, and animation of multiple cels. **(updated)** Several drawings of one cel are in; several cel layers over each other are not.

### Risks

- **(updated)** **Grain and file size:** in our test, grain made a GIF about 90 times larger. MP4 comes first.
- **Generated background:** a flat background weakens the effect; it is worth having a few ready-made period-style backgrounds, made or licensed for the tool. **(updated)** The first release generates its skies; whether they look painted is for an artist to judge.

## 6. Watercolor

The artist paints on a lit sheet of textured paper, with or without their own lineart. Water flows, blooms and runs down a tilted board, and stops at the lines, which act as a barrier. It is the suite's showcase and the hardest technically; it comes last, once the core and distribution are proven. The tool was reworked on 2027-01-02: `docs/superpowers/specs/2027-01-02-watercolor-rework-design.md`.

### Inputs

Optional lineart as PNG, WebP or JPEG (transparent or light background); the barrier is extracted by luminance or alpha. On a clean sheet it gives the sheet its shape; over a painting it is placed in the middle.

### Interaction

- **Brush:** an oval that leans and turns, with sliders for size, water and pigment. Held still, it keeps giving. A pen sets lean, turn and size by how it is held.
- **Paint:** 12 pigments, mixed by parts, and three wells to keep mixes in.
- **Water, towel, dryer:** clear water, lifting, and drying faster.
- **Board:** tilts in any direction, up to 80°.
- **Paper:** smooth, medium or rough, portrait, landscape or square.
- **Lineart leakage:** a slider between a full barrier and realistic behavior, where thin lines or gaps let paint through.

### Effects

- **Edge darkening:** pigment accumulates where the water dries.
- **Paper granulation:** pigment settles into the hollows of the texture.
- **Wet-on-wet:** colors mix when they touch while still wet.
- **Runs:** on a tilted board, full edges let drops go, which leave a trail.
- **Drying over time:** dry paint stays fixed and accepts new layers on top.

### Simulation model

A simplified shallow-water model inspired by Curtis et al. (1997), in WebGL2 with floating-point textures: a water layer, suspended pigment and deposited pigment. The lineart enters as a barrier mask in the flow step.

### Outputs

- Final PNG with lineart, color and the paper, or on plain white.
- PNG of the watercolor layer alone, without the lineart, to continue in a drawing program.
- MP4 timelapse of the painting.
- The painting as a project file, to go on with later.

### Haskell's part

- **Native reference model:** the real-time simulation stays in the shader, but an implementation of the same model in native Haskell (no WebAssembly) serves as an internal tool. It renders parameter grids in batch from recorded strokes, to choose visually what "looks like watercolor". The shader then only reproduces the chosen values.
- **Shader validation:** the same model is a reference to compare frame by frame and catch numerical errors in the GPU version.

### Out of scope

Other media (gouache, sumi-e) and custom brushes.

### Risks

- **Fine tuning:** making the simulation "look like watercolor" takes a lot of parameter iteration; it is the biggest schedule risk in the suite, and the reference model exists to reduce it.
- **Performance:** real-time simulation is heavy on phones and on large images; it may need to simulate at a lower resolution and upscale.
- **Timelapse:** recording frames while painting uses memory; record at reduced resolution or only every N steps.

## Competitors and references

Each tool has at least one competitor; the "Gap" column is the space the suite occupies.

| Tool | Competitor | What it does | Gap |
|---|---|---|---|
| Impact Frames | Effect Line Maker (uhiyama-lab) | Static focus and speed lines, transparent PNG | Animated loop, inverted frames, shake |
| Manga / Riso | Spectrolite | Color separations and halftones for riso; macOS desktop only | Web version with physical print simulation |
| Manga / Riso | LlamaGen screentone tools | Manga halftone with DPI, LPI and angle, local in the browser | No paper and ink simulation |
| Acsta | pokemon-cards-css | Holographic card effect in CSS (GPL-3.0) | Not a tool for acrylic pieces |
| Acsta | **(updated)** [xTool's Standee and keychain Maker](https://www.atomm.com/creativetools/community/standee-and-keychain-maker) | Contour, white, slotted base, hole, 3D preview, SVG and DXF, for people who cut at home | Its page mentions no video; the look of the acrylic and the turning loop |
| Living tachie | 動く立ち絵メーカー, 立ち絵ゆらゆらメーカー and others | Breathing, blinking, talking or swaying hair from ¥0 to ¥980 on Booth; compared in `docs/research/2026-12-25-tachie-tools.md` | A face that never stretches, 720 px within 1 MB on a flat-colored test character, halves made by the tool, free, in the browser |
| Living tachie | にゃんにゃんアニメーカー | CCFOLIA animation in WebP/APNG/GIF; paid, on Booth | Free, web, with cut-in |
| Living tachie | 立ち絵よろず変換 | Parts and state variants for CCFOLIA (static) | Animation |
| Living tachie | PNGTuber Plus | PNG avatar with blinking and physics, for streaming | File export |
| Anime Cel | ntsc-rs | Faithful VHS and analog TV emulation, with a web app | Acetate and film (cel shadow, dust, gate weave) |
| Watercolor | Rebelle (desktop, paid) | Painting with watercolor simulation | Vizarts' Watercolor Lab (web) has paper, tilt and runs, but no lineart as a barrier and no saved project |
