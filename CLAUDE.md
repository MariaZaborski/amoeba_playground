# amoeba_playground

Browser-based micro-tools for artists. Six tools, built in this order:
Impact Frames → Manga/Riso → Acsta → Tachie → Anime Cel → Watercolor.
Full scope, per-tool features and rationale: `docs/mvp-scope.md`. Read the section for a tool before starting work on it.

## Non-negotiables
- **Client-side only.** User art never leaves the machine: no server, no accounts, no network calls carrying image data.
- **No AI features.** Never add generative or AI image-editing features.
- **Input.** PNG, JPEG and WebP via drag-and-drop, paste (Ctrl+V), file picker and Android share target. Always preserve alpha. Impact Frames also accepts short clips: MP4, MOV, WebM and GIF.
- **GPU previews, Haskell final files.** Anything the user downloads as a production/print file is computed by deterministic Haskell code, never read back from a shader.
- **Photosensitivity.** Impact Frames allow at most 3 flashes per second by default (WCAG 2.3.1). Only an explicit "intense" mode may exceed it. Property tests enforce this for every preset.

## Repository layout
<!-- Proposed; update when the repo is scaffolded. -->
- `web/`: TypeScript app (UI, input, WebGL2 pipeline, loop recorder, WebCodecs MP4, libwebp wasm).
- `hs/`: Haskell (timelines, preset schema, color quantization, APNG/GIF, geometry, print exports). Compiled to WebAssembly; also builds natively.
- `docs/`: `mvp-scope.md` (scope), `decisions.md` (decision log).

## Commands
<!-- TBD. Whoever adds a build, test or run command adds it here in the same PR. -->
- `pnpm -C web install`: install web dependencies.
- `pnpm -C web dev`: run the app locally.
- `pnpm -C web check`: typecheck.
- `pnpm -C web test`: unit tests.
- `pnpm -C web build`: production build into `web/dist`.
- `cd hs && cabal test`: Haskell tests (native).
- `cd hs && cabal run golden -- check ../contract`: check the golden results in `contract/examples`.
- `cd hs && cabal run golden -- write ../contract`: rewrite them; run after any change to a preset or the timeline, and commit them with it.

## TypeScript ↔ Haskell boundary
- The Haskell side is pure: no DOM, WebGL or other browser APIs. It takes bytes (RGBA) plus JSON parameters and returns bytes, geometry or JSON.
- Boundary types live in `contract/`. Changing them means updating both sides in the same PR and saying so in the PR description.
- Print/export code ships as a separate wasm module, loaded only when the user asks for a production file.
- If the wasm build blocks progress, a TypeScript implementation behind the same interface is an acceptable stopgap. Mark it `// TODO(hs-port)`.

## Working rules
1. **Scope.** Change only the files the task needs. No drive-by refactors, repo-wide renames or reformatting.
2. **Dependencies.** Ask before adding any npm, Cabal or wasm package, or any external service.
3. **Determinism.** Seed every random value from the preset. The same preset must give the same frames and the same print files, because presets are shared by URL.
4. **Separation.** Shaders only draw. Timeline and geometry math lives in Haskell.
5. **Done means verified.** Before calling a task done, run the build, typecheck and tests (native Haskell + wasm build) for what you touched, and remove debug logs and dead code.

## Two people, two Claude accounts
- We each run Claude Code with our own account. Claude's memory is per machine and not shared, so anything the other person needs must live in the repo.
- Log decisions in `docs/decisions.md`: date, decision, one-line reason. Check it before proposing an alternative to something already decided.
- Never commit to `main`. One branch per task (`<initials>/<topic>`), PR into `main`, the other person reviews.
- At the start of a task, pull `main` and check open PRs and branches, so work isn't duplicated.
- Commits: English, imperative, prefixed by area (`hs:`, `web:`, `docs:`, `ci:`).
- This file is shared: change it only through a PR and keep it short. Personal preferences (reply language, verbosity) go in `CLAUDE.local.md`, which is gitignored.

## UI & Copy Rules
- DO NOT use Inter, Roboto, or default Tailwind color palettes.
- DO NOT use purple/blue gradients, glassmorphism, heavy drop shadows (`shadow-xl`), or icons inside colored rounded boxes.
- DO NOT use a centered hero section followed by a 3-column equal-height card grid.
- DO NOT number features as 01, 02, 03 or use uppercase tracked monospace eyebrow tags.
- Copywriting must be direct and concrete. Never use words like: "unlock", "elevate", "seamless", "robust", "supercharge", or "delve".
