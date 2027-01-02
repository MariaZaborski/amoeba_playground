<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { CelClient } from '../../core/contract';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { exportAnimated, measureAnimated } from '../../core/export/animated';
  import { animatedBytes, defaultSettings, mp4Bytes, type ExportFormat, type ExportSettings } from '../../core/export/estimate';
  import { canvasToPng, estimateZipBytes, exportFrames } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type ExportResult, type VideoCodecChoice } from '../../core/export/mp4';
  import { encodesWebp, exportWebp } from '../../core/export/webp';
  import { hash32 } from '../../core/hash';
  import { createHistory, undoKey } from '../../core/history';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { t } from '../../core/i18n';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { acceptStill, decodeStill, fileFromEvent, fullSize, probeSize } from '../../core/still';
  import { loadWasmCel } from '../../core/timeline/wasm';
  import { takeSharedFile } from '../../pwa/shared';
  import Controls from './Controls.svelte';
  import { openDrawings, type Drawing, type LeftOut } from './drawings';
  import Drawings from './Drawings.svelte';
  import { FORMATS, framesFor, hasGrain } from './export';
  import PaintDialog from '../tachie/PaintDialog.svelte';
  import { colorAt, lightMask, litShare } from './light';
  import { linkJson, projectFromLink } from './link';
  import { FPS, MAX_DRAWINGS, celRequest, defaultProject, outputSize, placement, stillSize, type CelProject } from './project';
  import { createRenderer, type CelLoop, type CelRenderer } from './renderer';

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ZOOMS = [0, 1, 2]; // fit, 100%, 200%

  const initial = defaultProject();
  let project = $state.raw<CelProject>(initial);
  let committed = initial; // the project as of the last undo step
  const history = createHistory<CelProject>();
  let canUndo = $state(false);
  let canRedo = $state(false);

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let imageInput: HTMLInputElement;
  let adding = false; // whether the files being chosen join the open drawings or replace them
  let renderer: CelRenderer | null = null;
  let client = $state.raw<CelClient | null>(null);
  let noCore = $state(false);
  let drawings = $state.raw<Drawing[]>([]);
  let background = $state.raw<ImageBitmap | null>(null);
  let backgroundFile: File | null = null; // for a still, which takes the background at its own size
  let maxSide = $state(0); // the graphics card's limit
  let held = $state.raw<{ key: string; loop: CelLoop | null } | null>(null); // the latest answer from celFrames
  let pictureVersion = $state(0); // other pictures, or the GPU came back

  let frame = $state(0);
  let playing = $state(!reducedMotion);
  let plain = $state(false);
  let zoom = $state(0);
  let dragging = $state(0);
  let grab: { x: number; y: number; from: CelProject } | null = null; // the cel being moved
  let picking = $state(false); // the next press on the picture chooses the light's color
  let paintOpen = $state(false);
  let paintJob = $state.raw<{ drawing: Drawing; paint: OffscreenCanvas } | null>(null); // the light being painted
  let message = $state('');
  let noWebgl = $state(false);
  let gpuLost = $state(false);
  let pendingLink: string | null = null; // a link's JSON, waiting for a drawing
  let linkNote = $state('');
  let otherTool = $state<string | null>(null); // where another tool's link opened here belongs
  let linkToCopy = $state<string | null>(null); // shown for copying by hand when the clipboard refused

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>(defaultSettings(1, 1));
  let formats = $state<ExportFormat[]>(FORMATS);
  let codecs = $state<VideoCodecChoice[]>([]);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let estimateToken = 0;
  let progress = $state<{ done: number; total: number } | null>(null);
  let exportAbort: AbortController | null = null;
  let redraw = $state(0); // the canvas was used for an export or estimate; draw the preview again
  let estimating: Promise<unknown> | null = null; // an estimate drawing on the canvas, which an export waits for

  const ready = $derived(drawings.length > 0);
  const output = $derived(ready ? outputSize(project.frame, drawings[0].image) : null);
  const still = $derived(ready ? fullSize(stillSize(project.frame, drawings[0].natural), maxSide) : undefined); // of 'This frame (PNG)'
  const lit = $derived(project.light && output ? drawings.map((d) => litShare(project, d.image, d.light ?? null, output)) : []);
  const requestKey = $derived(ready ? JSON.stringify(celRequest(project, drawings.length, lit)) : '');
  const loop = $derived(held?.key === requestKey ? held.loop : null); // null while there is no answer for this project
  const failed = $derived(ready && held?.key === requestKey && !held.loop);
  const busy = $derived(progress !== null); // an export is drawing; the project stays as it was when it started
  const zoomLabel = $derived(t('riso.zoom').replace('{level}', zoom ? `${ZOOMS[zoom] * 100}%` : t('riso.zoomFit')));
  const movable = $derived(project.frame !== 'drawing' || project.size !== 1 || project.x !== 0 || project.y !== 0);
  const shown = $derived(loop ? frame % loop.frames.length : 0);
  const current = $derived(drawings[loop?.frames[shown].drawing ?? 0] as Drawing | undefined); // the drawing on screen
  const count = $derived(
    loop
      ? t('cel.count').replace('{n}', String(shown + 1)).replace('{total}', String(loop.frames.length)).replace('{seconds}', (loop.frames.length / FPS).toFixed(1))
      : '',
  );

  // ---------- project changes and undo ----------

  function preview(next: CelProject) {
    project = next;
  }

  function commit(next: CelProject) {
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

  // The new seed comes from the old one, so the picture stays reproducible from the project.
  const reroll = () => commit({ ...project, seed: hash32(project.seed, 0x5eed, 0, 0) });

  // ---------- preset links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'cel' ? tool : null;
    otherTool = other && `/${other}/${location.hash}`;
    if (!text || other || !projectFromLink(text, project)) {
      clearHash();
      linkNote = other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('riso.link.broken');
      return;
    }
    pendingLink = text;
    if (ready) applyPendingLink();
    else linkNote = t('cel.link.waiting');
  }

  function clearHash() {
    window.history.replaceState(null, '', location.pathname + location.search);
  }

  /** Puts the pending link's settings on the open drawings, as one undo step. */
  function applyPendingLink() {
    const text = pendingLink;
    if (!text || !ready || busy) return; // an export in progress applies it when it ends
    pendingLink = null;
    clearHash();
    const next = projectFromLink(text, project);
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

  $effect(() => {
    const [asked, from] = [requestKey, client];
    if (!asked || !from) return;
    from.celFrames(JSON.parse(asked)).then(
      (answer) => asked === requestKey && (held = { key: asked, loop: answer.ok ? answer : null }),
      () => asked === requestKey && (held = { key: asked, loop: null }),
    );
  });

  $effect(() => {
    const [p, l, i, view] = [project, loop, shown, plain || picking ? 'cel' : 'film'] as const;
    void pictureVersion;
    void redraw;
    if (!renderer || !l || gpuLost || progress) return;
    renderer.draw(p, l, i, { view });
  });

  /** Stops, and moves by whole frames. */
  function step(by: number) {
    if (!loop) return;
    playing = false;
    frame = (shown + by + loop.frames.length) % loop.frames.length;
  }

  // ---------- moving the cel on the picture ----------

  function grabCel(e: PointerEvent) {
    if (!movable || busy || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    grab = { x: e.clientX, y: e.clientY, from: project };
  }

  function dragCel(e: PointerEvent, done = false) {
    if (!grab) return;
    const { width, height } = canvas.getBoundingClientRect();
    const place = (from: number, by: number) => Math.max(-1, Math.min(1, Math.round((from + by) * 1000) / 1000));
    const next = { ...project, x: place(grab.from.x, (e.clientX - grab.x) / width), y: place(grab.from.y, (e.clientY - grab.y) / height) };
    if (!done) return preview(next);
    grab = null;
    commit(next);
  }

  // ---------- transmitted light ----------

  function startPicking() {
    picking = !picking;
    if (picking) playing = false; // the drawing has to hold still
  }

  function pickColor(e: PointerEvent) {
    if (!output || !current || busy || e.button !== 0) return;
    const box = canvas.getBoundingClientRect();
    const { image } = current;
    const r = placement(project, image, output);
    const x = ((((e.clientX - box.left) / box.width) * output.width - r.x) / r.width) * image.width;
    const y = ((((e.clientY - box.top) / box.height) * output.height - r.y) / r.height) * image.height;
    const lightKey = x >= 0 && y >= 0 && x < image.width && y < image.height ? colorAt(image, x, y) : null;
    message = lightKey ? '' : t('cel.light.clearSpot');
    if (!lightKey) return;
    picking = false;
    commit({ ...project, light: true, lightKey });
  }

  /** Opens the brush on what lets light through now. */
  function paintLight() {
    if (!current) return;
    playing = false;
    picking = false;
    paintJob = { drawing: current, paint: lightMask(current.image, project, current.light ?? null) };
    paintOpen = true;
  }

  function setLight(drawing: Drawing | undefined, light: OffscreenCanvas | undefined) {
    setDrawings(drawings.map((d) => (d === drawing ? { ...d, light } : d)));
  }

  // ---------- export ----------

  /** What an export or estimate draws: the project and its loop as they were when it started. */
  type Take = { project: CelProject; loop: CelLoop; format: ExportFormat };

  // Exports draw on the preview canvas itself, which is already at the size of the video.
  const drawTake = ({ project: p, loop: l, format }: Take, i: number) => renderer?.draw(p, l, i, { grain: hasGrain(format) });

  /** One frame as a PNG, drawn at the size of a still from the pictures at their own size. */
  async function framePng(take: Take, i: number): Promise<Blob> {
    const { project: p, loop: l } = take;
    const size = still!;
    if (size.width === output!.width && size.height === output!.height) {
      drawTake(take, i);
      return canvasToPng(canvas);
    }
    const atFullSize = (file: File) => decodeStill(file, probeSize, (width, height) => fullSize({ width, height }, maxSide));
    const own = drawings[l.frames[i].drawing];
    const behind = p.backdrop === 'image' ? backgroundFile : null;
    const pictures: ImageBitmap[] = [];
    try {
      pictures.push(await atFullSize(own.file));
      if (behind) pictures.push(await atFullSize(behind));
      renderer?.draw(p, l, i, { still: { size, drawing: pictures[0], background: pictures[1] ?? null } });
      return await canvasToPng(canvas);
    } finally {
      pictures.forEach((picture) => picture.close());
    }
  }

  async function openExport() {
    if (!output || !loop || progress) return;
    const defaults = defaultSettings(output.width, output.height);
    // Grain and dirt are new in every frame, which takes more bits than most video.
    exportSettings = { ...defaults, format: exportSettings.format, mp4: { ...defaults.mp4, quality: 'very-high' } };
    exportOpen = true;
    codecs = await encodableCodecs(output.width, output.height);
  }

  // The estimate follows the settings, a moment after they stop changing.
  $effect(() => {
    if (!exportOpen || !loop || !output) return;
    const settings = $state.snapshot(exportSettings);
    const token = ++estimateToken;
    estimate = { busy: true, bytes: untrack(() => estimate.bytes) };
    const take = { project, loop, format: settings.format };
    const timer = setTimeout(async () => {
      const run = estimateBytes(take, settings).catch(() => null);
      estimating = run;
      const bytes = await run;
      if (estimating === run) estimating = null;
      redraw++;
      if (token === estimateToken) estimate = { busy: false, bytes };
    }, 250);
    return () => clearTimeout(timer);
  });

  async function estimateBytes(take: Take, settings: ExportSettings): Promise<number | null> {
    const { frames, frameTimes, durationUs } = framesFor(settings.format, take.loop, take.project.hold);
    if (settings.format === 'mp4') {
      const { codec, quality } = settings.mp4;
      return mp4Bytes({ codec, quality, width: output!.width, height: output!.height, durationUs, soundBytes: 0 });
    }
    if (settings.format === 'frame') return (await framePng(take, shown)).size;
    if (settings.format === 'zip') {
      drawTake(take, shown);
      return estimateZipBytes((await canvasToPng(canvas)).size, frames.length);
    }
    const draw = async (i: number) => drawTake(take, frames[i]);
    if (settings.format === 'gif') {
      const samples = await measureAnimated({ canvas, frameCount: frames.length, drawAny: draw, format: 'gif', ...settings.gif });
      return samples ? animatedBytes(samples, frames.length) + 1000 : null;
    }
    const bytesOf = async (frameCount: number) => {
      const result = await exportWebp({ canvas, frameCount, frameTimes: frameTimes.slice(0, frameCount), durationUs, draw, ...settings.webp });
      return result.ok ? result.blob.size : NaN;
    };
    const [one, some] = [await bytesOf(1), await bytesOf(Math.min(4, frames.length))];
    return animatedBytes([{ whole: one, change: (some - one) / Math.max(1, Math.min(4, frames.length) - 1) }], frames.length) || null;
  }

  function startExport() {
    if (!loop) return;
    const settings = $state.snapshot(exportSettings);
    const { format } = settings;
    const take: Take = { project, loop, format };
    const { frames, frameTimes, durationUs } = framesFor(format, loop, project.hold);
    const frameCount = frames.length;
    const draw = async (i: number) => drawTake(take, frames[i]);
    const common = { canvas, frameCount, frameTimes, durationUs, draw, onProgress };
    const at = shown;
    if (format === 'mp4') runExport((signal) => exportMp4({ ...common, codec: settings.mp4.codec, quality: settings.mp4.quality, signal }), 'anime-cel.mp4', frameCount);
    else if (format === 'gif') runExport((signal) => exportAnimated({ ...common, drawAny: draw, format: 'gif', ...settings.gif, signal }), 'anime-cel.gif', frameCount);
    else if (format === 'webp') runExport((signal) => exportWebp({ ...common, ...settings.webp, signal }), 'anime-cel.webp', frameCount);
    else if (format === 'zip') runExport((signal) => exportFrames({ canvas, frameCount, draw, onProgress, signal }), `anime-cel-${FPS}fps.zip`, frameCount);
    else runExport(async () => ({ ok: true, blob: await framePng(take, at) }), 'anime-cel.png', 1);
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

  const sizeText = (s: { width: number; height: number }) => `${s.width} × ${s.height}`;
  const why = (left: LeftOut) => {
    const text = t(`cel.left.${left.reason}`).replace('{name}', left.name).replace('{n}', String(MAX_DRAWINGS));
    return left.found && left.wanted ? text.replace('{found}', sizeText(left.found)).replace('{wanted}', sizeText(left.wanted)) : text;
  };

  let opening = false;

  /** Opens files as the drawings, or adds them to the open ones. */
  async function openFiles(files: File[], add: boolean) {
    if (!files.length || busy || opening || !renderer) return;
    opening = true;
    message = t('riso.opening');
    try {
      const open = add ? drawings : [];
      const { drawings: more, left } = await openDrawings(files, open);
      message = left.map(why).join('\n');
      if (!more.length) return;
      if (!add) drawings.forEach((d) => d.image.close());
      setDrawings([...open, ...more]);
      if (!add) frame = 0;
      applyPendingLink();
    } finally {
      opening = false;
    }
  }

  function setDrawings(next: Drawing[]) {
    drawings = next;
    renderer?.setDrawings(next.map((d) => d.image), next.map((d) => d.light ?? null));
    pictureVersion++;
  }

  function removeDrawing(index: number) {
    const gone = drawings[index];
    setDrawings(drawings.filter((d) => d !== gone));
    gone.image.close();
  }

  function earlier(index: number) {
    const next = [...drawings];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setDrawings(next);
  }

  async function openBackground(file: File | null) {
    if (!file || busy) return;
    if (!acceptStill(file.type)) {
      message = t('riso.unsupported');
      return;
    }
    try {
      const image = await decodeStill(file);
      background?.close();
      background = image;
      backgroundFile = file;
      renderer?.setBackground(image);
      pictureVersion++;
      message = '';
    } catch {
      message = t('riso.decodeFailed');
    }
  }

  function pickFiles(add: boolean) {
    adding = add;
    fileInput.click();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = 0;
    openFiles([...(e.dataTransfer?.files ?? [])], ready);
  }

  function onPaste(e: ClipboardEvent) {
    const files = [...(e.clipboardData?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    openFiles(files, ready);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') picking = false;
    const action = undoKey(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'undo') undo();
    else redo();
  }

  // Hold to see the drawing alone: pointer, or Space and Enter on the button.
  function holdKey(e: KeyboardEvent, down: boolean) {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) plain = down;
  }

  onMount(() => {
    renderer = createRenderer(canvas);
    if (!renderer) noWebgl = true;
    else {
      maxSide = renderer.maxSide;
      renderer.onLost(() => (gpuLost = true));
      renderer.onRestored(() => {
        gpuLost = false;
        pictureVersion++;
      });
    }
    loadWasmCel().then((c) => {
      client = c;
      noCore = !c;
    });
    encodesWebp().then((can) => can || (formats = FORMATS.filter((f) => f !== 'webp')));
    takeSharedFile().then((file) => file && openFiles([file], false));
    readHashLink();
    window.addEventListener('hashchange', readHashLink);

    let start = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      // Exports and estimates use the canvas, and 'This frame' is the one on screen.
      if (!playing || !loop || exportOpen || progress) start = now - (shown * 1000) / FPS;
      else {
        const next = Math.floor(((now - start) * FPS) / 1000) % loop.frames.length;
        if (next !== frame) frame = next;
      }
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

<main class="cel" class:ready>
  <header class="topbar">
    <h1>{t('cel.title')}</h1>
    <div class="tools">
      <button type="button" onclick={undo} disabled={!canUndo || busy} title={t('riso.undoKeys')}>{t('riso.undo')}</button>
      <button type="button" onclick={redo} disabled={!canRedo || busy} title={t('riso.redoKeys')}>{t('riso.redo')}</button>
      {#if !progress}
        <button type="button" class="primary export" onclick={openExport} disabled={!loop}>{t('impact.export')}</button>
      {/if}
    </div>
    {#if !ready}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('cel.preview')}>
    <div class="view" class:zoomed={zoom > 0}>
      {#if noWebgl}
        <p class="message">{t('cel.noWebgl')}</p>
      {:else if gpuLost}
        <p class="message">{t('cel.lost')}</p>
      {:else if noCore}
        <p class="message">{t('cel.noCore')}</p>
      {/if}
      <canvas
        bind:this={canvas}
        class:movable={movable && !picking}
        class:picking
        hidden={!ready || noWebgl || gpuLost || noCore}
        aria-label={t('cel.preview')}
        style:width={zoom && output ? `${output.width * ZOOMS[zoom]}px` : null}
        style:height={zoom && output ? `${output.height * ZOOMS[zoom]}px` : null}
        onpointerdown={(e) => (picking ? pickColor(e) : grabCel(e))}
        onpointermove={(e) => dragCel(e)}
        onpointerup={(e) => dragCel(e, true)}
        onpointercancel={(e) => dragCel(e, true)}
      ></canvas>
      {#if !ready && !noWebgl && !noCore}
        <div class="drop">
          <p class="drop-title">{t('cel.drop')}</p>
          <button type="button" class="primary" onclick={() => pickFiles(false)}>{t('cel.chooseFiles')}</button>
          <p class="formats">{t('cel.formats')}</p>
          <p class="privacy">{t('riso.privacy')}</p>
        </div>
      {/if}
    </div>
    {#if dragging > 0}<div class="dropping" aria-hidden="true">{t(ready ? 'cel.dropToAdd' : 'cel.dropHere')}</div>{/if}
    <div class="bar">
      {#if ready}
        <button type="button" onclick={() => (playing = !playing)} disabled={busy}>{t(playing ? 'impact.pause' : 'impact.play')}</button>
        <button type="button" onclick={() => step(-1)} disabled={busy} aria-label={t('cel.previous')} title={t('cel.previous')}>‹</button>
        <button type="button" onclick={() => step(1)} disabled={busy} aria-label={t('cel.next')} title={t('cel.next')}>›</button>
        <span class="count">{count}</span>
        <button
          type="button"
          aria-pressed={plain}
          onpointerdown={() => (plain = true)}
          onpointerup={() => (plain = false)}
          onpointerleave={() => (plain = false)}
          onpointercancel={() => (plain = false)}
          onkeydown={(e) => holdKey(e, true)}
          onkeyup={(e) => holdKey(e, false)}
          onblur={() => (plain = false)}>{t('cel.holdPlain')}</button
        >
        <button type="button" onclick={() => (zoom = (zoom + 1) % ZOOMS.length)}>{zoomLabel}</button>
        <button type="button" onclick={() => pickFiles(false)} disabled={busy}>{t('cel.openOther')}</button>
      {/if}
      {#if progress}
        <ProgressBar
          {...progress}
          label={t('impact.exporting').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
          onstop={() => exportAbort?.abort()}
        />
      {/if}
      {#if picking}<p class="status" role="status">{t('cel.light.picking')}</p>{/if}
      {#if message}<p class="status" role="status">{message}</p>{/if}
      {#if failed}<p class="status" role="status">{t('cel.failed')}</p>{/if}
    </div>
  </section>

  <aside class="controls">
    <!-- Frozen while an export draws, so the file shows the settings it started with. -->
    <fieldset class="frozen" disabled={busy}>
      {#if ready}
        <Drawings {drawings} current={loop?.frames[shown].drawing ?? 0} onadd={() => pickFiles(true)} onremove={removeDrawing} onearlier={earlier} />
      {/if}
      <Controls
        {project}
        several={drawings.length > 1}
        hasImage={background !== null}
        {picking}
        painted={current?.light !== undefined}
        flashes={loop && !loop.light.allowed ? loop.light.flashes : 0}
        onpick={ready ? startPicking : null}
        onpaint={paintLight}
        onunpaint={() => setLight(current, undefined)}
        onpreview={preview}
        oncommit={commit}
        onpickimage={() => imageInput.click()}
        onreroll={reroll}
      />
    </fieldset>
    <fieldset class="group">
      <legend>{t('riso.share')}</legend>
      <div class="row"><button type="button" onclick={copyLink}>{t('riso.link.copy')}</button></div>
      <p class="note">{t('cel.link.hint')}</p>
      {#if linkToCopy}
        <input class="link" type="text" readonly value={linkToCopy} aria-label={t('riso.link.copy')} onfocus={(e) => e.currentTarget.select()} />
      {/if}
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('riso.privacy')}</p>
  </aside>

  {#if paintJob}
    {@const { drawing, paint } = paintJob}
    <PaintDialog
      bind:open={paintOpen}
      art={drawing.image}
      {paint}
      box={{ x: 0, y: 0, width: drawing.image.width, height: drawing.image.height }}
      title={t('cel.light.paint')}
      intro={t('cel.light.intro')}
      onchange={(light) => setLight(drawing, light ?? new OffscreenCanvas(1, 1))}
    />
  {/if}

  {#if output}
    <ExportDialog
      bind:open={exportOpen}
      bind:settings={exportSettings}
      {codecs}
      hasSound={false}
      width={output.width}
      height={output.height}
      {still}
      frameNumber={shown + 1}
      linesHere={false}
      {estimate}
      onexport={startExport}
      {formats}
      notes={{ gif: t('cel.gifNote'), webp: t('cel.webpNote') }}
    />
  {/if}

  <input
    bind:this={fileInput}
    class="drawings-input"
    type="file"
    accept="image/png,image/jpeg,image/webp"
    multiple
    hidden
    onchange={() => {
      openFiles([...(fileInput.files ?? [])], adding);
      fileInput.value = '';
    }}
  />
  <input
    bind:this={imageInput}
    class="background-input"
    type="file"
    accept="image/png,image/jpeg,image/webp"
    hidden
    onchange={(e) => {
      openBackground(fileFromEvent(e));
      imageInput.value = '';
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

  /* The title as a painted cel over its own shadow. */
  h1 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.02em;
    line-height: 1;
    color: #b23a2b;
    text-shadow: 4px 4px 0 #e6d9b8;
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
  canvas.movable { cursor: grab; touch-action: none; }
  canvas.picking { cursor: crosshair; touch-action: none; }
  canvas.movable:active { cursor: grabbing; }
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
    background: color-mix(in srgb, #e6b84a 45%, transparent);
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

  .count { font-variant-numeric: tabular-nums; font-size: 0.9rem; min-width: 8.5rem; }
  .status { margin: 0 0 0 auto; max-width: 34rem; white-space: pre-line; color: var(--muted); font-size: 0.9rem; }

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

  :global(.cel .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.cel legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.cel .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.cel .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.cel label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.cel .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.cel .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  :global(.cel input[type='color']) { width: 3rem; height: 2.2rem; padding: 0; border: 2px solid var(--ink); background: none; cursor: pointer; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.cel button) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.cel button:hover:not(:disabled)), :global(.cel button:active:not(:disabled)),
  :global(.cel button.selected), :global(.cel button.primary), :global(.cel button[aria-pressed='true']) {
    background: var(--ink);
    color: var(--paper);
  }

  :global(.cel button:disabled) { opacity: 0.4; cursor: default; }

  /* Sliders: a hatched track in a thin ink outline, filled solid ink up to the value, with a square ink thumb. */
  :global(.cel input[type='range']) { appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; overflow: hidden; cursor: pointer; }
  :global(.cel input[type='range']:disabled) { opacity: 0.35; cursor: default; }
  :global(.cel input[type='range']::-webkit-slider-runnable-track) { height: 1rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.cel input[type='range']::-moz-range-track) { height: 0.75rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.cel input[type='range']::-webkit-slider-thumb) { appearance: none; width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }
  :global(.cel input[type='range']::-moz-range-thumb) { width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; border-radius: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }

  @media (max-width: 52rem) {
    main { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'top' 'stage' 'side'; }
    .view { min-height: 50dvh; }
    canvas { max-height: 62dvh; }
    .controls { overflow: visible; border-left: 0; border-top: 3px solid var(--ink); }
  }
</style>
