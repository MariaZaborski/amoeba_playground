# Foundations and Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** By Friday 2026-12-11, a public page where a dropped still image becomes an animated impact loop ("punch" preset, two sliders, draggable center) that exports as a silent MP4 or as a ZIP of PNG frames, with the timeline defined and property-tested in Haskell.

**Architecture:** Two halves meet at `contract/`: JSON presets and a request go in, per-frame parameters come out. Haskell (`hs/`) is the definition and is tested natively. The web app (`web/`) calls the same function through one async interface that is backed by Haskell compiled to WebAssembly when the build exists, and by a TypeScript stand-in otherwise. One WebGL2 fragment shader draws each frame from those parameters; Mediabunny encodes the loop to MP4.

**Tech Stack:** pnpm, Vite, TypeScript, Svelte 5, Vitest, Mediabunny, WebGL2 · GHC 9.14, cabal, aeson, hspec, QuickCheck · GHC wasm backend (`ghc-wasm-meta`) · GitHub Actions · Cloudflare Pages.

**Spec:** `docs/superpowers/specs/2026-12-03-suite-roadmap-and-impact-frames-design.md`. This plan covers its milestone 0 and the Demo checkpoint (section 8.7). Checkpoints 1a, 1b and 1c each get their own plan after the demo.

## Who runs what

Two people, each with their own Claude session and machine. **W** owns `web/` (Linux). **H** owns `hs/` (Windows 10). Every task names its owner. A task's branch is `<initials>/<topic>`, it lands by PR into `main`, and the other person reviews. Never commit to `main`.

| Day | W | H |
|---|---|---|
| Fri 12-04 | Tasks 1, 2, 3 | Task 4 |
| Mon 12-07 | Task 5 (wasm proof) | Tasks 6, 7 |
| Tue 12-08 | Task 5 ends today; Task 10 | Task 8 |
| Wed 12-09 | Tasks 11, 12 | Task 9 |
| Thu 12-10 | Tasks 13, 14, 15 | Review; preset tuning with W |
| Fri 12-11 | Task 16, together | Task 16, together |

Tasks 1 to 3 unblock everything and come first. After that the two columns do not depend on each other until Task 15.

## Global Constraints

- Client-side only. No server, no accounts, no network call that carries image data. No analytics script.
- No AI features of any kind.
- Stills accepted: PNG, JPEG, WebP. Alpha is preserved on input.
- At most 3 flashes in any one-second window by default, with the output treated as repeating forever. Only `intense: true` may exceed it.
- Every random value comes from `hash32(seed, a, b, c)` in section "Contract v1". Same request, same result, on every machine.
- Shaders only draw. Per-frame numbers come from the timeline call.
- Haskell is pure. Input and output exist only in `hs/app/` and `hs/wasm/`.
- On the wasm target `Int` is 32-bit. Times are `Int64` in Haskell and integers in JSON.
- Times are microseconds everywhere.
- Dependencies allowed by this plan, and no others without asking: `vite`, `typescript`, `svelte`, `@sveltejs/vite-plugin-svelte`, `svelte-check`, `vitest`, `mediabunny`, `@bjorn3/browser_wasi_shim` (only if Task 5 shows it is needed) · `aeson`, `hspec`, `QuickCheck`, and GHC boot packages (`base`, `bytestring`, `text`, `containers`, `directory`, `filepath`).
- Commits: English, imperative, prefixed `hs:`, `web:`, `docs:` or `ci:`. End each message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Before calling a task done: run the build, typecheck and tests for what it touched, and remove debug logs.
- The demo ships on 2026-12-11 with or without wasm.
- UI and copy follow the "UI & Copy Rules" section of `CLAUDE.md`: no Inter or Roboto, no default Tailwind palette, no purple or blue gradients, glassmorphism, heavy drop shadows or icons in colored rounded boxes, no centered hero over a three-card grid, no 01/02/03 feature numbering or uppercase tracked monospace eyebrow tags. Copy is direct and concrete, and never uses "unlock", "elevate", "seamless", "robust", "supercharge" or "delve".

## Where this plan pins or narrows the spec

- **Field names.** The spec left exact names open. They are fixed in "Contract v1" below. The impact's line center is `center`. The request gains `duration` and keeps `loops`.
- **Preset format v1 is deliberately small.** It exists so both halves can start on day one. H is free to design the timeline language as Haskell types and functions however she likes, as long as this JSON parses and evaluates as written. A richer format is a 1a topic.
- **No web worker yet.** The timeline call is async from the start, but for the demo it runs on the main thread. The worker arrives with the export module in 1c.
- **One shader, not a pass chain.** The demo renderer is tool-specific. The shared pipeline is extracted in 1a when a second pass exists.
- **Transparent images are shown on white.** Backgrounds are 1a.

## Review Focus

Inputs the spec implies and a person will hit, each pinned by a test in the task named:

1. **A very large or odd-sized image** (8000×6000, or 501×333). Expected: scaled so the longer side is at most 1920 and both sides are even, never a crash or a failed encode. Test in Task 11 (`fitWithin`).
2. **A file that is not a supported still** (a PDF, a video, a HEIC photo). Expected: a visible message and no change to the current image. Test in Task 11 (`acceptStill`) and checked by hand in Task 12.
3. **A browser that cannot encode H.264** (Firefox on Android). Expected: the MP4 button explains why and offers the PNG frames instead, nothing throws. Tests in Task 13 (`exportMp4` returns `unsupported`) and Task 14 (frames need no WebCodecs).
4. **A loop shorter than one second, down to a single frame.** Expected: the flash rule still holds once the loop repeats. Test in Task 8 (generator includes one-frame and sub-second requests).
5. **Malformed or out-of-range input at the boundary** (broken JSON, fractional times, unknown preset). Expected: an error value with a code and a path, never an exception. Tests in Tasks 6, 9 and 10.

---

## Contract v1

This section is the content of `contract/README.md` (Task 1). Both implementations follow it. Where it is silent, Haskell decides and this text is updated in the same PR.

### Call

```
evaluate(presets, request) -> result
```

`presets` is a JSON array of presets. `request` and `result` are JSON objects.

### Request

```json
{
  "version": 1,
  "frameTimes": [0, 41667, 83333],
  "duration": 2000000,
  "loops": true,
  "seed": 20261203,
  "intense": false,
  "impacts": [
    { "at": 0, "preset": "punch", "sliders": { "intensity": 0.8, "length": 0.5 }, "center": [0.5, 0.5] }
  ]
}
```

Validation, checked in this order; the first failure is reported:

| Field | Rule | Error code | Path |
|---|---|---|---|
| whole text | parses as JSON with the right types | `badJson` | `""` |
| `version` | equals 1 | `badVersion` | `version` |
| `frameTimes` | 1 to 1200 integers, first is 0, strictly increasing | `badValue` | `frameTimes` or `frameTimes[i]` |
| `duration` | integer, greater than the last frame time, at most 20000000 | `badValue` | `duration` |
| `seed` | integer, 0 to 4294967295 | `badValue` | `seed` |
| `impacts` | at most 64 | `badValue` | `impacts` |
| `impacts[k].at` | integer, 0 to the last frame time | `badValue` | `impacts[k].at` |
| `impacts[k].preset` | id of a given preset | `unknownPreset` | `impacts[k].preset` |
| `impacts[k].sliders.intensity`, `.length` | number, 0 to 1 | `badValue` | `impacts[k].sliders.intensity` |
| `impacts[k].center` | two numbers, each 0 to 1 | `badValue` | `impacts[k].center` |

Unknown extra fields are ignored.

### Preset

```json
{
  "id": "punch",
  "spanUs": { "min": 400000, "max": 1600000 },
  "flashes": [ { "frame": 0, "style": "invert" }, { "frame": 2, "style": "highContrast" } ],
  "lines": { "kind": "focus", "amount": { "keys": [[0, 1], [0.7, 1], [1, 0]], "ease": "linear" }, "spinTurns": 0.05 },
  "shake": { "amount": { "keys": [[0, 1], [0.5, 0]], "ease": "outCubic" }, "amplitude": 0.03 },
  "zoom":  { "amount": { "keys": [[0, 1], [1, 0]], "ease": "outCubic" }, "max": 0.15 }
}
```

A **curve** has one or more keys `[u, v]` with `u` strictly increasing in 0..1 and `v` in 0..1. Its value at `u`:

- before the first key: the first `v`; at or after the last key: the last `v`;
- between keys `(u0, v0)` and `(u1, v1)`: `p = (u - u0) / (u1 - u0)`, value `v0 + (v1 - v0) * ease(p)`.

Eases: `linear` is `p`; `outQuad` is `1 - (1-p)*(1-p)`; `outCubic` is `1 - (1-p)*(1-p)*(1-p)`. Only `+ - * /` are used, so both runtimes produce the same doubles.

### Evaluation

Let `n` be the number of frames, `t[i]` the frame times, `D` the duration.

For impact `k` with preset `p`, intensity `I`, length `L`:

- Span `S = p.spanUs.min + (p.spanUs.max - p.spanUs.min) * L`.
- For frame `i`: `dt = (t[i] - at) mod D` (never negative) when `loops`, else `t[i] - at`. The impact is **active** on frame `i` when `0 <= dt < S`. Then `u = dt / S`.
- When active:
  - lines candidate: kind `p.lines.kind`, center the impact's `center`, amount `curve(p.lines.amount, u) * I`, phase `p.lines.spinTurns * u`, seed `hash32(seed, k, i div 2, 0)`;
  - shake contribution: `x = p.shake.amplitude * curve(p.shake.amount, u) * I * signed(hash32(seed, k, i, 1))`, and `y` the same with channel 2;
  - zoom factor: `1 + p.zoom.max * curve(p.zoom.amount, u) * I`.
- Flashes, only when `I > 0`: the anchor frame `A` is the smallest `i` with `t[i] >= at`. For each flash entry in order, `j = A + frame`; when `loops`, `j = j mod n`; otherwise skip it if `j >= n`. Frame `j` takes that style and owner `k`, unless a flash already claimed it.

Combining impacts, processed in list order:

- **lines:** the candidate with the greatest amount; on a tie, the lowest `k`. With no candidate, or amount 0: `{ "kind": "none", "center": [0.5, 0.5], "amount": 0, "phase": 0, "seed": 0 }`.
- **shake:** the sum of contributions; `[0, 0]` with none.
- **zoom:** the product of factors; `1` with none.
- **flash:** first claim wins; `none` otherwise.

### Flash limit

Skipped entirely when `intense` is true.

- A **run** is a maximal stretch of consecutive frames with the same style other than `none`, taken around the loop (the last frame is followed by frame 0). Its **onset** is the time of its first frame. A run that covers every frame has no onset and is always kept.
- `violates(onsets)`: for every onset `o` take `o`, `o + D`, `o + 2D` and `o + 3D`, sort all of them, and report true if any four consecutive values `o[j] .. o[j+3]` satisfy `o[j+3] - o[j] < 1000000`.
- Visit runs in order of onset time. Keep a run if `violates(kept onsets + this onset)` is false. Otherwise set every frame of the run to `none` and add the owners of those frames to `limited`.

### Result

```json
{ "ok": true, "version": 1,
  "frames": [ { "flash": "none",
                "lines": { "kind": "focus", "center": [0.5, 0.5], "amount": 0.8, "phase": 0, "seed": 2274029318 },
                "shake": [0.0014, -0.0022], "zoom": 1.12 } ],
  "limited": [ { "impact": 2, "reason": "flashLimit" } ] }
```

or

```json
{ "ok": false, "error": { "code": "badVersion", "path": "version", "message": "expected version 1" } }
```

`frames` has exactly one entry per frame time. `limited` is sorted by impact with no repeats. `message` is for people; tests compare `code` and `path` only.

### hash32

All arithmetic is on unsigned 32-bit integers and wraps.

```
mix(h, x):   h = (h XOR x) * 0x9E3779B1;   return h XOR (h >> 15)
hash32(seed, a, b, c):
  h = 0x811C9DC5
  h = mix(h, seed); h = mix(h, a); h = mix(h, b); h = mix(h, c)
  h = h XOR (h >> 16);  h = h * 0x85EBCA6B
  h = h XOR (h >> 13);  h = h * 0xC2B2AE35
  h = h XOR (h >> 16)
  return h
unit(h)   = h / 4294967296          (0 <= unit < 1)
signed(h) = unit(h) * 2 - 1         (-1 <= signed < 1)
```

Test vectors (`contract/hash-vectors.json`):

| seed | a | b | c | hash32 |
|---|---|---|---|---|
| 0 | 0 | 0 | 0 | 3599524521 |
| 1 | 2 | 3 | 4 | 707525087 |
| 20261203 | 0 | 0 | 0 | 2274029318 |
| 20261203 | 0 | 5 | 1 | 1944284211 |
| 20261203 | 0 | 5 | 2 | 3444227619 |
| 4294967295 | 63 | 1199 | 2 | 1896982189 |

### Golden files

`contract/examples/NAME.request.json` is written by hand. `contract/examples/NAME.result.json` is written by the Haskell `golden` command and never by hand. Both test suites load every pair. Integers and strings must match exactly; other numbers within `1e-9`.

---

## File map

```
contract/
  README.md                       Contract v1 (the section above)
  hash-vectors.json               the six vectors
  presets/punch.json
  examples/*.request.json         by hand
  examples/*.result.json          by `golden write`
docs/
  decisions.md                    decision log
  mvp-scope.md                    scope, English
  setup-wasm.md                   how to build the wasm (from Task 5)
.claude/rules/haskell.md, web.md  moved from the repo root
.github/workflows/ci.yml
hs/
  amoeba.cabal, cabal.project
  src/Amoeba/Hash.hs              hash32, unit, signed
  src/Amoeba/Contract.hs          types and JSON instances
  src/Amoeba/Contract/Validate.hs parsePresets, parseRequest
  src/Amoeba/Timeline/Curve.hs    evalCurve
  src/Amoeba/Timeline/Eval.hs     evaluateRaw
  src/Amoeba/Timeline/Flash.hs    limitFlashes, maxFlashesPerSecond
  src/Amoeba/Timeline.hs          evaluate
  src/Amoeba/Api.hs               evaluateJson
  app/golden/Main.hs              golden write | check
  wasm/Core.hs                    JS export wrapper (Task 15)
  build-wasm.sh                   (Task 15)
  test/Spec.hs + one *Spec.hs per module
web/
  package.json, vite.config.ts, tsconfig.json, svelte.config.js
  index.html, impact/index.html
  public/_headers                 security headers for Cloudflare Pages
  src/home/main.ts, Home.svelte
  src/core/contract.ts            TypeScript types of Contract v1
  src/core/hash.ts                hash32, unit, signed
  src/core/timeline/standin.ts    evaluateStandin   // TODO(hs-port)
  src/core/timeline/wasm.ts       loadWasmTimeline (Task 15)
  src/core/timeline/index.ts      createTimelineClient
  src/core/still.ts               acceptStill, fitWithin, decodeStill, fileFromEvent
  src/core/loop.ts                loopFrameTimes, frameIndexAt
  src/core/export/mp4.ts          exportMp4
  src/core/export/zip.ts          crc32, zipStore   // TODO(hs-port)
  src/core/export/frames.ts       exportFrames, frameFileName
  src/core/i18n/index.ts, en.json t()
  src/tools/impact/main.ts, Impact.svelte
  src/tools/impact/renderer.ts    createRenderer
  src/tools/impact/impact.frag    the fragment shader
  src/wasm-out/                   build output, gitignored
spike/wasm-proof/                 throwaway (Task 5), deleted in Task 15
```

---

### Task 1: Contract v1 files (W)

Everything else reads these. H reviews the PR; that review is the gate.

**Files:**
- Create: `contract/README.md`, `contract/hash-vectors.json`, `contract/presets/punch.json`
- Create: `contract/examples/still-punch.request.json`, `no-impacts.request.json`, `limit-crowded.request.json`, `intense-crowded.request.json`, `bad-version.request.json`, `bad-times.request.json`

**Interfaces:**
- Produces: the contract text, the preset, the vectors and the example requests that Tasks 6 to 10 test against.

- [ ] **Step 1: Write `contract/README.md`** with the full "Contract v1" section of this plan, unchanged.

- [ ] **Step 2: Write `contract/hash-vectors.json`** as an array of `{ "seed", "a", "b", "c", "hash" }` objects holding the six rows of the vector table.

- [ ] **Step 3: Write `contract/presets/punch.json`** exactly as the Preset example in the contract.

- [ ] **Step 4: Write the example requests.** Frame times at 24 fps are `round(i * 1000000 / 24)`, so they start `0, 41667, 83333, 125000, 166667, 208333, 250000`.

| File | Content |
|---|---|
| `still-punch` | 48 frames at 24 fps, `duration` 2000000, `loops` true, `seed` 20261203, `intense` false, one impact: `at` 0, `punch`, intensity 0.8, length 0.5, center `[0.5, 0.5]` |
| `no-impacts` | as `still-punch` with `impacts: []` |
| `limit-crowded` | 24 frames at 24 fps, `duration` 1000000, `loops` true, `seed` 7, `intense` false, four `punch` impacts at `0`, `208333`, `416667`, `625000`, each intensity 1, length 0, center `[0.5, 0.5]` |
| `intense-crowded` | as `limit-crowded` with `intense` true |
| `bad-version` | as `no-impacts` with `version` 2 |
| `bad-times` | as `no-impacts` with the second frame time `41666.5` |

- [ ] **Step 5: Verify every file parses**

Run: `for f in contract/*.json contract/presets/*.json contract/examples/*.json; do node -e "JSON.parse(require('fs').readFileSync('$f','utf8'))" || echo "BAD $f"; done`
Expected: no output.

- [ ] **Step 6: Commit and open the PR**

```bash
git checkout -b <initials>/contract-v1
git add contract
git commit -m "docs: add contract v1, punch preset and example requests"
```

### Task 2: Repo housekeeping (W)

**Files:**
- Create: `docs/decisions.md`, `docs/mvp-scope.md`
- Move: `haskell.md` → `.claude/rules/haskell.md`, `web.md` → `.claude/rules/web.md`
- Modify: `README.md`, `CLAUDE.md`, `.gitignore`

- [ ] **Step 1: Write `docs/decisions.md`.** One table: date, decision, reason. Copy the rows of the spec's section 9, each dated 2026-12-03.

- [ ] **Step 2: Move the rule files** with `git mv`. Their content is unchanged.

- [ ] **Step 3: Rewrite `README.md` as UTF-8** (it is UTF-16 today). Content: the title `# amoeba_playground` and one line, "Browser-based micro-tools for artists. See `CLAUDE.md` and `docs/`."

- [ ] **Step 4: Edit `CLAUDE.md`.**
  - Input rule becomes: "PNG, JPEG and WebP via drag-and-drop, paste (Ctrl+V), file picker and Android share target. Always preserve alpha. Impact Frames also accepts short clips: MP4, MOV, WebM and GIF."
  - "Boundary types live in one place (path TBD)" becomes "Boundary types live in `contract/`".
  - Under `## Commands` add: `pnpm -C web dev`, `pnpm -C web check`, `pnpm -C web test`, `pnpm -C web build`, `cd hs && cabal test`, `cd hs && cabal run golden -- check ../contract`, `hs/build-wasm.sh` (Linux only).

- [ ] **Step 5: Add to `.gitignore`:** `node_modules/`, `web/dist/`, `web/src/wasm-out/`, `hs/dist-newstyle/`.

- [ ] **Step 6: Write `docs/mvp-scope.md`.** An English Markdown version of the MVP document (v2), keeping its structure: overview, shared core, the six tools, competitors. Update tool 1 for the decisions in `docs/decisions.md`: clips as input, markers with presets, original sound kept, animated WebP moved to Tachie. The source PDF is attached in W's planning session; in any other session, attach `mvp.pdf` first. This step must not delay the demo; it may land as its own PR any day this week.

- [ ] **Step 7: Verify**

Run: `file README.md && ls .claude/rules && test ! -e haskell.md && test ! -e web.md && echo ok`
Expected: `README.md: ... UTF-8` or `ASCII text`, both rule files listed, `ok`.

- [ ] **Step 8: Commit and open the PR.** Say in the PR description that `CLAUDE.md` changed.

```bash
git checkout -b <initials>/housekeeping
git add -A
git commit -m "docs: add decision log, move rule files, update CLAUDE.md for clips and contract path"
```

### Task 3: Web scaffold, CI and a live placeholder (W)

**Files:**
- Create: `web/` scaffold (see file map), `web/public/_headers`, `.github/workflows/ci.yml`
- Test: `web/src/core/i18n/i18n.test.ts`

**Interfaces:**
- Produces: `t(key: string): string` from `web/src/core/i18n/index.ts`; the scripts `dev`, `check`, `test`, `build` in `web/package.json`; a deployed site.

**Steps a person must do (not Claude):** create the Cloudflare account; create an API token with the "Cloudflare Pages: Edit" permission; create a Pages project (Direct Upload) and choose its name, which becomes the public address `NAME.pages.dev`; in the GitHub repo settings add the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and the variable `CF_PAGES_PROJECT`. Adding secrets needs the repo owner. Never paste the token into a file or a chat.

- [ ] **Step 1: Scaffold.** `pnpm create vite web --template svelte-ts`, then add `vitest`. Make it two pages: `web/index.html` loads `src/home/main.ts`; `web/impact/index.html` loads `src/tools/impact/main.ts`. In `vite.config.ts` set `build.rollupOptions.input` to both HTML files. Scripts: `"dev": "vite"`, `"check": "svelte-check --tsconfig ./tsconfig.json"`, `"test": "vitest run"`, `"build": "vite build"`. Delete the template's demo component, counter and assets.

- [ ] **Step 2: Write the failing test** `web/src/core/i18n/i18n.test.ts`

```ts
import { expect, test } from 'vitest';
import { t } from './index';

test('returns the English text for a known key', () => {
  expect(t('home.title')).toBe('Amoeba Playground');
});
test('returns the key itself for an unknown key', () => {
  expect(t('nope.missing')).toBe('nope.missing');
});
```

- [ ] **Step 3: Run it.** `pnpm -C web test` — expected: FAIL, cannot find `./index`.

- [ ] **Step 4: Implement `t(key: string): string`** in `web/src/core/i18n/index.ts`, reading `web/src/core/i18n/en.json` (a flat object of dotted keys). No locale switching yet.

- [ ] **Step 5: Write the placeholder pages.** `Home.svelte`: the title from `t('home.title')`, one line from `t('home.tagline')` ("Small tools for artists. Your art stays on your device. No AI."), and a link to `/impact/`. `Impact.svelte`: the text from `t('impact.comingSoon')`. All visible text goes through `t`.

- [ ] **Step 6: Write `web/public/_headers`**

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
```

- [ ] **Step 7: Write `.github/workflows/ci.yml`.** Triggers: `pull_request`, and `push` to `main`.
  - Job `web`: checkout, pnpm setup, Node 22, `pnpm -C web install --frozen-lockfile`, then `check`, `test`, `build`. Upload `web/dist` as artifact `site`.
  - Job `deploy`: only on `push` to `main`; `needs: [web]`; downloads `site`; runs `cloudflare/wrangler-action@v3` with `apiToken: ${{ secrets.CLOUDFLARE_API_TOKEN }}`, `accountId: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}`, `command: pages deploy web/dist --project-name=${{ vars.CF_PAGES_PROJECT }} --branch=main`.

- [ ] **Step 8: Verify locally.** `pnpm -C web check && pnpm -C web test && pnpm -C web build` — expected: 0 errors, 2 tests pass, `web/dist/index.html` and `web/dist/impact/index.html` exist.

- [ ] **Step 9: Commit, open the PR, merge after review.**

```bash
git checkout -b <initials>/web-scaffold
git add web .github
git commit -m "web: scaffold Vite and Svelte app with CI and Cloudflare Pages deploy"
```

- [ ] **Step 10: Verify the site is live.** After the merge, open `https://NAME.pages.dev/` and `/impact/`. Expected: both pages render; the browser console shows no Content-Security-Policy errors; the Network tab shows requests to this address only.

### Task 4: Haskell scaffold and hash32 (H)

**Files:**
- Create: `hs/cabal.project`, `hs/amoeba.cabal`, `hs/src/Amoeba/Hash.hs`, `hs/test/Spec.hs`, `hs/test/HashSpec.hs`
- Modify: `.github/workflows/ci.yml` (add job `hs-native`)

**Interfaces:**
- Consumes: `contract/hash-vectors.json` (Task 1).
- Produces: `hash32 :: Word32 -> Word32 -> Word32 -> Word32 -> Word32`, `unit :: Word32 -> Double`, `signed :: Word32 -> Double` from `Amoeba.Hash`.

- [ ] **Step 1: Install native Haskell on Windows.** Follow https://www.haskell.org/ghcup/ (the PowerShell command shown there). Then install the newest GHC 9.14 patch release `ghcup list` offers and set it as default. Verify: `ghc --version` prints 9.14.x and `cabal --version` prints a version.

- [ ] **Step 2: Write `hs/amoeba.cabal`.** `cabal-version: 3.0`, package `amoeba`, `default-language: GHC2021`, `ghc-options: -Wall`. A library (`hs-source-dirs: src`, depends on `base`, `aeson`, `bytestring`, `text`, `containers`) and a test suite `spec` (`type: exitcode-stdio-1.0`, `hs-source-dirs: test`, `main-is: Spec.hs`, depends on the library, `hspec`, `QuickCheck`, `aeson`, `bytestring`, `text`, `directory`, `filepath`). `hs/cabal.project` contains `packages: .`

- [ ] **Step 3: Write the failing test** `hs/test/HashSpec.hs`, and `hs/test/Spec.hs` whose `main` runs `hspec` over each `*Spec.spec` by hand (no discovery tool).

```haskell
spec :: Spec
spec = describe "hash32" $ do
  it "matches every vector in contract/hash-vectors.json" $ do
    vectors <- loadVectors "../contract/hash-vectors.json"   -- [(seed, a, b, c, expected)]
    length vectors `shouldBe` 6
    forM_ vectors $ \(s, a, b, c, expected) -> hash32 s a b c `shouldBe` expected
  it "unit is in [0, 1) and signed is in [-1, 1)" $ property $ \h ->
    let u = unit h; s = signed h in u >= 0 && u < 1 && s >= -1 && s < 1
  it "unit of the 20261203/0/5/1 vector is 0.45268894429318607" $
    unit 1944284211 `shouldBe` 0.45268894429318607
```

- [ ] **Step 4: Run it.** `cd hs && cabal test` — expected: FAIL, `Amoeba.Hash` not found.

- [ ] **Step 5: Implement `Amoeba.Hash`** following "hash32" in the contract. `Word32` arithmetic already wraps.

- [ ] **Step 6: Run it.** `cd hs && cabal test` — expected: 3 examples, 0 failures.

- [ ] **Step 7: Add CI job `hs-native`** to the workflow file from Task 3 (wait for that PR to merge first, to avoid two people creating the same file). `runs-on: ubuntu-latest`; checkout; `haskell-actions/setup@v2` with `ghc-version: '9.14'`; `cd hs && cabal update && cabal test`.

- [ ] **Step 8: Commit and open the PR.**

```bash
git checkout -b <initials>/hs-scaffold
git add hs .github
git commit -m "hs: scaffold cabal project and add hash32 with contract vectors"
```

### Task 5: wasm proof (W) — time box ends Tuesday 2026-12-08

A throwaway spike that answers one question: can a Haskell function that uses `aeson` be compiled to wasm on W's machine and called from a Vite page? It lives in `spike/wasm-proof/` and touches nothing in `hs/` or `web/`.

**Files:**
- Create: `spike/wasm-proof/` (throwaway), `docs/setup-wasm.md`
- Modify: `docs/decisions.md`

**Interfaces:**
- Produces: `docs/setup-wasm.md` (exact, repeatable steps) and a logged go or no-go. Task 15 follows that document.

- [ ] **Step 1: Install the toolchain.** Needs `curl`, `jq`, `unzip`, `zstd`.

```bash
curl https://gitlab.haskell.org/haskell-wasm/ghc-wasm-meta/-/raw/master/bootstrap.sh | sh
source ~/.ghc-wasm/env
wasm32-wasi-ghc --version
```
Expected: a GHC 9.14 version line. Record the `ghc-wasm-meta` commit that was installed. Build with the installer's own `wasm32-wasi-cabal`; its README warns that cabal 3.16 has a fatal regression for this target.

Also install native GHC 9.14 with ghcup on this machine. W needs it to run `cabal run golden -- write ../contract` after tuning a preset, since every preset change must come with new golden files.

- [ ] **Step 2: Write the Haskell side.** One module in a small cabal package that depends on `base`, `aeson`, `bytestring`, `text`. It exports one function to JavaScript, synchronously, taking two JS strings and returning one: it decodes the second argument as JSON with `aeson` and returns `{"ok":true,"echo":<that value>,"presetsLength":<length of the first string>}`, or `{"ok":false}` if decoding fails. Starting points from the GHC user guide (wasm chapter):

```haskell
foreign export javascript "evaluate sync"
  evaluateJs :: JSString -> JSString -> IO JSString
```
Build flags: `-no-hs-main -optl-mexec-model=reactor -optl-Wl,--export=evaluate`. `JSString` and its conversions to and from `String` come from `GHC.Wasm.Prim`.

- [ ] **Step 3: Build and post-link.**

```bash
wasm32-wasi-cabal build
"$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i <built .wasm> -o proof.jsffi.js
```
Expected: a `.wasm` file and `proof.jsffi.js`.

- [ ] **Step 4: Call it from a page.** A bare Vite page in the spike folder that instantiates the module the way the user guide shows (the `ghc_wasm_jsffi` import from the post-link file, a WASI implementation for `wasi_snapshot_preview1`, then one `initialize` call) and writes the result of `evaluate("[]", '{"a":1}')` into the page.

Expected in Chrome, Firefox and (if a device is at hand) Safari: `{"ok":true,"echo":{"a":1},"presetsLength":2}`.

- [ ] **Step 5: Write `docs/setup-wasm.md`.** The install command, the pinned commit, the exact build and post-link commands that worked, the exact JavaScript that instantiates the module, the WASI shim used and its version, the size of the `.wasm`, and anything that went wrong on the way.

- [ ] **Step 6: Log the outcome** in `docs/decisions.md`: either "wasm proof passed on 2026-12-0x; core module will be wired in for the demo" or "wasm proof not finished by 2026-12-08; the demo ships on the stand-in", with one line of reason.

- [ ] **Step 7: Commit and open the PR.** If the time box ran out, commit what exists, including the partial notes.

```bash
git checkout -b <initials>/wasm-proof
git add spike docs
git commit -m "docs: record wasm proof result and setup steps"
```

### Task 6: Contract types and validation (H)

**Files:**
- Create: `hs/src/Amoeba/Contract.hs`, `hs/src/Amoeba/Contract/Validate.hs`
- Test: `hs/test/ContractSpec.hs`

**Interfaces:**
- Consumes: `contract/presets/punch.json`, `contract/examples/*.request.json`.
- Produces, from `Amoeba.Contract`. The names below are fixed because other tasks' tests use them. Record fields and everything internal are H's to choose; tests reach fields through small helpers in the spec files.
  - `data FlashStyle = FlashNone | FlashInvert | FlashHighContrast` (JSON `none`, `invert`, `highContrast`)
  - `data Ease = Linear | OutQuad | OutCubic`
  - `Curve`, with the constructor function `curve :: [(Double, Double)] -> Ease -> Curve`
  - `Preset`, `Impact`, `Request`, `LinesParams`, `FrameParams`
  - `data ErrorCode = BadJson | BadVersion | BadValue | UnknownPreset` (JSON `badJson`, `badVersion`, `badValue`, `unknownPreset`)
  - `ContractError` (code, path, message)
  - `Result` with two cases: frames plus limited impact indices, or a `ContractError`
  - `ToJSON` for `Result` producing the Result shapes in the contract
- Produces, from `Amoeba.Contract.Validate`:
  - `parsePresets :: ByteString -> Either ContractError [Preset]` (lazy `ByteString`, a JSON array)
  - `parseRequest :: [Preset] -> ByteString -> Either ContractError Request`
  - `errorCodeText :: ErrorCode -> Text` and accessors `errCode`, `errPath` on `ContractError`

- [ ] **Step 1: Write the failing tests** `hs/test/ContractSpec.hs`

```haskell
spec :: Spec
spec = do
  describe "parsePresets" $
    it "reads punch.json" $ do
      Right [p] <- parsePresets . wrapInArray <$> BL.readFile "../contract/presets/punch.json"
      presetIdOf p `shouldBe` "punch"
  describe "parseRequest" $ do
    it "accepts still-punch" $ withPunch $ \ps -> do
      r <- parseRequest ps <$> BL.readFile "../contract/examples/still-punch.request.json"
      fmap frameCount r `shouldBe` Right 48
    it "rejects version 2 with badVersion at version" $
      "bad-version" `failsWith` (BadVersion, "version")
    it "rejects a fractional frame time with badJson" $
      "bad-times" `failsWith` (BadJson, "")
    it "rejects text that is not JSON with badJson" $ withPunch $ \ps ->
      codeAndPath (parseRequest ps "{nope") `shouldBe` Left (BadJson, "")
    it "rejects an unknown preset at impacts[0].preset" $
      editedStillPunch (setPreset "kick") `shouldFailWith` (UnknownPreset, "impacts[0].preset")
    it "rejects intensity 1.5 at impacts[0].sliders.intensity" $
      editedStillPunch (setIntensity 1.5) `shouldFailWith` (BadValue, "impacts[0].sliders.intensity")
    it "rejects frame times that do not increase at frameTimes[2]" $
      editedStillPunch (setFrameTimes [0, 41667, 41667]) `shouldFailWith` (BadValue, "frameTimes[2]")
    it "rejects a duration not beyond the last frame at duration" $
      editedStillPunch (setDuration 1958333) `shouldFailWith` (BadValue, "duration")
    it "rejects an empty frameTimes at frameTimes" $
      editedStillPunch (setFrameTimes []) `shouldFailWith` (BadValue, "frameTimes")
    it "rejects 65 impacts at impacts" $
      editedStillPunch (repeatImpact 65) `shouldFailWith` (BadValue, "impacts")
```
The helpers (`withPunch`, `failsWith`, `editedStillPunch`, the setters) are small test utilities that edit the decoded JSON `Value` before re-encoding it; write them in the spec file.

- [ ] **Step 2: Run.** `cd hs && cabal test` — expected: FAIL, modules not found.

- [ ] **Step 3: Implement the types and JSON instances** in `Amoeba.Contract`. Times and frame offsets are `Int64`; `seed` is `Word32`. A fractional number where an integer is required is a `badJson`.

- [ ] **Step 4: Implement `parsePresets` and `parseRequest`** in `Amoeba.Contract.Validate`, applying the validation table of the contract in its stated order and returning the first failure.

- [ ] **Step 5: Run.** `cd hs && cabal test` — expected: all ContractSpec examples pass.

- [ ] **Step 6: Commit.**

```bash
git add hs && git commit -m "hs: add contract types, JSON instances and request validation"
```

### Task 7: Curves and raw evaluation (H)

**Files:**
- Create: `hs/src/Amoeba/Timeline/Curve.hs`, `hs/src/Amoeba/Timeline/Eval.hs`
- Test: `hs/test/CurveSpec.hs`, `hs/test/EvalSpec.hs`, `hs/test/Gen.hs`

**Interfaces:**
- Consumes: Task 4 (`hash32`, `signed`), Task 6 (types).
- Produces:
  - `evalCurve :: Curve -> Double -> Double`
  - `data RawFrame` holding a `FrameParams` and the owner of its flash as `Maybe Int`
  - `evaluateRaw :: [Preset] -> Request -> [RawFrame]` (combined frames, before the flash limit; the request is already validated)
  - `Gen.hs`: `genPreset :: Gen Preset`, `genRequest :: [Preset] -> Gen Request`, used again in Task 8

- [ ] **Step 1: Write the failing curve tests**

```haskell
spec = describe "evalCurve" $ do
  let c = curve [(0, 1), (0.5, 0)] OutCubic
  it "is the first value at the first key"   $ evalCurve c 0    `shouldBe` 1
  it "eases between keys"                    $ evalCurve c 0.25 `shouldSatisfy` near 0.125
  it "holds the last value after the last key" $ evalCurve c 0.75 `shouldBe` 0
  it "is linear with linear ease" $
    evalCurve (curve [(0, 1), (0.7, 1), (1, 0)] Linear) 0.85 `shouldSatisfy` near 0.5
  it "holds the first value before the first key" $
    evalCurve (curve [(0.2, 0.3), (1, 1)] OutQuad) 0.1 `shouldBe` 0.3
  it "stays within 0..1 for any valid curve" $ property $
    forAll genCurve $ \cv -> forAll (choose (0, 1)) $ \u -> let v = evalCurve cv u in v >= 0 && v <= 1
```
`near x y = abs (x - y) < 1e-9`.

- [ ] **Step 2: Write the failing evaluation tests.** Generators in `Gen.hs`: 1 to 120 frames; gaps between frames 8000 to 100000; `duration` the last time plus one more gap; 0 to 12 impacts with `at` drawn from the frame times; intensity and length in 0..1; `loops` and `seed` arbitrary; `intense` false. `genPreset`: span min 100000 to 500000, max min to 2000000; 0 to 6 flashes with frame offsets 0 to 10; valid curves.

```haskell
spec = describe "evaluateRaw" $ do
  it "returns one frame per frame time" $ property $ forAllRequests $ \ps r ->
    length (evaluateRaw ps r) == length (frameTimesOf r)
  it "is neutral with no impacts" $ property $ forAllRequests $ \ps r ->
    all isNeutral (evaluateRaw ps (withoutImpacts r))
  it "is deterministic" $ property $ forAllRequests $ \ps r ->
    evaluateRaw ps r == evaluateRaw ps r
  it "does nothing for an impact with intensity 0" $ property $ forAllRequests $ \ps r ->
    all isNeutral (evaluateRaw ps (allIntensity 0 r))
  it "puts punch's flashes on frames 0 and 2 of still-punch" $ do
    frames <- rawOf "still-punch"
    map flashOf (take 4 frames) `shouldBe` [FlashInvert, FlashNone, FlashHighContrast, FlashNone]
  it "gives still-punch frame 0 lines amount 0.8, phase 0 and seed 2274029318" $ do
    f0 : _ <- rawOf "still-punch"
    (linesAmount f0, linesPhase f0, linesSeed f0) `shouldBe` (0.8, 0, 2274029318)
  it "gives still-punch frame 0 zoom 1.12" $ do
    f0 : _ <- rawOf "still-punch"
    zoomOf f0 `shouldSatisfy` near 1.12
  it "is neutral after the span ends (frame 30 of still-punch)" $ do
    frames <- rawOf "still-punch"
    isNeutral (frames !! 30) `shouldBe` True
```
`isNeutral`: flash none, lines kind none, shake `(0, 0)`, zoom 1. For `still-punch` the span is 1000000, so frames from index 24 on are outside it.

- [ ] **Step 3: Run.** Expected: FAIL, modules not found.

- [ ] **Step 4: Implement `evalCurve`** per "Preset" in the contract.

- [ ] **Step 5: Implement `evaluateRaw`** per "Evaluation" in the contract. Its internal shape (how a preset becomes events, how impacts are folded) is H's design.

- [ ] **Step 6: Run.** `cd hs && cabal test` — expected: all pass.

- [ ] **Step 7: Commit.**

```bash
git add hs && git commit -m "hs: add curve evaluation and raw timeline evaluation"
```

### Task 8: Flash limiter (H)

**Files:**
- Create: `hs/src/Amoeba/Timeline/Flash.hs`
- Test: `hs/test/FlashSpec.hs`

**Interfaces:**
- Consumes: Task 7 (`RawFrame`, `evaluateRaw`, `Gen`).
- Produces:
  - `limitFlashes :: [Int64] -> Int64 -> [RawFrame] -> ([FrameParams], [Int])` (frame times, duration, raw frames → final frames and the sorted, distinct limited impact indices)
  - `maxFlashesPerSecond :: [Int64] -> Int64 -> [FlashStyle] -> Int`, an independent checker written the slow, obvious way: find the onsets around the loop; repeat them for `ceiling (1000000 / D) + 1` periods; for each onset in the first period count the onsets in the half-open second that starts there; return the largest count.

- [ ] **Step 1: Write the failing tests.** `at24 n` is `n` frame times at 24 fps; `flashesAt` builds raw frames with single-frame inverted flashes at the given indices, owner equal to the position in the list.

```haskell
spec = do
  describe "maxFlashesPerSecond" $ do
    it "counts 4 for flashes at 0, 4, 8, 12 of a 1 s loop" $
      maxFlashesPerSecond (at24 24) 1000000 (stylesAt 24 [0, 4, 8, 12]) `shouldBe` 4
    it "counts 4 for 2 flashes in a 0.5 s loop" $
      maxFlashesPerSecond (at24 12) 500000 (stylesAt 12 [0, 6]) `shouldBe` 4
    it "counts 0 when every frame is inverted" $
      maxFlashesPerSecond (at24 24) 1000000 (replicate 24 FlashInvert) `shouldBe` 0
  describe "limitFlashes" $ do
    it "keeps 0, 4, 8 and clears 12 in a 1 s loop" $ do
      let (frames, limited) = limitFlashes (at24 24) 1000000 (flashesAt 24 [0, 4, 8, 12])
      flashIndices frames `shouldBe` [0, 4, 8]
      limited `shouldBe` [3]
    it "keeps only the first of 2 flashes in a 0.5 s loop" $ do
      let (frames, limited) = limitFlashes (at24 12) 500000 (flashesAt 12 [0, 6])
      flashIndices frames `shouldBe` [0]
      limited `shouldBe` [1]
    it "clears the only flash of a 0.25 s loop" $ do
      let (frames, limited) = limitFlashes (at24 6) 250000 (flashesAt 6 [0])
      flashIndices frames `shouldBe` []
      limited `shouldBe` [0]
    it "clears the flash of a two-frame loop of 16 ms" $
      flashIndices (fst (limitFlashes [0, 8000] 16000 (flashesAt 2 [0]))) `shouldBe` []
    it "keeps a one-frame loop that is always inverted, because it never changes" $ do
      let (frames, limited) = limitFlashes [0] 8000 (flashesAt 1 [0])
      (flashIndices frames, limited) `shouldBe` ([0], [])
    it "leaves 3 flashes in a 1 s loop alone" $
      snd (limitFlashes (at24 24) 1000000 (flashesAt 24 [0, 4, 8])) `shouldBe` []
    it "changes nothing but flash states" $ property $ forAllRequests $ \ps r ->
      let raw = evaluateRaw ps r
          (out, _) = limitFlashes (frameTimesOf r) (durationOf r) raw
      in map withoutFlash out == map (withoutFlash . paramsOf) raw
    it "never exceeds 3 flashes per second, for any preset and any request" $
      withMaxSuccess 2000 $ property $ forAllRequests $ \ps r ->
        let (out, _) = limitFlashes (frameTimesOf r) (durationOf r) (evaluateRaw ps r)
        in maxFlashesPerSecond (frameTimesOf r) (durationOf r) (map flashOf out) <= 3
```
`forAllRequests` draws 1 to 3 presets from `genPreset` and a request over them, so the last property covers presets nobody has written yet, one-frame loops and loops far shorter than a second.

- [ ] **Step 2: Run.** Expected: FAIL, module not found.

- [ ] **Step 3: Implement `maxFlashesPerSecond`** as described under Interfaces. Keep it independent of `limitFlashes`; it is the judge.

- [ ] **Step 4: Implement `limitFlashes`** per "Flash limit" in the contract.

- [ ] **Step 5: Run.** `cd hs && cabal test` — expected: all pass, the last property with 2000 cases.

- [ ] **Step 6: Commit and open the PR** for Tasks 6 to 8.

```bash
git add hs && git commit -m "hs: add flash limiter with the 3-per-second property"
```

### Task 9: evaluate, the JSON entry point and golden files (H)

**Files:**
- Create: `hs/src/Amoeba/Timeline.hs`, `hs/src/Amoeba/Api.hs`, `hs/app/golden/Main.hs`
- Create (generated): `contract/examples/*.result.json`
- Modify: `hs/amoeba.cabal` (executable `golden`), `.github/workflows/ci.yml`
- Test: `hs/test/ApiSpec.hs`

**Interfaces:**
- Consumes: Tasks 6 to 8.
- Produces:
  - `evaluate :: [Preset] -> Request -> Result` from `Amoeba.Timeline` (raw evaluation, then the limiter unless `intense`)
  - `evaluateJson :: ByteString -> ByteString -> ByteString` from `Amoeba.Api` (presets array text, request text → result text; total, never throws)
  - the command `cabal run golden -- write DIR` and `cabal run golden -- check DIR`, where `DIR` is the contract folder
  - `contract/examples/*.result.json` for Tasks 10 and 15

- [ ] **Step 1: Write the failing tests** `hs/test/ApiSpec.hs`

```haskell
spec = describe "evaluateJson" $ do
  it "returns ok with 48 frames for still-punch" $ do
    v <- resultOf "still-punch"
    (okOf v, framesLength v) `shouldBe` (True, 48)
  it "limits limit-crowded to 3 flashes per second and reports who was limited" $ do
    v <- resultOf "limit-crowded"
    maxFlashesOf v `shouldSatisfy` (<= 3)
    limitedOf v `shouldSatisfy` (not . null)
  it "does not limit intense-crowded" $ do
    v <- resultOf "intense-crowded"
    limitedOf v `shouldBe` []
    maxFlashesOf v `shouldSatisfy` (> 3)
  it "returns ok false with badVersion for bad-version" $ do
    v <- resultOf "bad-version"
    errorOf v `shouldBe` Just ("badVersion", "version")
  it "returns badJson for presets text that is not JSON" $
    errorOf (decodeValue (evaluateJson "nope" "{}")) `shouldBe` Just ("badJson", "")
  it "never throws on arbitrary bytes" $ property $ \a b ->
    BL.length (evaluateJson (BL.pack a) (BL.pack b)) > 0
```
Write `okOf`, `framesLength`, `limitedOf` and `errorOf` with plain `aeson` pattern matching; do not add a lens package. `maxFlashesOf` feeds the result's flash states to `maxFlashesPerSecond`.

- [ ] **Step 2: Run.** Expected: FAIL, modules not found.

- [ ] **Step 3: Implement `evaluate` and `evaluateJson`.**

- [ ] **Step 4: Implement the `golden` command.** It reads every `DIR/presets/*.json` (sorted by file name) as the preset list and every `DIR/examples/*.request.json`. `write` saves `evaluateJson` output as the matching `.result.json`. `check` recomputes each and exits 1, naming the files, if any decoded result differs from the saved one or a result file is missing.

- [ ] **Step 5: Run the tests.** `cd hs && cabal test` — expected: all pass.

- [ ] **Step 6: Write the golden files and check them.**

Run: `cd hs && cabal run golden -- write ../contract && cabal run golden -- check ../contract`
Expected: six `.result.json` files exist; `check` exits 0.

- [ ] **Step 7: Add to CI job `hs-native`:** `cabal run golden -- check ../contract` after `cabal test`.

- [ ] **Step 8: Commit and open the PR.** Say in the description that golden files were added.

```bash
git add hs contract .github
git commit -m "hs: add evaluate entry point, golden command and first golden files"
```

### Task 10: TypeScript contract, hash and stand-in (W)

**Files:**
- Create: `web/src/core/contract.ts`, `web/src/core/hash.ts`, `web/src/core/timeline/standin.ts`, `web/src/core/timeline/index.ts`
- Test: `web/src/core/hash.test.ts`, `web/src/core/timeline/standin.test.ts`, `web/src/core/timeline/golden.test.ts`

**Interfaces:**
- Consumes: `contract/` (Task 1); golden results when Task 9 has landed.
- Produces, from `contract.ts`:

```ts
export type FlashStyle = 'none' | 'invert' | 'highContrast';
export interface Curve { keys: [number, number][]; ease: 'linear' | 'outQuad' | 'outCubic' }
export interface Preset {
  id: string;
  spanUs: { min: number; max: number };
  flashes: { frame: number; style: 'invert' | 'highContrast' }[];
  lines: { kind: 'focus'; amount: Curve; spinTurns: number };
  shake: { amount: Curve; amplitude: number };
  zoom: { amount: Curve; max: number };
}
export interface Impact { at: number; preset: string; sliders: { intensity: number; length: number }; center: [number, number] }
export interface TimelineRequest { version: 1; frameTimes: number[]; duration: number; loops: boolean; seed: number; intense: boolean; impacts: Impact[] }
export interface LinesParams { kind: 'none' | 'focus'; center: [number, number]; amount: number; phase: number; seed: number }
export interface FrameParams { flash: FlashStyle; lines: LinesParams; shake: [number, number]; zoom: number }
export type ErrorCode = 'badJson' | 'badVersion' | 'badValue' | 'unknownPreset';
export type TimelineResult =
  | { ok: true; version: 1; frames: FrameParams[]; limited: { impact: number; reason: 'flashLimit' }[] }
  | { ok: false; error: { code: ErrorCode; path: string; message: string } };
export interface TimelineClient { evaluate(request: TimelineRequest): Promise<TimelineResult> }
```
- Produces: `hash32(seed: number, a: number, b: number, c: number): number`, `unit(h: number): number`, `signed(h: number): number` from `hash.ts`
- Produces: `evaluateStandin(presets: Preset[], request: unknown): TimelineResult` from `standin.ts`
- Produces: `createTimelineClient(presets: Preset[]): Promise<TimelineClient>` from `timeline/index.ts`. In this task it always returns the stand-in; Task 15 makes it prefer wasm.

- [ ] **Step 1: Write the failing hash test**

```ts
import vectors from '../../../contract/hash-vectors.json';
test('hash32 matches every contract vector', () => {
  expect(vectors).toHaveLength(6);
  for (const v of vectors) expect(hash32(v.seed, v.a, v.b, v.c)).toBe(v.hash);
});
test('unit of 1944284211 is 0.45268894429318607', () => {
  expect(unit(1944284211)).toBe(0.45268894429318607);
});
test('signed of 3444227619 is 0.6038434668444097', () => {
  expect(signed(3444227619)).toBe(0.6038434668444097);
});
```

- [ ] **Step 2: Run.** `pnpm -C web test` — expected: FAIL, `hash.ts` missing.

- [ ] **Step 3: Implement `hash.ts`** per "hash32" in the contract, with `Math.imul` and `>>> 0` to stay in unsigned 32 bits.

- [ ] **Step 4: Write the failing stand-in tests** `standin.test.ts`. `load(name)` reads `contract/examples/NAME.request.json`; `punch` is `contract/presets/punch.json`; `maxFlashesPerSecond(frameTimes, duration, styles)` is a test helper written the slow way (same definition as Task 8).

```ts
test('still-punch: 48 frames, flashes on frames 0 and 2 only', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  expect(r.ok && r.frames.length).toBe(48);
  expect(r.ok && r.frames.slice(0, 4).map(f => f.flash)).toEqual(['invert', 'none', 'highContrast', 'none']);
});
test('still-punch frame 0: lines 0.8, phase 0, seed 2274029318, zoom 1.12', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  const f = r.ok ? r.frames[0] : null;
  expect(f?.lines).toMatchObject({ kind: 'focus', amount: 0.8, phase: 0, seed: 2274029318 });
  expect(f?.zoom).toBeCloseTo(1.12, 9);
});
test('still-punch frame 30 is neutral', () => {
  const r = evaluateStandin([punch], load('still-punch'));
  expect(r.ok && r.frames[30]).toEqual({ flash: 'none', lines: { kind: 'none', center: [0.5, 0.5], amount: 0, phase: 0, seed: 0 }, shake: [0, 0], zoom: 1 });
});
test('limit-crowded is held to 3 flashes per second and reports limited impacts', () => {
  const req = load('limit-crowded');
  const r = evaluateStandin([punch], req);
  expect(r.ok && maxFlashesPerSecond(req.frameTimes, req.duration, r.frames.map(f => f.flash))).toBeLessThanOrEqual(3);
  expect(r.ok && r.limited.length).toBeGreaterThan(0);
});
test('intense-crowded is not limited', () => {
  const r = evaluateStandin([punch], load('intense-crowded'));
  expect(r.ok && r.limited).toEqual([]);
});
test.each([
  ['bad-version', 'badVersion', 'version'],
  ['bad-times', 'badJson', ''],
])('%s fails with %s at "%s"', (name, code, path) => {
  const r = evaluateStandin([punch], load(name));
  expect(!r.ok && [r.error.code, r.error.path]).toEqual([code, path]);
});
test('a non-object request fails with badJson and does not throw', () => {
  for (const bad of [null, 42, 'x', [], { version: 1 }]) {
    const r = evaluateStandin([punch], bad);
    expect(r.ok).toBe(false);
  }
});
test('500 generated requests never exceed 3 flashes per second', () => {
  for (let i = 0; i < 500; i++) {
    const req = generatedRequest(i);   // built from hash32(i, ...): 1..120 frames, gaps 8000..100000, 0..12 impacts
    const r = evaluateStandin([punch], req);
    expect(r.ok && maxFlashesPerSecond(req.frameTimes, req.duration, r.frames.map(f => f.flash))).toBeLessThanOrEqual(3);
  }
});
```

- [ ] **Step 5: Run.** Expected: FAIL, `standin.ts` missing.

- [ ] **Step 6: Implement `evaluateStandin`** per the contract: validation table, evaluation, combining, flash limit. First line of the file: `// TODO(hs-port): replaced by the Haskell core module; delete after the swap.`

- [ ] **Step 7: Write the golden test** `golden.test.ts`: for every `*.request.json` in `contract/examples`, if the matching `.result.json` exists, `evaluateStandin` must equal it (strings and integers exactly, other numbers within `1e-9` so that `-0` equals `0`, error cases by `code` and `path`); if it does not exist yet, register the case with `test.todo`.

- [ ] **Step 8: Implement `createTimelineClient`** returning `{ evaluate: async (r) => evaluateStandin(presets, r) }`.

- [ ] **Step 9: Run.** `pnpm -C web check && pnpm -C web test` — expected: all pass; golden cases pass, or are listed as todo if Task 9 has not merged.

- [ ] **Step 10: Commit and open the PR.**

```bash
git checkout -b <initials>/timeline-standin
git add web && git commit -m "web: add contract types, hash32 and timeline stand-in"
```

### Task 11: Still input, loop timing and the renderer (W)

**Files:**
- Create: `web/src/core/still.ts`, `web/src/core/loop.ts`, `web/src/tools/impact/renderer.ts`, `web/src/tools/impact/impact.frag`
- Test: `web/src/core/still.test.ts`, `web/src/core/loop.test.ts`

**Interfaces:**
- Consumes: `FrameParams` (Task 10).
- Produces, from `still.ts`:
  - `acceptStill(mimeType: string): boolean` — true for `image/png`, `image/jpeg`, `image/webp` only
  - `fitWithin(width: number, height: number, maxLong?: number): { width: number; height: number }` — default `maxLong` 1920; never enlarges; keeps the aspect ratio; both results even and at least 2
  - `fileFromEvent(e: DragEvent | ClipboardEvent | Event): File | null` — the first file of a drop, a paste or a file input
  - `decodeStill(file: File): Promise<ImageBitmap>` — decoded at the `fitWithin` size, alpha kept
- Produces, from `loop.ts`:
  - `LOOP_FPS = 24`, `LOOP_DURATION_US = 2_000_000`
  - `loopFrameTimes(fps?: number, durationUs?: number): number[]` — `round(i * 1e6 / fps)` for every `i` whose time is below the duration
  - `frameIndexAt(frameTimes: number[], tUs: number): number` — index of the last frame time `<= tUs`
- Produces, from `renderer.ts`:
  - `createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas): Renderer`
  - `interface Renderer { setImage(image: ImageBitmap): void; draw(frame: FrameParams): void; dispose(): void }`
  - `setImage` sizes the canvas to the bitmap. The WebGL2 context is created with `preserveDrawingBuffer: true` and `premultipliedAlpha: true`.

- [ ] **Step 1: Write the failing tests**

```ts
// still.test.ts
test.each([['image/png', true], ['image/jpeg', true], ['image/webp', true],
           ['image/gif', false], ['image/heic', false], ['video/mp4', false], ['application/pdf', false], ['', false]])
  ('acceptStill(%s) is %s', (type, ok) => expect(acceptStill(type)).toBe(ok));

test.each([
  [8000, 6000, { width: 1920, height: 1440 }],
  [6000, 8000, { width: 1440, height: 1920 }],
  [501, 333, { width: 500, height: 332 }],
  [1920, 1080, { width: 1920, height: 1080 }],
  [1, 1, { width: 2, height: 2 }],
  [4000, 3, { width: 1920, height: 2 }],
])('fitWithin(%i, %i)', (w, h, out) => expect(fitWithin(w, h)).toEqual(out));

// loop.test.ts
test('loopFrameTimes gives 48 frames starting 0, 41667, 83333, 125000', () => {
  const t = loopFrameTimes();
  expect(t).toHaveLength(48);
  expect(t.slice(0, 4)).toEqual([0, 41667, 83333, 125000]);
  expect(t.every(Number.isInteger)).toBe(true);
});
test.each([[0, 0], [41666, 0], [41667, 1], [1999999, 47]])
  ('frameIndexAt(%i) is %i', (tUs, i) => expect(frameIndexAt(loopFrameTimes(), tUs)).toBe(i));
```

- [ ] **Step 2: Run.** `pnpm -C web test` — expected: FAIL, modules missing.

- [ ] **Step 3: Implement `still.ts` and `loop.ts`.** `decodeStill` reads the natural size first, then decodes with `createImageBitmap` resize options so the full-size pixels of a huge image never reach a texture.

- [ ] **Step 4: Run.** Expected: all pass.

- [ ] **Step 5: Write `impact.frag` and `renderer.ts`.** One full-screen pass. Uniforms: `u_image`, `u_shake` (vec2), `u_zoom`, `u_flash` (0 none, 1 invert, 2 high contrast), `u_linesAmount`, `u_linesCenter` (vec2), `u_linesPhase`, `u_linesSeed` (uint). Order inside the shader:
  1. Sample the image at coordinates scaled about the center by `1 / u_zoom` and offset by `u_shake`. Composite it over white using its alpha.
  2. Focus lines when `u_linesAmount > 0`: split the angle around `u_linesCenter` (rotated by `u_linesPhase` turns) into wedges; give each wedge a pseudo-random width and inner radius from a hash of its index and `u_linesSeed`; draw black where the pixel is inside a wedge and beyond its inner radius. `u_linesAmount` moves the inner radius toward the center and thickens the wedges.
  3. Flash last, so lines flip with the picture: invert is `1 - rgb`; high contrast is a hard threshold of the luminance to pure black or white.

  The shader takes every per-frame number from uniforms. It computes no timing and no randomness of its own beyond hashing `u_linesSeed`.

- [ ] **Step 6: Check by eye.** Temporarily mount a canvas on the impact page, load any image, and call `draw` with: a neutral frame (the plain image on white), `zoom: 1.15`, `shake: [0.03, 0]`, `flash: 'invert'`, `flash: 'highContrast'`, and `lines.amount` 0.3 and 1.0 with two different seeds. Expected: each change is visible and matches its name; a transparent PNG shows on white; nothing is stretched. Remove the temporary code.

- [ ] **Step 7: Run everything.** `pnpm -C web check && pnpm -C web test` — expected: 0 errors, all pass.

- [ ] **Step 8: Commit.**

```bash
git checkout -b <initials>/impact-renderer
git add web && git commit -m "web: add still input helpers, loop timing and impact renderer"
```

### Task 12: The Impact Frames screen (W)

**Files:**
- Modify: `web/src/tools/impact/Impact.svelte`, `web/src/tools/impact/main.ts`, `web/src/core/i18n/en.json`
- Test: `web/src/tools/impact/project.test.ts`
- Create: `web/src/tools/impact/project.ts`

**Interfaces:**
- Consumes: `createTimelineClient`, `Preset`, `TimelineRequest` (Task 10); `fileFromEvent`, `acceptStill`, `decodeStill`, `loopFrameTimes`, `frameIndexAt`, `LOOP_DURATION_US`, `createRenderer` (Task 11); `t` (Task 3).
- Produces, from `project.ts`:
  - `interface DemoProject { intensity: number; length: number; center: [number, number] }`
  - `DEFAULT_PROJECT: DemoProject` = `{ intensity: 0.8, length: 0.5, center: [0.5, 0.5] }`
  - `DEMO_SEED = 20261203`
  - `requestFor(project: DemoProject): TimelineRequest` — version 1, `loopFrameTimes()`, `LOOP_DURATION_US`, `loops: true`, `DEMO_SEED`, `intense: false`, one `punch` impact at 0 with the project's values
  - `centerFromPointer(x: number, y: number, rect: { left: number; top: number; width: number; height: number }): [number, number]` — normalized and clamped to 0..1

- [ ] **Step 1: Write the failing tests**

```ts
test('requestFor(DEFAULT_PROJECT) equals the still-punch example', () => {
  expect(requestFor(DEFAULT_PROJECT)).toEqual(load('still-punch'));
});
test('requestFor carries slider and center changes', () => {
  const r = requestFor({ intensity: 0.3, length: 1, center: [0.2, 0.9] });
  expect(r.impacts[0]).toMatchObject({ sliders: { intensity: 0.3, length: 1 }, center: [0.2, 0.9] });
});
test.each([[150, 100, [0.5, 0.5]], [-20, 0, [0, 0]], [999, 999, [1, 1]]])
  ('centerFromPointer(%i, %i)', (x, y, out) =>
    expect(centerFromPointer(x, y, { left: 50, top: 50, width: 200, height: 100 })).toEqual(out));
```

- [ ] **Step 2: Run.** Expected: FAIL, `project.ts` missing.

- [ ] **Step 3: Implement `project.ts`.**

- [ ] **Step 4: Run.** Expected: pass.

- [ ] **Step 5: Build the screen in `Impact.svelte`.**
  - **Empty state:** a drop area with `t('impact.drop')` ("Drop an image, paste one, or choose a file"), a file input accepting the three still types, and the line `t('impact.privacy')` ("Your image stays on this device. No AI.").
  - **Input:** drop on the window, paste, and the file input all go through `fileFromEvent`. A file that fails `acceptStill` shows `t('impact.unsupported')` ("That file type isn't supported yet. Use PNG, JPEG or WebP.") and leaves the current image alone. A decode failure shows `t('impact.decodeFailed')`.
  - **Loaded state:** the canvas; sliders for intensity and length (0 to 1, step 0.01, starting at `DEFAULT_PROJECT`); a hint `t('impact.dragCenter')`; dragging on the canvas sets the center through `centerFromPointer`; a "Choose another image" control.
  - **Preview loop:** on load and on every project change, `await client.evaluate(requestFor(project))` and keep the frames. A `requestAnimationFrame` loop draws `frames[frameIndexAt(times, elapsedUs % LOOP_DURATION_US)]`. If the result is not ok, show `t('impact.timelineError')` and stop drawing. Ignore a result that arrives after a newer request was sent.
  - The canvas is shown scaled down with CSS to fit the viewport; its pixel size stays the working size. On a narrow screen the controls stack under the canvas.
  - Every visible string goes through `t`.

- [ ] **Step 6: Check by hand** with `pnpm -C web dev`:
  - Dropping, pasting (Ctrl+V with a copied image) and choosing a PNG, a JPEG and a WebP each start the loop at once.
  - The loop shows lines, two flash frames, shake and zoom, then rests, then repeats.
  - Moving each slider changes the loop while it plays. Dragging on the picture moves the lines' center.
  - Dropping a PDF or an MP4 shows the unsupported message and the loop keeps playing.
  - A transparent PNG shows on white. An 8000-pixel image loads without an error.
  - At a 390-pixel-wide viewport nothing overflows.

- [ ] **Step 7: Run everything.** `pnpm -C web check && pnpm -C web test && pnpm -C web build` — expected: clean.

- [ ] **Step 8: Commit and open the PR** for Tasks 11 and 12.

```bash
git add web && git commit -m "web: add Impact Frames screen with live preview"
```

### Task 13: MP4 export (W)

**Files:**
- Create: `web/src/core/export/mp4.ts`
- Modify: `web/src/tools/impact/Impact.svelte`, `web/src/core/i18n/en.json`, `web/package.json` (add `mediabunny`)
- Test: `web/src/core/export/mp4.test.ts`

**Interfaces:**
- Consumes: `Renderer`, `FrameParams`.
- Produces:

```ts
export type ExportResult =
  | { ok: true; blob: Blob }
  | { ok: false; reason: 'unsupported' | 'failed' | 'cancelled'; detail?: string };
export interface ExportOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  frames: FrameParams[];
  frameTimes: number[];      // microseconds
  durationUs: number;
  draw: (frame: FrameParams) => void;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}
export function frameDurationsUs(frameTimes: number[], durationUs: number): number[];
export function exportMp4(options: ExportOptions): Promise<ExportResult>;
```

- [ ] **Step 1: Write the failing tests**

```ts
test('frameDurationsUs spans to the next frame and closes at the duration', () => {
  expect(frameDurationsUs([0, 41667, 83333], 125000)).toEqual([41667, 41666, 41667]);
});
test('exportMp4 reports unsupported when VideoEncoder is missing', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const r = await exportMp4({ canvas: {} as OffscreenCanvas, frames: [], frameTimes: [], durationUs: 1, draw: () => {} });
  expect(r).toEqual({ ok: false, reason: 'unsupported' });
});
test('exportMp4 reports cancelled when the signal is already aborted', async () => {
  vi.stubGlobal('VideoEncoder', class {});
  const r = await exportMp4({ canvas: {} as OffscreenCanvas, frames: [], frameTimes: [], durationUs: 1, draw: () => {}, signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});
```

- [ ] **Step 2: Run.** Expected: FAIL, module missing.

- [ ] **Step 3: Implement `mp4.ts`** with Mediabunny: an `Output` with `Mp4OutputFormat` and `BufferTarget`; a `CanvasSource` on the canvas with codec `'avc'` and the library's high quality setting; Checks happen in this order: if the global `VideoEncoder` is missing, return `unsupported`; if the signal is already aborted, return `cancelled`; if `canEncodeVideo('avc', { width, height })` is false, return `unsupported`. For each frame: `draw(frame)`, then add the canvas to the source with timestamp and duration in seconds, then report progress and check the signal. Finalize and return the buffer as a `video/mp4` blob. Any thrown error becomes `{ ok: false, reason: 'failed', detail }`. Follow the installed version's type definitions for exact option names.

- [ ] **Step 4: Run.** Expected: the three tests pass.

- [ ] **Step 5: Add the export control to the screen.** A button `t('impact.exportMp4')`. While exporting: pause the preview loop, disable the sliders and the input, show `done / total`, and show a cancel button wired to an `AbortController`. On success, download the blob as `impact-frames.mp4` and resume the preview. `unsupported` shows `t('impact.exportUnsupported')` ("This browser can't make MP4 files. Download the frames instead, or try Chrome, Edge or Safari 26."). `failed` shows `t('impact.exportFailed')`.

- [ ] **Step 6: Check by hand.** Export in Chrome. Expected: a file of about 2 seconds that plays in the system video player and in a phone's gallery, shows the same loop as the preview, has even dimensions at most 1920 on the longer side, and has no audio track. Cancel mid-export returns to the preview with no download.

- [ ] **Step 7: Run everything and commit.**

```bash
pnpm -C web check && pnpm -C web test && pnpm -C web build
git checkout -b <initials>/mp4-export
git add web && git commit -m "web: add MP4 export of the impact loop"
```

### Task 14: Export the frames as PNGs in a ZIP (W)

Every frame of the loop as its own PNG, for animators who bring frames back into their software. Needs no WebCodecs, so it also works where MP4 does not.

**Files:**
- Create: `web/src/core/export/zip.ts`, `web/src/core/export/frames.ts`
- Modify: `web/src/tools/impact/Impact.svelte`, `web/src/core/i18n/en.json`
- Test: `web/src/core/export/zip.test.ts`, `web/src/core/export/frames.test.ts`

**Interfaces:**
- Consumes: `ExportOptions`, `ExportResult` from `mp4.ts` (Task 13); `LOOP_FPS` (Task 11).
- Produces, from `zip.ts`:
  - `crc32(data: Uint8Array): number` — CRC-32 (IEEE, reflected polynomial `0xEDB88320`), unsigned
  - `zipStore(entries: { name: string; data: Blob }[]): Promise<Blob>` — a ZIP with every entry stored uncompressed (method 0; PNG is already compressed). Names are ASCII. Every entry's date is 1980-01-01 00:00 so the same frames give the same file. No ZIP64: fail with an `Error` past 65535 entries or 4 GiB. The result is assembled as a `Blob` from the entries' own `Blob`s plus small header buffers, never copied into one large array, so the browser can keep it off the JavaScript heap.
- Produces, from `frames.ts`:
  - `frameFileName(index: number, total: number): string` — `frame-` + the 1-based index padded to at least 4 digits (more if `total` needs it) + `.png`
  - `framesZipName(fps: number): string` — `impact-frames-${fps}fps.zip`
  - `exportFrames(options: Pick<ExportOptions, 'canvas' | 'frames' | 'draw' | 'onProgress' | 'signal'>): Promise<ExportResult>` — for each frame: `draw`, then read the canvas as a PNG blob (`convertToBlob` on an `OffscreenCanvas`, `toBlob` on an `HTMLCanvasElement`), report progress, check the signal; then `zipStore`. Uses no WebCodecs.

- [ ] **Step 1: Write the failing tests**

```ts
// zip.test.ts
test('crc32 of "123456789" is 0xCBF43926', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926);
});
test('crc32 of nothing is 0', () => expect(crc32(new Uint8Array())).toBe(0));
test('zipStore lays out two stored entries correctly', async () => {
  const bytes = new Uint8Array(await (await zipStore([
    { name: 'a.txt', data: new Blob(['hi']) },
    { name: 'b.txt', data: new Blob(['there']) },
  ])).arrayBuffer());
  const view = new DataView(bytes.buffer);
  expect(view.getUint32(0, true)).toBe(0x04034b50);              // first local header
  expect(view.getUint16(8, true)).toBe(0);                        // stored
  expect(view.getUint32(14, true)).toBe(crc32(new TextEncoder().encode('hi')));
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);             // end of central directory
  expect(view.getUint16(end + 10, true)).toBe(2);                 // entry count
});
test('zipStore gives identical bytes for identical input', async () => {
  const make = () => zipStore([{ name: 'a.txt', data: new Blob(['hi']) }]).then(b => b.arrayBuffer());
  expect(new Uint8Array(await make())).toEqual(new Uint8Array(await make()));
});

// frames.test.ts
test.each([[0, 48, 'frame-0001.png'], [47, 48, 'frame-0048.png'], [9999, 12000, 'frame-10000.png']])
  ('frameFileName(%i, %i) is %s', (i, n, name) => expect(frameFileName(i, n)).toBe(name));
test('framesZipName(24) is impact-frames-24fps.zip', () => expect(framesZipName(24)).toBe('impact-frames-24fps.zip'));
test('exportFrames works without VideoEncoder and draws every frame once, in order', async () => {
  vi.stubGlobal('VideoEncoder', undefined);
  const drawn: number[] = [];
  const canvas = { convertToBlob: async () => new Blob(['png'], { type: 'image/png' }) } as unknown as OffscreenCanvas;
  const frames = [0, 1, 2].map(i => ({ ...neutralFrame, zoom: 1 + i }));
  const r = await exportFrames({ canvas, frames, draw: f => drawn.push(f.zoom) });
  expect(r.ok).toBe(true);
  expect(drawn).toEqual([1, 2, 3]);
});
test('exportFrames reports cancelled when the signal is already aborted', async () => {
  const canvas = { convertToBlob: async () => new Blob() } as unknown as OffscreenCanvas;
  const r = await exportFrames({ canvas, frames: [neutralFrame], draw: () => {}, signal: AbortSignal.abort() });
  expect(r).toEqual({ ok: false, reason: 'cancelled' });
});
```
`neutralFrame` is the neutral `FrameParams` from Task 10's tests; move it to a shared test helper if both files need it.

- [ ] **Step 2: Run.** `pnpm -C web test` — expected: FAIL, modules missing.

- [ ] **Step 3: Implement `zip.ts`.** First line: `// TODO(hs-port): replaced by the Haskell ZIP writer built for milestone 2.` Layout per the PKWARE APPNOTE: a local file header and the data for each entry, then the central directory, then the end-of-central-directory record; version needed 10, flags 0, method 0, sizes from `blob.size`, CRC from `crc32` of each entry read one at a time.

- [ ] **Step 4: Implement `frames.ts`.**

- [ ] **Step 5: Run.** Expected: all pass.

- [ ] **Step 6: Add the control to the screen.** A second button `t('impact.exportFrames')` ("Download frames (PNG)") next to the MP4 button, with the same busy state, progress and cancel as Task 13. On success, download as `framesZipName(LOOP_FPS)`. When MP4 reported `unsupported`, this button stays available.

- [ ] **Step 7: Check by hand.** Download the frames in Chrome and in Firefox. Expected: `unzip -t impact-frames-24fps.zip` reports no errors; it holds `frame-0001.png` to `frame-0048.png`; each opens in an image viewer at the working size; frames 1 and 3 show the invert and high-contrast flashes; stepping through them matches the preview.

- [ ] **Step 8: Run everything and commit.**

```bash
pnpm -C web check && pnpm -C web test && pnpm -C web build
git checkout -b <initials>/frames-export
git add web && git commit -m "web: export the loop as PNG frames in a ZIP"
```

### Task 15: Wire the Haskell core into the page (W, with H reviewing) — only if Task 5 logged a go

If Task 5 logged a no-go, skip this task. The demo ships on the stand-in and this task opens the 1a plan.

**Files:**
- Create: `hs/wasm/Core.hs`, `hs/build-wasm.sh`, `web/src/core/timeline/wasm.ts`
- Modify: `hs/amoeba.cabal`, `web/src/core/timeline/index.ts`, `.github/workflows/ci.yml`, `web/package.json` (WASI shim, if `docs/setup-wasm.md` says so)
- Delete: `spike/wasm-proof/`
- Test: `web/src/core/timeline/golden.test.ts` (extended)

**Interfaces:**
- Consumes: `evaluateJson` (Task 9); `docs/setup-wasm.md` (Task 5); `createTimelineClient` (Task 10).
- Produces:
  - wasm export `evaluate(presetsJson: string, requestJson: string): string`, synchronous
  - `hs/build-wasm.sh` writing `web/src/wasm-out/amoeba-core.wasm` and `web/src/wasm-out/amoeba-core.jsffi.js`
  - `loadWasmTimeline(presets: Preset[]): Promise<TimelineClient | null>` from `wasm.ts` — `null` when the build output is absent
  - `createTimelineClient` now returns the wasm client when `loadWasmTimeline` gives one, and the stand-in otherwise
  - `timelineBackend(): 'wasm' | 'standin'` from `timeline/index.ts`, valid after `createTimelineClient` resolved

- [ ] **Step 1: Add the wasm executable.** In `hs/amoeba.cabal`, an executable `amoeba-core` with `hs-source-dirs: wasm`, depending on the library, guarded by `if !arch(wasm32)` → `buildable: False`, with the linker flags recorded in `docs/setup-wasm.md` and `--export=evaluate`. `hs/wasm/Core.hs` exports `evaluate` as in Task 5 and does nothing but convert the two strings, call `evaluateJson`, and convert back.

- [ ] **Step 2: Write `hs/build-wasm.sh`.** If `docs/setup-wasm.md` differs, it wins.

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
source ~/.ghc-wasm/env
wasm32-wasi-cabal build exe:amoeba-core
out=../web/src/wasm-out
mkdir -p "$out"
cp "$(wasm32-wasi-cabal list-bin exe:amoeba-core)" "$out/amoeba-core.wasm"
"$(wasm32-wasi-ghc --print-libdir)/post-link.mjs" -i "$out/amoeba-core.wasm" -o "$out/amoeba-core.jsffi.js"
```

Run: `hs/build-wasm.sh && ls -la web/src/wasm-out`
Expected: both files exist.

- [ ] **Step 3: Implement `loadWasmTimeline`.** Find the two build outputs with `import.meta.glob` so a missing folder is not a build error; return `null` if either is absent. Otherwise instantiate exactly as `docs/setup-wasm.md` records, once, and return a client whose `evaluate` calls the export with `JSON.stringify(presets)` and `JSON.stringify(request)` and parses the reply. A thrown error during loading logs once and returns `null`, so the page falls back to the stand-in.

- [ ] **Step 4: Extend the golden test.** For every example pair, when the wasm output exists, the wasm client's result must also equal the golden result under the same comparison rules. Make a missing `.result.json` a failure now, not a todo.

Run: `pnpm -C web test`
Expected: every example passes for the stand-in and for wasm.

- [ ] **Step 5: Show which backend runs.** At the foot of the impact page, a small line: `t('impact.backendWasm')` ("Timeline: Haskell (WebAssembly)") or `t('impact.backendStandin')` ("Timeline: TypeScript stand-in"), chosen by `timelineBackend()`.

- [ ] **Step 6: Add CI job `hs-wasm` and feed the deploy.** Job: checkout; restore a cache of `~/.ghc-wasm`; install with the pinned command from `docs/setup-wasm.md` if the cache missed; run `hs/build-wasm.sh`; upload `web/src/wasm-out` as artifact `wasm-out`. Job `web` now `needs: [hs-wasm]` and downloads `wasm-out` into `web/src/wasm-out` before `test` and `build`.

- [ ] **Step 7: Delete `spike/wasm-proof/`.**

- [ ] **Step 8: Check by hand.** `pnpm -C web dev`: the footer says Haskell; the loop looks the same as before; sliders respond without a visible stall. Then rename `web/src/wasm-out` away and reload: the footer says stand-in and everything still works. Restore the folder.

- [ ] **Step 9: Commit and open the PR.** Say in the description that both sides of the boundary are touched.

```bash
git checkout -b <initials>/wasm-core
git add -A
git commit -m "hs: build core wasm module and call it from the web timeline client"
```

### Task 16: Demo check (W and H together, Friday 2026-12-11)

Nothing is built here. Each line is checked and ticked, on the deployed address, not on a dev server.

- [ ] **Step 1: Everything is green on `main`.**

Run: `pnpm -C web check && pnpm -C web test && pnpm -C web build`, and on H's machine `cd hs && cabal test && cabal run golden -- check ../contract`
Expected: no failures. CI on the last merge to `main` is green and the deploy job ran.

- [ ] **Step 2: The stand-in agrees with Haskell.** `pnpm -C web test` lists a passing golden case for each of the six examples and no todo.

- [ ] **Step 3: On the public address, in Chrome on a computer:** drop, paste and choose each work; the loop starts at once; both sliders and the center drag work; the MP4 downloads and plays; the frames ZIP downloads and opens.

- [ ] **Step 4: On the public address, in Chrome on an Android phone:** choose an image from the gallery; the loop plays smoothly; the MP4 exports and opens in the gallery.

- [ ] **Step 5: Privacy check.** With the browser's Network tab open, load an image and export. Expected: no request is made after the page has loaded. The console shows no Content-Security-Policy errors.

- [ ] **Step 6: Flash check.** Look through the exported PNG frames. Expected: exactly two flash frames (1 and 3) in the 48. The MP4 shows the same when stepped frame by frame.

- [ ] **Step 7: The look.** Both of you try five of your own images. Adjust the numbers in `contract/presets/punch.json` until the default result is one you would post, then run `cd hs && cabal run golden -- write ../contract` and `pnpm -C web test`, and commit preset and golden files together. Shader changes go in the same PR if needed.

- [ ] **Step 8: Log it.** Add to `docs/decisions.md`: the demo's address, whether it runs wasm or the stand-in, and anything cut.

---

## After the demo

Each of these gets its own plan, written when the demo has taught us what it will:

- **1a, stills complete:** scrubber and several impacts, the other presets, speed lines, backgrounds behind a transparent character, PNG exports, Japanese text, the shared pipeline extracted from the renderer, and the wasm wiring if Task 15 was skipped.
- **1b, clips:** MP4, MOV, WebM and GIF input, the trim step, exact frame stepping, MP4 export with the original sound, PNG frames of the clip.
- **1c, release:** GIF export in Haskell, preset links, the installable Android app, the home page, the domain.
