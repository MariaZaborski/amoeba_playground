# Amoeba suite: roadmap, and design for milestone 1 (shared core + Impact Frames)

- **Date:** 2026-12-03
- **Status:** approved by W on 2026-12-03; H reviews it through the PR
- **Plan:** `docs/superpowers/plans/2026-12-03-foundations-and-demo.md` (milestone 0 and the demo)
- **First target:** a working demo online by Friday 2026-12-11 (section 8.7)
- **Source scope:** the MVP document (v2, 2026-12-03). It is not in the repo yet; milestone 0 adds it as `docs/mvp-scope.md`.
- **What this is:** the architecture and milestone order for all six tools, and a design detailed enough to plan from for the shared core and tool 1 (Impact Frames). Tools 2 to 6 each get their own design and plan when we reach them.

Items marked **(call)** were chosen by Claude while writing this and have not been agreed by either of us yet. They are collected in section 11 so they can be checked in one pass.

---

## 1. Intent

Build a suite of six browser tools for artists. Everything runs on the user's machine, there is no login, and there are no AI features. Tool 1, Impact Frames, has two jobs beyond being useful on its own: it builds the core the other tools reuse, and it tests whether the suite can find an audience.

### Who tool 1 is for

- **Artists who animate** fight scenes or anything that uses impact frames. Today they screencap frames, edit them and put them back. The tool automates that, with no generative AI anywhere near their work.
- **Content creators** who add impact frames to clips where you would not expect them (a fist bump, a high five, a pat on the back) as a quick meme.

### What success looks like

A small trend: people see the result, are impressed, and try it on their own clip. It can be small and contained. The first users come from direct outreach. The interface is in English by default with Japanese alongside, because Japanese artists and creators are the audience that most enjoys this kind of tool and tends to carry it overseas.

### Why Haskell is here

One of us proposed Haskell because she wants to go deeper into it, partly for college. The other has no Haskell experience and is neutral. So Haskell is a goal of the project, not only a means. The design protects two things at once: her Haskell work must be real and must end up in the product, and the web work must never have to wait for it.

---

## 2. Goals, non-goals, anti-goals

### Goals for milestone 1

0. Something that works and is online by Friday 2026-12-11. It does not need to be the full tool.
1. A user drops in a still image or a short clip, places impacts on chosen frames, picks how each one looks, and exports a file ready to post.
2. The first result appears immediately after the drop, without any setup.
3. The export of a clip keeps the clip's original sound, length and size.
4. The flash limit holds for every preset and for every arrangement of impacts the user can make.
5. The core pieces tool 2 will need exist as real modules: input, frame sources, shader pipeline, recorder, MP4 and GIF export, preset links, translations, and the Haskell call path.
6. Each of us can work for days without the other's half being finished.

### Non-goals for milestone 1

- Audio effects, added sounds, or any audio editing. The original sound passes through untouched. Revisit only if users ask.
- A free timeline with keyframes. Control is markers plus presets plus sliders.
- Effects that change the clip's length, such as freezing on the hit.
- Animated WebP export. It moves to the Tachie milestone **(call)**.
- PSD import.
- The shader EDSL in Haskell. It is optional in the MVP and comes back as its own track after milestone 1 if she wants it.
- A watermark, end card or any mark in exported files.

### Anti-goals (these make it a failure even if it works)

- User art leaving the machine, in any form, for any reason.
- Any generative or AI image feature.
- A default export that exceeds 3 flashes per second.
- The web half blocked on the Haskell half, or Haskell reduced to a build-time helper that never runs in the product.
- A "tool framework" or plugin system designed before tool 2 exists. The core is extracted from what tool 1 really needs.

---

## 3. Constraints

From `CLAUDE.md` (unchanged unless section 10 says otherwise):

- Client-side only. No server, no accounts, no network calls that carry image data.
- No AI features.
- Alpha is always preserved on input.
- Previews are drawn on the GPU. Production and print files are computed by deterministic Haskell and never read back from a shader.
- At most 3 flashes per second by default. Only an explicit intense mode may exceed it. Property tests enforce it.
- Every random value is seeded from the preset. Same preset, same output.
- Shaders only draw. Timeline math lives in Haskell (or in a stand-in marked `// TODO(hs-port)`).
- Ask before adding any dependency or external service.
- Never commit to `main`. One branch per task, PR, the other person reviews.

From our situation:

- Two people, one per half: **H** owns `hs/`, **W** owns `web/`. H is learning Haskell. W has none.
- No machine has a Haskell toolchain yet. W's machine is Linux with Node 22 and pnpm. H's machine is Windows 10.
- H is comfortable enough with Haskell to take normal-sized tasks, and will use AI assistance.
- H wants something to show by the end of next week: working and online, nothing elaborate.
- The GitHub repository is private for now. We intend to make it public later.
- The GHC WebAssembly compiler is not part of the normal Haskell install. It comes from a separate installer (`ghc-wasm-meta`) that uses nightly builds on Linux. On the wasm target `Int` is 32-bit.
- That installer does not run on plain Windows, only under WSL2. So H writes and tests Haskell natively on Windows, and the wasm is built on W's machine and in CI. H is never required to build wasm locally. CI checks that her code still compiles to wasm before a PR merges.
- MP4 export depends on the browser's WebCodecs. It is available in Chrome, Edge, Android Chrome and Safari 26 or later. Firefox on Android does not have it. Desktop Firefox needs confirming during planning.

**Interpretation to confirm (call):** MP4, GIF and PNG exports of the effect are made from shader frames, as the MVP's loop recorder describes. The rule "never read back from a shader" applies to print and production files (riso separations, Acsta cut lines), which start in milestone 2.

---

## 4. Approaches considered

The fork was how and when Haskell enters the browser.

| | Approach | Gain | Cost |
|---|---|---|---|
| A | Haskell in the browser from day one. The timeline exists only in Haskell compiled to wasm. | Logic written once. Matches the MVP exactly. | Web work on sliders and markers waits on an unproven toolchain and on code written while learning the language. |
| **B** | **Shared contract, native Haskell first, wasm swapped in when ready.** | Neither half blocks the other. Launch does not depend on wasm. Haskell stays the source of truth. | Timeline logic exists twice for a while. |
| C | Haskell only at build time. TypeScript does all live math. | Simplest to ship. | Haskell ends up outside the product. Tool 2 needs wasm anyway, so the risk is only postponed. |

**Chosen: B**, on 2026-12-03. It is the MVP's own fallback ("the timeline can be born in TypeScript and be swapped later, because the boundary is the same"), made deliberate.

How B works in practice:

1. The contract is written first (section 7).
2. A time-boxed wasm proof runs at the very start: one trivial Haskell function called from a web page. It tells us early how hard the toolchain is.
3. H writes the timeline and flash limiter in ordinary native Haskell with property tests, plus a small command that writes example outputs ("golden files") into the repo.
4. W builds against a TypeScript stand-in behind the same interface. The stand-in must agree with the golden files.
5. When the wasm build works, it replaces the stand-in. The same golden files prove nothing changed. The stand-in is then deleted.
6. If wasm is not ready by release, the stand-in ships and the swap happens after. This is logged as a decision when it happens.

---

## 5. Suite architecture

### 5.1 App shape

One static website **(call)**: a home page and one page per tool, so each tool loads only its own code. Built with Vite, TypeScript and pnpm. Interface in Svelte **(call)**. No server code of any kind.

One installable app (PWA) for the whole suite. On Android, sharing an image or clip from the gallery opens the app, which sends the file to a tool. While only one tool exists it goes straight there.

### 5.2 Repository layout

```
web/                      TypeScript app
  src/core/               shared: input, frame sources, GL pipeline, recorder,
                          encoders, preset links, translations, Haskell client
  src/tools/impact/       tool 1: shaders, screen, wiring
  src/home/               home page
hs/                       Haskell
  src/Amoeba/Timeline/    timeline language, evaluator, flash limiter
  src/Amoeba/Preset/      preset types, validation, versions
  src/Amoeba/Gif/         color quantization, GIF encoder
  app/golden/             native command that writes the golden files
  wasm/                   thin export wrappers, one per wasm module
  test/                   property and golden tests
contract/                 the TypeScript <-> Haskell boundary (section 7)
  README.md               the contract in words
  presets/                built-in presets as JSON
  examples/               request and result pairs, written by the Haskell command
docs/
  mvp-scope.md            scope (from the MVP document)
  decisions.md            decision log
  superpowers/specs/      designs like this one
  superpowers/plans/      implementation plans
.claude/rules/            haskell.md, web.md (moved from the repo root)
.github/workflows/        CI
```

This fills the "path TBD" for boundary types in `CLAUDE.md`: the boundary lives in `contract/`.

### 5.3 Shared core (web)

Built in milestone 1, reused later. Each is a plain module with a small interface, not a framework.

| Module | What it does | Later users |
|---|---|---|
| Input | Drag and drop, paste, file picker, Android share. Decodes stills with alpha preserved. | all six |
| Frame source | Gives "frame *i* and its time" from a still (generated loop) or a clip (decoded video or GIF). | Riso, Tachie, Cel |
| Pipeline | Runs a chain of WebGL2 shader passes with per-frame parameters. Checks `MAX_TEXTURE_SIZE`. | Riso, Tachie, Cel |
| Recorder | Renders every frame of the output offline, in order, at working size. | Riso, Acsta, Tachie, Cel, Watercolor |
| Encoders | MP4 (WebCodecs), GIF (Haskell), PNG. APNG and animated WebP arrive with Tachie. | all six |
| Preset links | Project settings compressed into the URL hash. | all six |
| Translations | English and Japanese text catalogs, a lookup function, a language switch. | all six |
| Haskell client | Loads a wasm module in a worker and exposes async calls. | all six |

### 5.4 Haskell modules

Two wasm modules, as `CLAUDE.md` requires:

- **core**: timelines, preset validation. Small. Loaded when a tool opens.
- **export**: GIF and color quantization now; APNG, print files, ZIP, SVG and PDF in later milestones. Loaded only when the user asks for such a file.

Both run in a web worker so the page stays responsive. Calls are coarse: one call per user action, never one per frame or per pixel. Small data crosses as JSON text. Pixel data crosses as bytes in wasm memory, one frame or tile at a time.

The Haskell code is pure. Input and output exist only in the thin wrappers under `hs/wasm/` and in the native golden command.

### 5.5 Hosting

Any static host with HTTPS and the right content type for `.wasm` files. Nothing in the design needs special server headers.

Because the demo has to be online next week, the host is chosen now and the deploy pipeline is set up in milestone 0, with a placeholder page, before there is anything to show. Every merge to `main` then publishes itself. The repository is private for now, which narrowed the choice:

| Host | Fits a private repo | Cost | Notes |
|---|---|---|---|
| Cloudflare Pages | yes | free | Needs one new account and a token stored in the repo's secrets. Custom domain later at no extra cost. |
| GitHub Pages | only on a paid plan, or with the free student pack | free for students | No new service. The published site is public either way. |

**Chosen: Cloudflare Pages**, on 2026-12-03. One of us creates the account and stores the deploy token in the repository's secrets; it never goes in the code. The demo uses the host's free address. Making the repo public later does not require moving. Before the repo goes public, we pick a license for the code. The domain must be settled before the public push, because shared preset links and the installed Android app are both tied to the address.

No analytics script in the page **(call)**. Visit counts come from the host's own request statistics. The built site carries a content security policy that only allows connections to its own address, which turns "nothing is uploaded" into something a browser enforces **(call)**.

---

## 6. Roadmap

Order is the MVP's. No dates are assigned here.

| # | Milestone | Adds to the core | Haskell work | First thing to settle |
|---|---|---|---|---|
| 0 | Foundations | Repo docs, contract v1, scaffolds, CI | wasm proof, native setup | Does Haskell-to-wasm work for us, and how painful is it |
| 1 | Impact Frames (demo, 1a stills, 1b clips, 1c release) | Everything in 5.3 | Timeline language, flash limiter, presets, GIF | Section 8 |
| 2 | Manga / Riso | Print export path: tiles, progress, ZIP | Spot-ink separation, 1-bit halftone at 600 dpi, grayscale per ink | Speed of 26 million pixels in wasm; measure in a prototype |
| 3 | Acsta studio | Own core: 3D preview (Three.js, earcut) | Contour, offset, 白版 shrink, hole, base slot, SVG, layered PDF | What 3 to 5 target print shops accept. Non-code work; can start any time |
| 4 | Tachie | APNG, animated WebP (libwebp wasm) | Blink schedule that closes the loop, quantization to a size target, APNG encoder | File size on real CCFOLIA rooms |
| 5 | Anime Cel | Little; mostly shaders | 2s/3s rhythm, gate weave, dust seeds | Period-style backgrounds: make or license |
| 6 | Watercolor | Own core: stateful simulation on float textures | Native reference model for tuning and for checking the shader | Does it look like watercolor; biggest schedule risk |
| – | Shader EDSL (optional track) | Shaders generated from Haskell at build time | The EDSL | Only if H wants it, any time after milestone 1 |

Each milestone from 2 on starts with its own short design conversation and plan, informed by what the previous one taught us.

---

## 7. The contract

`contract/` is the one place where the two halves meet. Changing it means updating both sides in the same PR and saying so in the PR description.

### 7.1 Timeline call

One function, the same shape in the stand-in and in wasm:

```
evaluateTimeline(request) -> result        (async)
```

**Request** (shape; exact field names are settled when the contract is written):

```json
{
  "version": 1,
  "frameTimes": [0, 41667, 83333],
  "loops": true,
  "seed": 20261203,
  "intense": false,
  "impacts": [
    {
      "at": 83333,
      "preset": "punch",
      "sliders": { "intensity": 0.8, "length": 0.5, "lines": 1.0, "shake": 0.6, "zoom": 0.3 },
      "linesCenter": [0.5, 0.4]
    }
  ]
}
```

- `frameTimes` are the presentation times of the output frames in microseconds, as integers. For a clip they are the source's own times, shifted so the trim start is 0. For a still they are generated from the loop's length and frame rate. Using real times instead of "frame count and fps" keeps phone clips with uneven frame timing in sync with their sound.
- Times are integers so both implementations agree exactly. On the Haskell side they are `Int64`.

**Result:**

```json
{
  "version": 1,
  "frames": [
    {
      "flash": "none",
      "lines": { "kind": "focus", "center": [0.5, 0.4], "amount": 0.7, "phase": 0.13, "seed": 99172 },
      "shake": [0.004, -0.002],
      "zoom": 1.06
    }
  ],
  "limited": [ { "impact": 2, "reason": "flashLimit" } ]
}
```

- One entry per input frame, holding everything the shaders need for that frame. `flash` is `none`, `invert` or `highContrast`.
- `limited` lists impacts whose flashes were held back, so the screen can say so on the marker.
- An invalid request returns an error with a code and the path of the bad field. It never throws across the boundary.

### 7.2 Presets are data

Built-in presets live in `contract/presets/` as JSON **(call)**. Each is a value in the small timeline language: events with an offset from the impact, a length, and a curve, plus the sliders that scale them.

- The Haskell types are the definition of the format. Haskell parses, validates and evaluates.
- The stand-in reads the same files.
- Because presets are data, W can tune how "punch" looks, number by number, without touching Haskell. H can still build presets with Haskell functions and write them out as JSON if she prefers.

The design of the timeline language itself (its types, how events combine, how curves are expressed) belongs to H. It has to meet these requirements:

- Evaluation is a pure function of preset, sliders, impact time, frame time and seed.
- Events can start before the impact (anticipation) and after it.
- The `length` slider stretches an impact in time; `intensity` scales it in strength; each effect has its own amount.
- Overlapping impacts combine in a defined, documented way.

### 7.3 Randomness

Random values come from a stateless hash of `(seed, impact index, frame index, channel)` to a 32-bit unsigned integer. The exact hash is written down in `contract/README.md` so both implementations produce the same numbers. No generator state is carried between frames.

### 7.4 Golden files

`hs/app/golden` reads every request in `contract/examples/` and writes the matching result next to it. Both test suites load these pairs:

- Haskell: the evaluator still produces exactly these results.
- TypeScript: the stand-in (and later the wasm module, through the client) produces the same results. Integers and flash states must match exactly. Fractions must match within a small stated tolerance, because sine and power functions differ in the last digits between runtimes.

Where the stand-in and Haskell disagree, the contract text decides. Where the text is silent, Haskell wins and the text is updated.

### 7.5 Preset links

The link holds the project without its media: impacts, sliders, seed, loop settings, intense flag, and a version number. It is JSON, compressed with the browser's built-in compression, in the URL hash **(call)**. Validation and upgrading of old versions happen in the Haskell core (in the stand-in until the swap).

- A link opened on a different clip keeps impacts that fall inside the clip and drops the rest with a note.
- A link with the intense flag set never switches intense mode on by itself. The recipient is asked first **(call)**.

---

## 8. Milestone 1: Impact Frames

### 8.1 The screen

```
┌──────────────────────────────────────────┐
│              clip preview                │
│     (drag to move the lines' center)     │
├──────────────────────────────────────────┤
│ ▶ ──────●━━━─────────●━━──────────────── │  ● = an impact, ━ = its length
│         punch        reveal              │
├──────────────────────────────────────────┤
│ Impact 1: [Punch ▾]   intensity ───●──   │
│           length ─●────  lines ☑ shake ☑ │
├──────────────────────────────────────────┤
│ [+ Add impact here]         [Export ▾]   │
└──────────────────────────────────────────┘
```

On a phone the same parts stack vertically. The phone layout is a first-class target, because that is where a trend spreads.

Before any file is dropped, the screen is a drop area with one line stating that the file stays on the device and that no AI is involved.

### 8.2 Flow

1. **Drop, paste, pick or share** a file.
2. **Still image:** a loop appears at once with a default impact already applied **(call)**. If the image has transparency, the user can add a background (their own image, a solid color or a gradient) and the lines pass behind the character.
3. **Clip:** if it is longer than 10 seconds, a trim step asks for the stretch to keep. If it is larger than 1080p, it is scaled down while loading. Then the clip opens with no impacts and a hint to scrub to the hit.
4. **Place impacts.** Scrub or step frame by frame, add an impact on the current frame, drag it to move it, delete it.
5. **Shape each impact.** Choose a preset (punch, reveal, transformation), adjust sliders, drag the center of the lines.
6. **Export.**

### 8.3 Inputs and limits

| Kind | Formats | Notes |
|---|---|---|
| Still | PNG, JPEG, WebP | Alpha preserved. Becomes a loop with adjustable length and frame rate. |
| Clip | MP4, MOV, WebM, GIF | Whatever codecs the browser can decode. An unsupported file gets a clear message, never a silent failure. |

- Clip length cap: 10 seconds. Size cap: 1920 pixels on the longer side. Both are starting values, tuned on real phones.
- The caps apply at import. Nothing is rejected for being too long or too large: it is trimmed by the user or scaled down. The export always matches the working clip.
- Stepping through frames must be exact. An animator choosing "this frame" has to get that frame.

### 8.4 Effects

From the MVP, unchanged in substance:

- **Focus lines (集中線):** center draggable, spinning or pulsing.
- **Speed lines:** horizontal or diagonal, moving.
- **Impact frames:** single frames inverted or in high contrast.
- **Camera shake and zoom:** tied to the impact.

An impact is an anchor frame plus a length. Lines, shake and zoom live inside that span. Flashes sit at and around the anchor. For a still, one impact can span the whole loop, which gives the MVP's original "short impact loop".

### 8.5 The flash limit

Each output frame has a flash state: `none`, `invert` or `highContrast`. A **flash** is counted at every frame whose state is not `none` and differs from the state of the frame before it.

**Rule:** with the output repeated end to end forever, no window of one second contains more than 3 flashes.

- The output is treated as repeating because stills are loops and social sites loop short videos. A half-second loop with 2 flashes is 4 flashes per second and must be caught.
- The limiter runs over the whole evaluated output, across all impacts, not per preset. Two impacts placed close together are limited as one sequence.
- When the rule would be broken, later flashes are turned into `none` frames, in a fixed order, so the result is deterministic. Lines, shake and zoom of that impact stay. The impact is reported in `limited`.
- Intense mode switches the limiter off. It is off by default, sits behind an explicit warning, and is never restored silently from a link.
- The limiter governs only what the tool adds. Flashing that is already in the user's clip is theirs.

**Property tests (Haskell, QuickCheck):**

- For every built-in preset, any slider values, any number and placement of impacts, and any frame timing, the result obeys the rule when intense is off.
- Same request, same result.
- The result has exactly one entry per input frame.
- A request with no impacts gives all-neutral frames.

The first property also runs against the stand-in in the TypeScript tests for as long as the stand-in exists.

### 8.6 Rendering and export

- **Preview:** the pipeline draws the current frame with that frame's parameters from the timeline result. During playback of a clip, its sound plays along. The timeline is re-evaluated when the user changes something, at most once per screen refresh.
- **Export:** the recorder renders every frame offline, in order, at working size. Each frame goes to the encoder. Progress is shown and the export can be cancelled.

| Output | For | How |
|---|---|---|
| MP4 | default; social sites | H.264 through WebCodecs. For a clip, the original sound for the kept stretch is carried over. Same length, same frame times. |
| GIF | Discord and places that want GIF | Frames are passed one at a time to the Haskell export module, which reduces colors and encodes. GIF has its own smaller size and frame-rate caps, since a 10-second 1080p GIF would be enormous. |
| PNG, lines only | reuse in other art | The lines of the current frame on a transparent background. |
| PNG, current frame | a still to post | The current frame as shown. |
| PNG frames | animators who bring frames back into their own software | Every frame of the output as a numbered PNG, all in one ZIP. Offered for stills from the demo on, and for clips from 1b on. Works in browsers without WebCodecs, so it is also the fallback when MP4 is unavailable. |

- Sound is never dropped silently. If the source's sound format cannot go into an MP4 as is, it is converted where the browser can, and otherwise the user is told before exporting.
- Reading and writing video files uses Mediabunny **(call)**. Whether it can copy sound across without re-encoding is confirmed in planning before anything depends on it.
- A browser without WebCodecs gets a clear message at export time and is offered GIF.
- If the Haskell export module is the only thing holding back the release, tool 1 ships with MP4 and GIF follows **(call)**. A JavaScript GIF library is not added as a stopgap.

### 8.7 Checkpoints

Each checkpoint ends with something both of us can open and try.

**Milestone 0: foundations.** Done when:

- `docs/mvp-scope.md` exists, in English, updated for the decisions in section 9 **(call)**.
- `docs/decisions.md` exists and holds the decisions in section 9.
- `haskell.md` and `web.md` are under `.claude/rules/`. `README.md` is readable (it is currently saved in UTF-16).
- `CLAUDE.md` is updated through a PR (section 10).
- `contract/README.md` describes the timeline call, with at least one example pair written by hand.
- **wasm proof:** a Haskell function taking and returning text is compiled to wasm and called from a page served by Vite, in Chrome, Firefox and Safari. The steps are written down so the other machine and CI can repeat them. Time box: two working days. The outcome, "works" or "use the fallback for now", is logged.
- Native Haskell builds and runs one test on H's machine.
- `web/` and `hs/` scaffolds build. CI runs the web typecheck, tests and build, and the native Haskell tests. If the proof worked, CI also builds the wasm.
- **The site is online.** A placeholder page is published at the host's free address, and every merge to `main` republishes it.

With the demo due on 2026-12-11, milestone 0 is kept to what the demo needs. The scope document and the rule-file moves can land in the same days but must not hold the demo up.

W does the wasm proof **(call)**. It is toolchain and glue work that needs no Haskell knowledge, and W's Linux machine is the best-supported platform for it. H sets up ordinary native Haskell in parallel and starts on the timeline.

**Demo: by Friday 2026-12-11 (call).** The smallest thing that works, is online, and shows both halves. Done when:

- It is at a public address.
- A dropped, pasted or picked still shows an animated impact loop at once, using one preset ("punch"): focus lines, an impact flash, shake and zoom.
- Two sliders (intensity, length) and the draggable center work.
- The loop exports as a silent MP4, and as PNG frames in a ZIP.
- The Haskell evaluator and flash limiter exist, pass their property tests natively, and have written golden files that the page's timeline agrees with.
- If the wasm proof succeeded by Tuesday 2026-12-08, the page runs H's Haskell in the browser. If not, the page runs the stand-in, and H shows her Haskell through its tests and golden files. Either way the demo ships on the date.

Not in the demo: clips, several impacts, the scrubber, backgrounds, speed lines, other presets, PNG exports, GIF, preset links, the installable app, Japanese.

**Checkpoint 1a: stills, end to end.** Everything the demo left out for stills. Done when:

- A dropped, pasted or picked still shows an animated loop at once.
- Presets, sliders, the draggable center, and adding, moving and deleting impacts all work.
- A transparent character over a chosen or generated background has the lines behind it.
- MP4 (silent) and both PNG exports work.
- The Haskell evaluator, flash limiter, three presets, property tests and golden command exist and pass natively. The stand-in passes the golden files.
- All text is in the English and Japanese catalogs. Claude drafts the Japanese. It is switched on for users only after a fluent reader has checked it; W is arranging that.
- It runs acceptably in Chrome on a mid-range Android phone.
- Both of us find the default result on five of our own test images impressive. Time for tuning the presets on real art is part of this checkpoint, not an afterthought.

**Checkpoint 1b: clips.** Done when:

- MP4, MOV, WebM and GIF open. The trim step and the scale-down work.
- Exact frame stepping works. Preview plays with sound.
- Exported MP4 has the original sound in sync, and the same length and size as the working clip.
- The flash limit holds across user-placed impacts, with the limited impacts marked on screen.
- Export shows progress and can be cancelled.

**Checkpoint 1c: release.** Done when:

- GIF export works through the Haskell export module, or the fallback in 8.6 is logged.
- Preset links work, including the intense-mode question.
- The app installs on Android and receives shared files. It opens offline.
- A home page presents the suite, with Impact Frames live.
- The wasm core has replaced the stand-in and the stand-in is deleted, or shipping the stand-in is logged as a decision.
- Checked by hand on Chrome desktop, Android Chrome, Safari 26 on Mac and iPhone, and Firefox desktop. Unsupported cases show a message.
- The Japanese text has been checked and is switched on.
- The domain question is settled.

### 8.8 Who does what

| | H (`hs/`) | W (`web/`) |
|---|---|---|
| 0 | Native Haskell setup on Windows; first types | wasm proof; web scaffold; CI; deploy pipeline |
| both | Contract v1, written together | |
| demo | Evaluator, flash limiter, properties, "punch" preset, golden command | Input, still source, pipeline, shaders for lines, flash, shake and zoom, stand-in, MP4, wasm call path if the proof worked |
| 1a | Remaining presets, overlapping impacts, speed lines in the timeline | Scrubber and impact editing, backgrounds, speed-line shader, PNG, translations |
| 1b | Wasm wrappers for the core module; swap support | Clip source, trim, frame stepping, sound, MP4 with sound |
| 1c | Color quantization, GIF encoder, export module | Preset links, installable app, home page, deploy |

Tuning how the presets look is shared: W adjusts the JSON in the browser, H keeps the format and the tests honest.

### 8.9 Testing

- **Haskell:** property tests for every invariant in 8.5; golden tests; run natively. The wasm build must compile before a PR merges, checked by CI.
- **TypeScript:** unit tests for the stand-in against the golden files, for preset links (round trip, version upgrade, bad input), and for frame-time handling. Typecheck on every PR.
- **By hand:** shaders, export files and browser coverage, against the checklists in 8.7. Exported files are opened in a real player and on a real phone before a checkpoint is called done.

---

## 9. Decisions made on 2026-12-03 (to copy into `docs/decisions.md`)

| Decision | Reason |
|---|---|
| This plan covers the suite roadmap plus a detailed first milestone. | Later tools depend on things still unproven; detailed plans for them would go stale. |
| H owns `hs/`, W owns `web/`. | H wants to learn Haskell; W has none. |
| Approach B: contract first, native Haskell, TypeScript stand-in, wasm swapped in when ready. | Neither half blocks the other; launch does not depend on wasm. |
| Shader EDSL is out of milestone 1. | Optional in the MVP and the most advanced Haskell in it. |
| Interface in English by default, with Japanese from the first release. | The audience most likely to start a trend reads Japanese. |
| Impact Frames accepts short clips (MP4, MOV, WebM, GIF) in the first release, not only stills. | Impact frames are used in animation; automating the screencap-and-edit loop is the point. |
| Impacts are markers with presets and sliders, not a free timeline. | Gives the control needed while keeping the MVP's "no free timeline". |
| Clips are capped at 10 s and 1080p at import, by trimming and scaling, never by rejecting. | Phone memory and quick exports; a rejection is a bad first impression. |
| Export keeps the clip's original sound untouched. No audio effects. | A meme that loses its sound is weaker. Audio effects only if users ask. |
| No watermark or mark in exported files. | Artists distrust tools that stamp their work. Discovery relies on shared links. |
| Every export of an animation can also be downloaded as separate PNG frames in a ZIP: stills from the demo, clips from 1b. | Animators bring frames back into their own software; requested by W on 2026-12-03. |
| The site is hosted on Cloudflare Pages. | Free with a private repo; a custom domain can be added later. |
| A working demo is online by 2026-12-11: stills, one preset, MP4. | H wants something to show by the end of next week. |
| H develops natively on Windows 10; wasm is built on W's Linux machine and in CI. | The GHC wasm installer needs WSL2 on Windows. |
| Japanese text is drafted by Claude and switched on only after a fluent reader checks it. | W is arranging a checker; unchecked text should not reach users. |

---

## 10. Changes to shared files

These go through a PR so both of us see them.

- **`CLAUDE.md`, Input rule:** add that Impact Frames also accepts short clips (MP4, MOV, WebM, GIF). The still formats and "always preserve alpha" stay.
- **`CLAUDE.md`, Commands:** fill in once the scaffolds exist.
- **`CLAUDE.md`, boundary types:** replace "path TBD" with `contract/`.
- **`docs/mvp-scope.md`:** created from the MVP document, with tool 1's inputs, outputs and "out of scope" updated for clips and sound.
- **`haskell.md`, `web.md`:** moved to `.claude/rules/`, where their `paths:` headers take effect.

---

## 11. Calls made by Claude, not yet agreed

Check these while reading. Any of them can be changed.

1. **Dependencies (need a yes under the repo rules).** Web: Vite, TypeScript, Svelte, Vitest, Mediabunny. Haskell: aeson (JSON), QuickCheck, one test runner (hspec or tasty). Whatever small shim the wasm proof shows is needed to load the module in a browser.
2. One static site with a page per tool, and one installable app for the suite.
3. Animated WebP export moves from tool 1 to the Tachie milestone.
4. Presets are JSON files in `contract/presets/`, with the Haskell types as the definition of the format.
5. W does the wasm proof; H starts on native Haskell.
6. A dropped still gets a default impact at once; a dropped clip opens with none.
7. Shader-rendered MP4, GIF and PNG are fine for social exports; the "never read back from a shader" rule is about print files.
8. Preset links are compressed JSON in the URL hash, compressed by the browser; Haskell validates and upgrades.
9. An intense-mode link asks before switching intense mode on.
10. No analytics script; a content security policy that blocks outside connections.
11. If the GIF module is the last thing missing, release with MP4 and add GIF after.
12. `docs/mvp-scope.md` is written in English.
13. "End of next week" is read as Friday 2026-12-11.
14. The demo's scope is the list in section 8.7, and it ships on the date with or without wasm.
15. The deploy pipeline is set up in milestone 0, before there is a tool to show.
16. PNG frames are offered for clips too (from 1b), not only stills.
17. Frames come as one ZIP named with the frame rate (`impact-frames-24fps.zip`, files `frame-0001.png` onward), because a PNG sequence loses its timing otherwise.
18. In the demo the frames look exactly like the preview (on white). Keeping a transparent image's transparency in the frames arrives with backgrounds in 1a, as a "no background" choice.
19. The ZIP is written by a small TypeScript function with no new dependency, marked `// TODO(hs-port)`, and replaced by the Haskell ZIP writer that milestone 2 needs anyway.

---

## 11a. Questions asked and answered

| Question | Answer (2026-12-03) | Effect on the design |
|---|---|---|
| H's operating system | Windows 10 | H works natively; wasm comes from W's machine and CI (section 3). |
| Date or pace | Something working and online by the end of next week | Demo checkpoint and early deploy (sections 5.5 and 8.7). |
| H's Haskell level | Can handle it; learning; will use AI | Tasks are normal-sized, no special ramp. |
| Japanese text | W will ask fluent friends, or pay for a check | Drafted by Claude, switched on after the check. |

Hosting was also settled: Cloudflare Pages (section 5.5). Nothing is open.

---

## 12. Left to the builder

- Exact field names and the timeline language's internal design (H's, within 7.2).
- Shader design and the order of passes, tuned by eye.
- How frames are decoded for exact stepping, and how preview sound is kept in step.
- How the wasm module is called (GHC's JavaScript FFI or plain exported functions), decided by the proof.
- GIF caps and palette strategy.
- Slider list beyond the MVP's minimum (intensity, length, amount of each effect).
- Vite page layout, Svelte component structure, state handling.
- The GHC version, chosen to be available both natively and for wasm.

---

## 13. Risks

| Risk | What we do about it |
|---|---|
| The wasm toolchain is painful or breaks. | Two-day proof first. Stand-in can ship. CI builds wasm so one broken machine does not stop the team. |
| H's Haskell work takes longer than the web work. | The stand-in and the contract mean W is never blocked. GIF is allowed to follow the release. |
| The result does not impress. | Preset tuning on real art is a named part of 1a, with a shared acceptance check. Presets are data so tuning is fast. |
| Clip handling differs across browsers and phones. | Caps at import. Clear messages. A hand-checked browser list at 1c. |
| Sound cannot be copied in some source formats. | Confirm the library's behavior in planning. Convert where possible. Never drop silently. |
| Two implementations of the timeline drift apart. | Golden files tested on both sides on every PR. The stand-in is deleted at the swap. |
| The demo date is six working days away and nothing is installed yet. | The demo is deliberately small. Deploy goes live first. It does not depend on wasm. Housekeeping must not hold it up. |
| Milestone 1 is roughly twice the MVP's tool 1. | Three checkpoints, each usable. WebP deferred. GIF may follow the release. |
| A flashing export harms someone. | The limit is on by default, property-tested, applied to the whole output as a loop, and intense mode is never silent. |
