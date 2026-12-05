<script lang="ts">
  import { onMount } from 'svelte';
  import type { FrameParams, Preset, TimelineClient } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { LOOP_DURATION_US, LOOP_FPS, frameIndexAt, loopFrameTimes } from '../../core/loop';
  import { exportFrames, framesZipName } from '../../core/export/frames';
  import { exportMp4, type ExportResult } from '../../core/export/mp4';
  import { acceptStill, decodeStill, fileFromEvent } from '../../core/still';
  import { createTimelineClient, timelineBackend } from '../../core/timeline';
  import punch from '../../../../contract/presets/punch.json';
  import { DEFAULT_PROJECT, centerFromPointer, requestFor, type DemoProject } from './project';
  import { createImageOpener } from './open-image';
  import { createRenderer, type Renderer } from './renderer';

  const frameTimes = loopFrameTimes();
  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let renderer: Renderer | null = null;
  let currentImage: ImageBitmap | null = null; // kept so exports can render it on their own canvas
  let client: TimelineClient | null = null;
  let backend = $state<'wasm' | 'standin' | null>(null);

  let hasImage = $state(false);
  let message = $state<string | null>(null);
  let project = $state<DemoProject>({ ...DEFAULT_PROJECT, center: [...DEFAULT_PROJECT.center] });
  let frames = $state.raw<FrameParams[] | null>(null);
  let playing = $state(!reduceMotion);
  let progress = $state<{ done: number; total: number } | null>(null);
  let exportAbort: AbortController | null = null;
  let dragging = false;
  let requestId = 0;
  let shownIndex = 0;
  let playStart = 0;
  const openImage = createImageOpener(decodeStill, () => !progress);

  onMount(() => {
    try {
      renderer = createRenderer(canvas);
    } catch {
      message = t('impact.noWebgl');
    }
    canvas.addEventListener('webglcontextlost', () => {
      renderer = null; // the GPU was reset (common on phones after switching apps); stop drawing blank frames
      message = t('impact.gpuLost');
    });
    createTimelineClient([punch as Preset]).then(useClient);

    let raf = requestAnimationFrame(function tick(now) {
      if (frames && renderer && !progress) {
        if (playing) shownIndex = frameIndexAt(frameTimes, ((now - playStart) * 1000) % LOOP_DURATION_US);
        renderer.draw(frames[shownIndex]);
      }
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelAnimationFrame(raf);
      renderer?.dispose();
      currentImage?.close();
    };
  });

  function useClient(c: TimelineClient) {
    client = c;
    backend = timelineBackend();
    return c;
  }

  async function evaluate() {
    const c = client ?? useClient(await createTimelineClient([punch as Preset]));
    const id = ++requestId;
    const result = await c.evaluate(requestFor(project));
    if (id !== requestId) return; // a newer request was sent meanwhile
    if (result.ok) {
      frames = result.frames;
    } else {
      frames = null;
      message = t('impact.timelineError');
    }
  }

  async function openFile(file: File | null) {
    if (!file || progress) return; // never swap the picture during an export
    if (!acceptStill(file.type)) {
      message = t('impact.unsupported');
      return;
    }
    if (!renderer) return;
    let image: ImageBitmap | null;
    try {
      image = await openImage(file);
    } catch {
      message = t('impact.decodeFailed');
      return;
    }
    if (!image) return; // overtaken by a newer picture, or an export started meanwhile
    try {
      renderer.setImage(image);
    } catch {
      image.close();
      message = t('impact.decodeFailed');
      return;
    }
    currentImage?.close();
    currentImage = image;
    message = null;
    hasImage = true;
    playStart = performance.now();
    await evaluate();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    openFile(fileFromEvent(e));
  }

  function onPaste(e: ClipboardEvent) {
    const file = fileFromEvent(e);
    if (file) {
      e.preventDefault();
      openFile(file);
    }
  }

  function moveCenter(e: PointerEvent) {
    project.center = centerFromPointer(e.clientX, e.clientY, canvas.getBoundingClientRect());
    evaluate();
  }

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  type ExportRun = (canvas: OffscreenCanvas, draw: (f: FrameParams) => void, signal: AbortSignal) => Promise<ExportResult>;

  /** Exports render on their own hidden canvas, so the preview never plays frames at encoding speed. */
  async function runExport(run: ExportRun, fileName: string) {
    if (!frames || !renderer || !currentImage || progress) return;
    exportAbort = new AbortController();
    progress = { done: 0, total: frames.length };
    message = null;
    let result: ExportResult;
    const surface = new OffscreenCanvas(currentImage.width, currentImage.height);
    let exportRenderer: Renderer | null = null;
    try {
      exportRenderer = createRenderer(surface);
      exportRenderer.setImage(currentImage);
      const r = exportRenderer;
      result = await run(surface, (f) => r.draw(f), exportAbort.signal);
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    } finally {
      exportRenderer?.dispose();
    }
    progress = null;
    exportAbort = null;
    if (result.ok) download(result.blob, fileName);
    else if (result.reason === 'unsupported') message = t('impact.exportUnsupported');
    else if (result.reason === 'failed') message = t('impact.exportFailed');
  }

  const onProgress = (done: number, total: number) => (progress = { done, total });

  function exportVideo() {
    runExport(
      (surface, draw, signal) =>
        exportMp4({ canvas: surface, frames: frames!, frameTimes, durationUs: LOOP_DURATION_US, draw, onProgress, signal }),
      'impact-frames.mp4',
    );
  }

  function exportPngFrames() {
    runExport(
      (surface, draw, signal) => exportFrames({ canvas: surface, frames: frames!, draw, onProgress, signal }),
      framesZipName(LOOP_FPS),
    );
  }

  function togglePlay() {
    playing = !playing;
    if (playing) playStart = performance.now() - frameTimes[shownIndex] / 1000;
  }
</script>

<svelte:window ondragover={(e) => e.preventDefault()} ondrop={onDrop} onpaste={onPaste} />

<main>
  <h1>{t('impact.title')}</h1>

  <div class="layout">
    <div class="panel" class:empty={!hasImage}>
      <canvas
        bind:this={canvas}
        hidden={!hasImage}
        aria-label={t('impact.previewLabel')}
        onpointerdown={(e) => {
          if (progress) return;
          dragging = true;
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // Capture only keeps the drag going outside the canvas; moving the center must not depend on it.
          }
          moveCenter(e);
        }}
        onpointermove={(e) => dragging && moveCenter(e)}
        onpointerup={() => (dragging = false)}
        onpointercancel={() => (dragging = false)}
      ></canvas>

      {#if !hasImage}
        <div class="drop">
          <p class="drop-title">{t('impact.drop')}</p>
          <button type="button" class="primary" onclick={() => fileInput.click()}>{t('impact.chooseFile')}</button>
          <p class="formats">{t('impact.formats')}</p>
        </div>
      {/if}
    </div>

    <aside class="controls">
      {#if message}<p class="message" role="alert">{message}</p>{/if}

      {#if hasImage}
        <label>
          <span>{t('impact.intensity')}</span>
          <input type="range" min="0" max="1" step="0.01" bind:value={project.intensity} oninput={evaluate} disabled={!!progress} />
        </label>
        <label>
          <span>{t('impact.length')}</span>
          <input type="range" min="0" max="1" step="0.01" bind:value={project.length} oninput={evaluate} disabled={!!progress} />
        </label>
        <p class="hint">{t('impact.dragCenter')}</p>
        <div class="row">
          <button type="button" onclick={togglePlay}>{playing ? t('impact.pause') : t('impact.play')}</button>
          <button type="button" class="link" onclick={() => fileInput.click()} disabled={!!progress}>{t('impact.chooseAnother')}</button>
        </div>
        <div class="export">
          {#if progress}
            <p class="progress" aria-live="polite">
              {t('impact.exporting').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
            </p>
            <button type="button" onclick={() => exportAbort?.abort()}>{t('impact.cancel')}</button>
          {:else}
            <button type="button" class="primary" onclick={exportVideo} disabled={!frames}>{t('impact.exportMp4')}</button>
            <button type="button" onclick={exportPngFrames} disabled={!frames}>{t('impact.exportFrames')}</button>
          {/if}
        </div>
      {/if}

      <p class="privacy">{t('impact.privacy')}</p>
    </aside>
  </div>

  {#if backend}
    <p class="backend">{t(backend === 'wasm' ? 'impact.backendWasm' : 'impact.backendStandin')}</p>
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
  main {
    max-width: 78rem;
    margin: 0 auto;
    padding: 1.5rem clamp(1rem, 3vw, 2.5rem) 3rem;
  }

  h1 {
    margin: 0 0 1.25rem;
    font-size: clamp(2rem, 5vw, 3.25rem);
    font-weight: 900;
    font-style: italic;
    letter-spacing: -0.03em;
    line-height: 1;
    transform: skewX(-8deg);
    transform-origin: left bottom;
  }

  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 17rem;
    gap: 1.5rem;
    align-items: start;
  }

  .panel {
    border: 6px solid var(--ink);
    background: var(--paper);
    display: grid;
    place-items: center;
    min-height: min(70dvh, 34rem);
    padding: 0.75rem;
  }

  /* Screentone: the empty panel is printed with halftone dots. */
  .panel.empty {
    background-image: radial-gradient(var(--tone) 22%, transparent 24%);
    background-size: 9px 9px;
  }

  canvas {
    display: block;
    max-width: 100%;
    max-height: 70dvh;
    width: auto;
    height: auto;
    touch-action: none;
    cursor: crosshair;
  }

  canvas[hidden] { display: none; }

  .drop {
    background: var(--paper);
    border: 3px solid var(--ink);
    padding: 1.5rem 1.75rem;
    max-width: 24rem;
  }

  .drop-title {
    margin: 0 0 1rem;
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.25;
  }

  .formats { margin: 0.75rem 0 0; color: var(--muted); font-size: 0.875rem; }

  .controls { display: grid; gap: 1.1rem; }

  label { display: grid; gap: 0.35rem; font-weight: 700; }

  input[type='range'] { width: 100%; accent-color: var(--accent); }

  .hint, .privacy { margin: 0; color: var(--muted); font-size: 0.9rem; }

  .privacy { border-top: 3px solid var(--ink); padding-top: 0.75rem; color: var(--ink); font-weight: 700; }

  .backend { margin: 1.5rem 0 0; color: var(--muted); font-size: 0.8rem; }

  .message { margin: 0; padding: 0.75rem; border: 3px solid var(--ink); font-weight: 700; }

  .export { display: grid; gap: 0.6rem; justify-items: start; }

  .progress { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }

  .row { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }

  button {
    font: inherit;
    font-weight: 700;
    padding: 0.55rem 1rem;
    border: 3px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
  }

  button.primary { background: var(--ink); color: var(--paper); }

  button.link { border-color: transparent; padding-inline: 0; text-decoration: underline; color: var(--accent); }

  button:disabled { opacity: 0.45; cursor: default; }

  @media (max-width: 52rem) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    .panel { min-height: 50dvh; border-width: 4px; padding: 0.5rem; }
  }
</style>
