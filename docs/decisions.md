# Decision log

Newest at the bottom. Check here before proposing an alternative to something already decided.

| Date | Decision | Reason |
|---|---|---|
| 2026-12-03 | This plan covers the suite roadmap plus a detailed first milestone. | Later tools depend on things still unproven; detailed plans for them would go stale. |
| 2026-12-03 | H owns `hs/`, W owns `web/`. | H wants to learn Haskell; W has none. |
| 2026-12-03 | Approach B: contract first, native Haskell, TypeScript stand-in, wasm swapped in when ready. | Neither half blocks the other; launch does not depend on wasm. |
| 2026-12-03 | Shader EDSL is out of milestone 1. | Optional in the MVP and the most advanced Haskell in it. |
| 2026-12-03 | Interface in English by default, with Japanese from the first release. | The audience most likely to start a trend reads Japanese. |
| 2026-12-03 | Impact Frames accepts short clips (MP4, MOV, WebM, GIF) in the first release, not only stills. | Impact frames are used in animation; automating the screencap-and-edit loop is the point. |
| 2026-12-03 | Impacts are markers with presets and sliders, not a free timeline. | Gives the control needed while keeping the MVP's "no free timeline". |
| 2026-12-03 | Clips are capped at 10 s and 1080p at import, by trimming and scaling, never by rejecting. | Phone memory and quick exports; a rejection is a bad first impression. |
| 2026-12-03 | Export keeps the clip's original sound untouched. No audio effects. | A meme that loses its sound is weaker. Audio effects only if users ask. |
| 2026-12-03 | No watermark or mark in exported files. | Artists distrust tools that stamp their work. Discovery relies on shared links. |
| 2026-12-03 | Every export of an animation can also be downloaded as separate PNG frames in a ZIP: stills from the demo, clips from 1b. | Animators bring frames back into their own software; requested by W on 2026-12-03. |
| 2026-12-03 | The site is hosted on Cloudflare Pages. | Free with a private repo; a custom domain can be added later. |
| 2026-12-03 | A working demo is online by 2026-12-11: stills, one preset, MP4. | H wants something to show by the end of next week. |
| 2026-12-03 | H develops natively on Windows 10; wasm is built on W's Linux machine and in CI. | The GHC wasm installer needs WSL2 on Windows. |
| 2026-12-03 | Japanese text is drafted by Claude and switched on only after a fluent reader checks it. | W is arranging a checker; unchecked text should not reach users. |
| 2026-12-03 | The demo (stills, one preset, MP4 and PNG frames) ships on 2026-12-11 with or without the wasm build. | The date matters more than which backend runs the timeline. |
| 2026-12-03 | wasm proof passed: Haskell with aeson, compiled by GHC 9.14 wasm, called from a Vite page (Firefox, dev and production). The core module will be wired in for the demo once H's evaluate lands. | Built and run on W's machine in under an hour; steps in docs/setup-wasm.md. |
| 2026-12-05 | Task 15 lands in two steps: the web loader, backend line and `hs/build-wasm.sh` now; the `amoeba-core` executable, CI job `hs-wasm`, wasm golden test and removal of `spike/wasm-proof/` after Task 9. | Keeps W out of `hs/amoeba.cabal` and `ci.yml` while H works through Tasks 6–9. |
| 2026-12-05 | `@bjorn3/browser_wasi_shim` pinned at exactly 0.4.2, loaded only when the wasm build is present. | The version the wasm proof ran with; the stand-in path never downloads it. |
| 2026-12-07 | Impact Frames gets an impact point per impact, chosen on the frame and movable across the impact, from which every effect starts; plus a burst look (glow, tapered burst lines, flare cross, bleached and two-tone frames, white and black flash frames). Planned for 1a/1b, not the demo. | Classic impact frames start where the hit lands; requested by W on 2026-12-07 after a frame-by-frame look at a reference cut. |
| 2026-12-10 | Task 15 finished: `exe:amoeba-core`, wasm golden tests (a missing `.result.json` now fails), CI job `hs-wasm` feeding the `web` job, `spike/wasm-proof/` deleted. `web/src/wasm-out` is excluded from the typecheck, and `assetsInclude: ['**/*.wasm']` lets tests read the module as a data URL. | The generated glue is not our code; the data URL avoids Node types, a new dependency. |
| 2026-12-10 | The demo is deployed at https://amoeba-playground-deploy.pages.dev/impact/ and runs the Haskell timeline in wasm (footer: "Timeline: Haskell (WebAssembly)"), not the stand-in. Nothing cut so far. The default presets stay as they are for now: `contract/presets/punch.json` was not retuned (Task 16, step 7). | Task 16 checked on the deployed address: `pnpm -C web smoke` passes all 10 checks (48 frames, flashes on frames 1 and 3, no request after load, no CSP errors), and W checked the browser steps by hand, which work: Chrome on a computer and on an Android phone, with MP4 and frames ZIP. |
