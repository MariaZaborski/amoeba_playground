<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { RisoClient } from '../../core/contract';
  import DemoStrip from '../../core/DemoStrip.svelte';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import { demoFile, wantsDemo } from '../../core/demo';
  import demoPicture from '../../core/demo/riso.png';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { exportAnimated, measureAnimated } from '../../core/export/animated';
  import { animatedBytes, defaultSettings, mp4Bytes, type ExportSettings } from '../../core/export/estimate';
  import { estimateZipBytes, exportFrames } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type ExportResult, type VideoCodecChoice } from '../../core/export/mp4';
  import { createHistory, undoKey } from '../../core/history';
  import KitDialog from '../../core/print/KitDialog.svelte';
  import { loadSettings, nameOf, saveSettings } from '../../core/print/settings';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { t } from '../../core/i18n';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { createRisoClient } from '../../core/riso';
  import { hash32 } from '../../core/hash';
  import { acceptStill, decodeStill, fileFromEvent, probeSize } from '../../core/still';
  import { takeSharedFile } from '../../pwa/shared';
  import Controls from './Controls.svelte';
  import { exportFormats, exportTiming } from './export';
  import { followFrames, framesFor, type HeldFrames } from './frames';
  import { FILES, KIT_CHECKS, PROFILES, SMALL_SIDE, defaultKit, profileOf, risoJob, type ProfileId, type RisoKit } from './kit';
  import KitOptions from './KitOptions.svelte';
  import KitPages, { type KitPage } from './KitPages.svelte';
  import { linkJson, projectFromLink } from './link';
  import { defaultProject, risoRequest, type RisoProject } from './project';
  import { createRenderer, outputSize, type RisoFrames, type RisoRenderer } from './renderer';

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ZOOMS = [0, 1, 2]; // fit, 100%, 200%

  const initial = defaultProject(reducedMotion);
  let project = $state.raw<RisoProject>(initial);
  let committed = initial; // the project as of the last undo step
  const history = createHistory<RisoProject>();
  let canUndo = $state(false);
  let canRedo = $state(false);

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let renderer: RisoRenderer | null = null;
  let client = $state.raw<RisoClient | null>(null);
  let held = $state.raw<HeldFrames | null>(null); // the latest answer from risoFrames
  let page = $state.raw<{ width: number; height: number } | null>(null);
  let pictureVersion = $state(0); // a new picture, or the GPU came back
  let separatedFor = ''; // the inks and line plate the coverage texture was made for

  let isDemo = $state(false); // the open picture is the app's own
  let demoComing = $state(wantsDemo());
  let frame = $state(0);
  let original = $state(false);
  let zoom = $state(0);
  let dragging = $state(0);
  let message = $state('');
  let noWebgl = $state(false);
  let gpuLost = $state(false);
  let pendingLink: string | null = null; // a link's JSON, waiting for a picture
  let linkNote = $state('');
  let otherTool = $state<string | null>(null); // where another tool's link opened here belongs
  let linkToCopy = $state<string | null>(null); // shown for copying by hand when the clipboard refused

  const KIT_KEY = 'amoeba-kit-riso';
  let kitOpen = $state(false);
  let kit = $state.raw<RisoKit>(loadSettings(KIT_KEY, defaultKit(), KIT_CHECKS));
  let kitName = $state('');
  let source = $state.raw<KitPage | null>(null); // the open picture
  let kitPages = $state.raw<KitPage[]>([]); // it and the other pages of the print
  const kitSmalls = $derived(kitPages.map(({ small }) => new Uint8Array(small.data)));

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>(defaultSettings(1, 1));
  let codecs = $state<VideoCodecChoice[]>([]);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let estimateToken = 0;
  let progress = $state<{ done: number; total: number } | null>(null);
  let exportAbort: AbortController | null = null;
  let redraw = $state(0); // the canvas was used for an export or estimate; draw the preview again
  let estimating: Promise<unknown> | null = null; // an estimate drawing on the canvas, which an export waits for

  const request = $derived(risoRequest(project));
  const requestKey = $derived(JSON.stringify(request));
  const frames = $derived(framesFor(held, requestKey)); // null while the frames for this project are on their way
  const framesFailed = $derived(held?.key === requestKey && held.failed);
  const busy = $derived(progress !== null); // an export is drawing; the project stays as it was when it started
  const output = $derived(page ? outputSize(page, project.background) : null);
  const zoomLabel = $derived(t('riso.zoom').replace('{level}', zoom ? `${ZOOMS[zoom] * 100}%` : t('riso.zoomFit')));

  // ---------- project changes and undo ----------

  function preview(next: RisoProject) {
    project = next;
  }

  function commit(next: RisoProject) {
    project = next;
    if (JSON.stringify(next) === JSON.stringify(committed)) return;
    history.push({ kind: 'project', before: committed, after: next });
    committed = next;
    syncHistory();
  }

  function syncHistory() {
    canUndo = history.canUndo;
    canRedo = history.canRedo;
  }

  function undo() {
    if (busy) return;
    const step = history.undo();
    if (step?.kind === 'project') project = committed = step.before;
    syncHistory();
  }

  function redo() {
    if (busy) return;
    const step = history.redo();
    if (step?.kind === 'project') project = committed = step.after;
    syncHistory();
  }

  // New seeds come from the old ones, so every print stays reproducible from the project.
  const reroll = () => commit({ ...project, seed: hash32(project.seed, 0x5eed, 0, 0) });
  const rewear = () => commit({ ...project, wearSeed: hash32(project.wearSeed, 0x5eed, 1, 0) });

  // ---------- preset links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'riso' ? tool : null;
    otherTool = other && `/${other}/${location.hash}`;
    if (!text || other || !projectFromLink(text, project)) {
      clearHash();
      linkNote = other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('riso.link.broken');
      return;
    }
    pendingLink = text;
    if (page) applyPendingLink();
    else linkNote = t('riso.link.waiting');
  }

  function clearHash() {
    window.history.replaceState(null, '', location.pathname + location.search);
  }

  /** Puts the pending link's settings on the open picture, as one undo step. */
  function applyPendingLink() {
    const text = pendingLink;
    if (!text || !page || busy) return; // an export in progress applies it when it ends
    pendingLink = null;
    clearHash();
    const next = projectFromLink(text, project, { reducedMotion });
    if (!next) return;
    commit(next);
    linkNote = t('riso.link.applied');
  }

  async function copyLink() {
    const url = `${location.origin}${location.pathname}${LINK_PREFIX}${await encodeLink(linkJson(project))}`;
    try {
      await navigator.clipboard.writeText(url);
      linkToCopy = null;
      linkNote = t('riso.link.copied');
    } catch {
      linkToCopy = url;
      linkNote = t('riso.link.copyFailed');
    }
  }

  // ---------- frames and drawing ----------

  const ask = $derived(client ? followFrames(client, (answer) => (held = answer)) : null);
  $effect(() => {
    void requestKey;
    ask?.(untrack(() => request));
  });

  $effect(() => {
    const p = project;
    const f = frames;
    const view = original ? 'original' : 'print';
    void pictureVersion;
    void redraw;
    if (!renderer || !page || !f || gpuLost || progress) return;
    const key = JSON.stringify([p.inks, p.linePlate]);
    if (key !== separatedFor) {
      renderer.separate(p);
      separatedFor = key;
    }
    renderer.draw(p, f, frame, view);
  });

  // ---------- print kit ----------

  function setKit(next: RisoKit) {
    kit = next;
    saveSettings(KIT_KEY, next);
  }

  function smallCopy(image: ImageBitmap): ImageData {
    const k = Math.min(1, SMALL_SIDE / Math.max(image.width, image.height));
    const [width, height] = [image.width, image.height].map((side) => Math.max(1, Math.round(side * k)));
    const context = new OffscreenCanvas(width, height).getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  }

  async function readPages(files: File[]): Promise<KitPage[]> {
    const read: KitPage[] = [];
    for (const file of files.filter((f) => acceptStill(f.type))) {
      try {
        const size = await probeSize(file);
        const image = await decodeStill(file, async () => size);
        read.push({ file, size, small: smallCopy(image) });
        image.close();
      } catch {
        // left out, and the list says so
      }
    }
    return read;
  }

  // ---------- export ----------

  /** What an export or estimate draws: the project and its frames as they were when it started. */
  type Print = { project: RisoProject; frames: RisoFrames };

  // Exports draw on the preview canvas itself, which is already at the full output size.
  function drawBoil(print: Print, i: number) {
    renderer?.draw(print.project, print.frames, i, 'print');
  }

  const canvasPng = () => new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error('no PNG'))), 'image/png'));

  async function openExport() {
    if (!output || !frames || progress) return;
    const formats = exportFormats(project);
    const format = formats.includes(exportSettings.format) ? exportSettings.format : formats[0];
    exportSettings = { ...defaultSettings(output.width, output.height), format };
    exportOpen = true;
    codecs = await encodableCodecs(output.width, output.height);
  }

  // The estimate follows the settings, a moment after they stop changing.
  $effect(() => {
    if (!exportOpen || !frames || !output) return;
    const settings = $state.snapshot(exportSettings);
    const token = ++estimateToken;
    estimate = { busy: true, bytes: untrack(() => estimate.bytes) };
    const print = { project, frames };
    const timer = setTimeout(async () => {
      const run = estimateBytes(print, settings).catch(() => null);
      estimating = run;
      const bytes = await run;
      if (estimating === run) estimating = null;
      redraw++;
      if (token === estimateToken) estimate = { busy: false, bytes };
    }, 250);
    return () => clearTimeout(timer);
  });

  async function estimateBytes(print: Print, settings: ExportSettings): Promise<number | null> {
    const timing = exportTiming(print.project, settings.format);
    if (settings.format === 'mp4') {
      const { codec, quality } = settings.mp4;
      return mp4Bytes({ codec, quality, width: output!.width, height: output!.height, durationUs: timing.durationUs, soundBytes: 0 });
    }
    if (settings.format === 'frame') {
      drawBoil(print, frame);
      return (await canvasPng()).size;
    }
    const count = timing.frameTimes.length;
    if (settings.format === 'zip') {
      drawBoil(print, 0);
      return estimateZipBytes((await canvasPng()).size, count);
    }
    const samples = await measureAnimated({ canvas, frameCount: count, drawAny: async (i) => drawBoil(print, timing.boilFrame(i)), format: 'gif', ...settings.gif });
    return samples ? animatedBytes(samples, count) + 1000 : null;
  }

  function startExport() {
    if (!frames) return;
    const print: Print = { project, frames };
    const settings = $state.snapshot(exportSettings);
    const timing = exportTiming(print.project, settings.format);
    const frameCount = timing.frameTimes.length;
    const draw = async (i: number) => drawBoil(print, timing.boilFrame(i));
    const common = { canvas, frameCount, frameTimes: timing.frameTimes, durationUs: timing.durationUs, draw, onProgress };
    if (settings.format === 'mp4') {
      runExport((signal) => exportMp4({ ...common, codec: settings.mp4.codec, quality: settings.mp4.quality, signal }), 'riso-print.mp4', frameCount);
    } else if (settings.format === 'gif') {
      runExport((signal) => exportAnimated({ ...common, drawAny: draw, format: 'gif', ...settings.gif, signal }), 'riso-print.gif', frameCount);
    } else if (settings.format === 'zip') {
      runExport((signal) => exportFrames({ canvas, frameCount, draw, onProgress, signal }), `riso-print-${print.project.fps}fps.zip`, frameCount);
    } else {
      const at = frame;
      runExport(async () => {
        drawBoil(print, at);
        return { ok: true, blob: await canvasPng() };
      }, 'riso-print.png', 1);
    }
  }

  const onProgress = (done: number, total: number) => (progress = { done, total });

  async function runExport(run: (signal: AbortSignal) => Promise<ExportResult>, fileName: string, total: number) {
    if (progress) return;
    exportOpen = false;
    const abort = (exportAbort = new AbortController());
    progress = { done: 0, total };
    message = '';
    let result: ExportResult;
    try {
      await estimating; // the estimate draws on the same canvas
      result = await run(abort.signal);
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    }
    progress = null;
    exportAbort = null;
    redraw++;
    applyPendingLink();
    if (result.ok) download(result.blob, fileName);
    else if (result.reason === 'unsupported') message = t('impact.exportUnsupported');
    else if (result.reason === 'failed') message = t('impact.exportFailed');
    else if (result.reason === 'tooLarge') message = t('impact.tooLargeStill');
  }

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ---------- input ----------

  async function openFile(file: File | null, demo = false) {
    if (!file || busy || kitOpen) return;
    if (!acceptStill(file.type)) {
      message = t('riso.unsupported');
      return;
    }
    if (!renderer) return;
    message = t('riso.opening');
    try {
      const size = await probeSize(file);
      const image = await decodeStill(file, async () => size);
      if (demo && page) return image.close(); // a picture of one's own was faster
      renderer.setPicture(image, image.width, image.height);
      page = { width: image.width, height: image.height };
      isDemo = demo;
      source = { file, size, small: smallCopy(image) };
      kitPages = [source];
      kitName = nameOf(file);
      image.close();
      separatedFor = '';
      pictureVersion++;
      message = '';
      applyPendingLink();
    } catch {
      message = t('riso.decodeFailed');
    }
  }

  async function openDemo() {
    try {
      const file = await demoFile(demoPicture, 'demo.png');
      if (!page) await openFile(file, true);
    } catch (e) {
      console.warn('The demo could not be opened.', e);
    }
    demoComing = false;
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = 0;
    openFile(fileFromEvent(e));
  }

  function onPaste(e: ClipboardEvent) {
    const file = fileFromEvent(e);
    if (file) {
      e.preventDefault();
      openFile(file);
    }
  }

  function onKey(e: KeyboardEvent) {
    const action = undoKey(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'undo') undo();
    else redo();
  }

  // Hold to see the original: pointer, or Space and Enter on the button.
  function holdKey(e: KeyboardEvent, down: boolean) {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) original = down;
  }

  onMount(() => {
    renderer = createRenderer(canvas);
    if (!renderer) noWebgl = true;
    else {
      renderer.onLost(() => (gpuLost = true));
      renderer.onRestored(() => {
        gpuLost = false;
        separatedFor = '';
        pictureVersion++;
      });
    }
    createRisoClient().then((c) => (client = c));
    takeSharedFile().then((file) => {
      if (!file && demoComing) return openDemo();
      demoComing = false;
      if (file) openFile(file);
    });
    readHashLink();
    window.addEventListener('hashchange', readHashLink);

    // The boil plays its frames at the project's rate.
    let start = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const n = held?.frames?.frames.length ?? 1; // the last answer, also while new frames are on their way
      const paused = exportOpen || progress !== null; // exports and estimates use the canvas, and 'This frame' is the one on screen
      const next = project.boil && n > 1 ? Math.floor(((now - start) * project.fps) / 1000) % n : 0;
      if (paused) start = now - (frame * 1000) / project.fps;
      else if (next !== frame) frame = next;
      if (!project.boil) start = now;
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('hashchange', readHashLink);
    };
  });
</script>

<svelte:window
  ondragover={(e) => e.preventDefault()}
  ondragenter={() => dragging++}
  ondragleave={() => (dragging = Math.max(0, dragging - 1))}
  ondrop={onDrop}
  onpaste={onPaste}
  onkeydown={onKey}
/>

<main class="riso" class:ready={page !== null}>
  <header class="topbar">
    <h1>{t('riso.title')}</h1>
    <div class="tools">
      <button type="button" onclick={undo} disabled={!canUndo || busy} title={t('riso.undoKeys')}>{t('riso.undo')}</button>
      <button type="button" onclick={redo} disabled={!canRedo || busy} title={t('riso.redoKeys')}>{t('riso.redo')}</button>
      {#if !progress}
        <button type="button" onclick={() => (kitOpen = true)} disabled={!source}>{t('kit.open')}</button>
        <button type="button" class="primary export" onclick={openExport} disabled={page === null || !frames}>{t('impact.export')}</button>
      {/if}
    </div>
    {#if page === null || isDemo}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('riso.preview')}>
    {#if isDemo}<DemoStrip open={() => fileInput.click()} formats={t('riso.formats')} disabled={busy} />{/if}
    <div class="view" class:zoomed={zoom > 0}>
      {#if noWebgl}
        <p class="message">{t('riso.noWebgl')}</p>
      {:else if gpuLost}
        <p class="message">{t('riso.lost')}</p>
      {/if}
      <canvas
        bind:this={canvas}
        hidden={page === null || noWebgl || gpuLost}
        aria-label={t('riso.preview')}
        style:width={zoom && output ? `${output.width * ZOOMS[zoom]}px` : null}
        style:height={zoom && output ? `${output.height * ZOOMS[zoom]}px` : null}
      ></canvas>
      {#if page === null && !noWebgl && !demoComing}
        <div class="drop">
          <p class="drop-title">{t('riso.drop')}</p>
          <button type="button" class="primary" onclick={() => fileInput.click()}>{t('riso.chooseFile')}</button>
          <p class="formats">{t('riso.formats')}</p>
          <p class="privacy">{t('riso.privacy')}</p>
        </div>
      {/if}
    </div>
    {#if dragging > 0}<div class="dropping" aria-hidden="true">{t('riso.dropHere')}</div>{/if}
    <div class="bar">
      <button
        type="button"
        aria-pressed={original}
        disabled={page === null}
        onpointerdown={() => (original = true)}
        onpointerup={() => (original = false)}
        onpointerleave={() => (original = false)}
        onpointercancel={() => (original = false)}
        onkeydown={(e) => holdKey(e, true)}
        onkeyup={(e) => holdKey(e, false)}
        onblur={() => (original = false)}>{t('riso.holdOriginal')}</button
      >
      <button type="button" disabled={page === null} onclick={() => (zoom = (zoom + 1) % ZOOMS.length)}>{zoomLabel}</button>
      {#if !isDemo}<button type="button" onclick={() => fileInput.click()} disabled={busy}>{t('riso.openAnother')}</button>{/if}
      {#if progress}
        <ProgressBar
          {...progress}
          label={t('impact.exporting').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
          onstop={() => exportAbort?.abort()}
        />
      {/if}
      {#if message}<p class="status" role="status">{message}</p>{/if}
      {#if framesFailed}<p class="status" role="status">{t('riso.framesFailed')}</p>{/if}
    </div>
  </section>

  <aside class="controls">
    <!-- Frozen while an export draws, so the file shows the settings it started with. -->
    <fieldset class="frozen" disabled={busy}>
      <Controls {project} onpreview={preview} oncommit={commit} onreroll={reroll} onrewear={rewear} />
    </fieldset>
    <fieldset class="group">
      <legend>{t('riso.share')}</legend>
      <div class="row"><button type="button" onclick={copyLink}>{t('riso.link.copy')}</button></div>
      <p class="note">{t('riso.link.copyHint')}</p>
      {#if linkToCopy}
        <input class="link" type="text" readonly value={linkToCopy} aria-label={t('riso.link.copy')} onfocus={(e) => e.currentTarget.select()} />
      {/if}
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('riso.privacy')}</p>
  </aside>

  {#if output}
    <ExportDialog
      bind:open={exportOpen}
      bind:settings={exportSettings}
      {codecs}
      hasSound={false}
      width={output.width}
      height={output.height}
      frameNumber={frame + 1}
      linesHere={false}
      {estimate}
      onexport={startExport}
      formats={exportFormats(project)}
    />
  {/if}

  {#if source}
    <KitDialog
      bind:open={kitOpen}
      bind:name={kitName}
      profiles={Object.keys(PROFILES)}
      profile={profileOf(kit)}
      onprofile={(id) => setKit({ ...kit, ...PROFILES[id as ProfileId] })}
      fileTypes={FILES}
      chosen={kit.files}
      onfiles={(files) => setKit({ ...kit, files: files as RisoKit['files'] })}
      job={risoJob(project, kit, kitName, kitPages.map(({ size, small }) => ({ ...size, small: { width: small.width, height: small.height } })))}
      smalls={kitSmalls}
      sources={kitPages.map(({ file, size }) => ({ file, crop: { x: 0, y: 0, ...size } }))}
    >
      {#snippet options()}
        <KitOptions {kit} count={kitPages.length} onchange={setKit}>
          {#snippet pages()}{#if source}<KitPages pages={kitPages} own={source} read={readPages} onchange={(next) => (kitPages = next)} />{/if}{/snippet}
        </KitOptions>
      {/snippet}
    </KitDialog>
  {/if}

  <input
    bind:this={fileInput}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    hidden
    onchange={(e) => {
      openFile(fileFromEvent(e));
      fileInput.value = '';
    }}
  />
</main>

<style>
  /* A large preview in a grey well on the left, controls in a scrolling column on the right, a bar under the
     preview. Narrow screens stack the controls under it. */
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 21rem;
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: 'top top' 'stage side';
    height: 100dvh;
  }

  .topbar {
    grid-area: top;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    padding: 0.8rem clamp(0.75rem, 2vw, 1.5rem);
    border-bottom: 3px solid var(--ink);
  }

  /* The title printed in two inks, slightly off register. */
  h1 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.02em;
    line-height: 1;
    color: #0078bf;
    text-shadow: 3px 2px 0 #ff48b0;
  }

  .tools { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-left: auto; }
  .tools .export { font-size: 1.05rem; padding: 0.55rem 1.3rem; }

  .stage {
    grid-area: stage;
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: #ecebe6;
  }

  .view {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    padding: clamp(0.75rem, 3vw, 2.25rem);
  }

  .view.zoomed { place-items: start; }

  canvas { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; }
  canvas[hidden] { display: none; }
  .view.zoomed canvas { max-width: none; max-height: none; image-rendering: pixelated; }

  .drop {
    background: var(--paper);
    border: 3px solid var(--ink);
    padding: 1.5rem 1.75rem;
    max-width: 26rem;
    display: grid;
    gap: 0.75rem;
    justify-items: start;
  }

  .drop-title { margin: 0; font-size: 1.25rem; font-weight: 700; line-height: 1.25; }
  .formats { margin: 0; color: var(--muted); font-size: 0.875rem; }

  .dropping {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, #ff48b0 30%, transparent);
    font-size: 1.6rem;
    font-weight: 900;
    pointer-events: none;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem clamp(0.75rem, 2vw, 1.5rem);
    border-top: 2px solid var(--ink);
    background: var(--paper);
  }

  .status { margin: 0 0 0 auto; color: var(--muted); font-size: 0.9rem; }

  .message { margin: 0; max-width: 30rem; padding: 0.75rem; border: 3px solid var(--ink); background: var(--paper); font-weight: 700; }

  .controls {
    grid-area: side;
    display: grid;
    align-content: start;
    gap: 1rem;
    min-height: 0;
    overflow-y: auto;
    padding: 1rem clamp(0.75rem, 2vw, 1.25rem) 2rem;
    border-left: 3px solid var(--ink);
  }

  .frozen { display: grid; gap: 1rem; margin: 0; padding: 0; border: 0; min-width: 0; }
  .privacy { margin: 0; font-size: 0.9rem; font-weight: 700; }
  .link { width: 100%; font: inherit; font-size: 0.8rem; }
  .link-note { margin: 0; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
  .controls .privacy { border-top: 3px solid var(--ink); padding-top: 0.75rem; }

  :global(.riso .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.riso legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.riso .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.riso .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.riso label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.riso select) { font: inherit; width: 100%; min-width: 0; padding: 0.3rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  :global(.riso .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.riso .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  :global(.riso .ink) { display: grid; grid-template-columns: 2.2rem minmax(0, 1fr); gap: 0.35rem 0.6rem; align-items: center; }
  :global(.riso .ink input) { grid-column: 2; }
  :global(.riso .chip) { width: 2.2rem; height: 2.2rem; border: 2px solid var(--ink); border-radius: 50%; }
  :global(.riso .chip.empty) { border-style: dashed; }

  :global(.riso .papers) { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  :global(.riso button.swatch) { width: 2.4rem; height: 2.4rem; padding: 0; }
  :global(.riso button.swatch.selected) { outline: 3px solid var(--ink); outline-offset: 2px; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.riso button:not(.swatch)) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.riso button:not(.swatch):hover:not(:disabled)), :global(.riso button:not(.swatch):active:not(:disabled)),
  :global(.riso button.selected:not(.swatch)), :global(.riso button.primary), :global(.riso button[aria-pressed='true']:not(.swatch)) {
    background: var(--ink);
    color: var(--paper);
  }

  :global(.riso button:disabled) { opacity: 0.4; cursor: default; }

  /* Sliders: a hatched track in a thin ink outline, filled solid ink up to the value, with a square ink thumb. */
  :global(.riso input[type='range']) { appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; overflow: hidden; cursor: pointer; }
  :global(.riso input[type='range']:disabled) { opacity: 0.35; cursor: default; }
  :global(.riso input[type='range']::-webkit-slider-runnable-track) { height: 1rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.riso input[type='range']::-moz-range-track) { height: 0.75rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.riso input[type='range']::-webkit-slider-thumb) { appearance: none; width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }
  :global(.riso input[type='range']::-moz-range-thumb) { width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; border-radius: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }

  @media (max-width: 52rem) {
    main { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'top' 'stage' 'side'; }
    .view { min-height: 50dvh; }
    canvas { max-height: 62dvh; }
    .controls { overflow: visible; border-left: 0; border-top: 3px solid var(--ink); }
  }
</style>
