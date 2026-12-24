<script lang="ts">
  import { onMount } from 'svelte';
  import type { PlateClient } from '../../core/contract';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { t } from '../../core/i18n';
  import { createPlateClient, followPlate, type PlateAnswer } from '../../core/plate';
  import { acceptStill, decodeStill, fileFromEvent } from '../../core/still';
  import { takeSharedFile } from '../../pwa/shared';
  import { prepareDrawing, type Drawing } from './drawing';
  import { LINK_PREFIX, decodeLink } from '../../core/link';
  import { RANGES, projectFromLink } from './link';
  import { defaultProject, frameSize, plateRequest, type AcstaProject } from './project';
  import { createRenderer, nextScale, type AcstaRenderer, type PieceData } from './renderer';

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SPIN = 0.6; // radians per second
  const TURN_PER_PIXEL = 0.01;
  const PITCH_PER_PIXEL = 0.2;

  let project = $state.raw<AcstaProject>(defaultProject(reducedMotion));

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let renderer: AcstaRenderer | null = null;
  let client = $state.raw<PlateClient | null>(null);
  let drawing = $state.raw<Drawing | null>(null);
  let drawingNumber = 0; // tells an answer for this drawing from one for the drawing before it
  let piece = $state.raw<PieceData | null>(null); // the last plate cut, which stays on screen while the next is
  let pieceVersion = 0;
  let view = $state({ width: 0, height: 0 }); // the room for the preview, in CSS pixels
  let spun = 0; // how far the piece has turned by itself since the project's angle

  let dropping = $state(0);
  let message = $state('');
  let noWebgl = $state(false);
  let noCore = $state(false);
  let gpuLost = $state(false);
  let cutFailed = $state(false);

  const frame = $derived(frameSize(project.frame));
  // The preview keeps the frame's shape, as large as the room allows and never finer than an export.
  const shown = $derived.by(() => {
    const k = Math.min(view.width / frame.width, view.height / frame.height, 1);
    return { width: Math.max(1, Math.floor(frame.width * k)), height: Math.max(1, Math.floor(frame.height * k)) };
  });
  const bridges = $derived(piece?.plate.bridges ?? 0);

  // ---------- the plate ----------

  const ask = $derived(client ? followPlate(client, onPlate) : null);
  const request = $derived(drawing ? JSON.stringify(plateRequest(project, drawing)) : null);

  $effect(() => {
    if (drawing && request) ask?.(String(drawingNumber), JSON.parse(request), drawing.alpha);
  });

  function onPlate(key: string, answer: PlateAnswer | null) {
    if (!drawing || key !== String(drawingNumber)) return;
    cutFailed = !answer?.result.ok;
    if (!answer?.result.ok || !answer.field) return;
    piece = { art: drawing.art, field: answer.field, plate: answer.result };
    renderer?.setPiece(piece);
    pieceVersion++;
    message = '';
  }

  // ---------- drawing ----------

  /** The project at the angle on screen. */
  const atThisMoment = (): AcstaProject => (spun ? { ...project, turn: project.turn + spun } : project);

  function startDrawing(): () => void {
    let last = 0;
    let scale = 1;
    let drawn = '';
    let moving = false;
    let raf = requestAnimationFrame(function tick(now) {
      raf = requestAnimationFrame(tick);
      const elapsed = now - last;
      last = now;
      if (!renderer || !piece || gpuLost || view.width === 0) return;
      if (project.spinning && !drag) spun += (Math.min(elapsed, 100) / 1000) * SPIN;
      const p = atThisMoment();
      const size = { width: Math.round(shown.width * devicePixelRatio), height: Math.round(shown.height * devicePixelRatio) };
      const fit = Math.min(1, frame.width / size.width);
      const now_ = JSON.stringify([p, size, pieceVersion]);
      if (now_ !== drawn) {
        if (moving) scale = nextScale(scale, elapsed);
        renderer.draw(p, size, { samples: 2, scale: fit * scale });
        moving = true;
        drawn = now_;
      } else if (moving) {
        // The first frame after a movement: full resolution, then better with every frame.
        renderer.draw(p, size, { samples: 2, scale: fit });
        moving = false;
      } else {
        renderer.refine();
      }
    });
    return () => cancelAnimationFrame(raf);
  }

  // ---------- turning ----------

  let drag: { id: number; x: number; y: number; from: AcstaProject } | null = null;

  function clampPitch(pitch: number) {
    return Math.min(RANGES.pitch[1], Math.max(RANGES.pitch[0], pitch));
  }

  function turned(from: AcstaProject, dx: number, dy: number): AcstaProject {
    return { ...from, turn: from.turn + dx * TURN_PER_PIXEL, pitch: clampPitch(from.pitch + dy * PITCH_PER_PIXEL) };
  }

  /** Makes the angle on screen the project's own, so that whatever turns the piece next starts from it. */
  function settleTurn() {
    project = atThisMoment();
    spun = 0;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || drag) return;
    canvas.setPointerCapture(e.pointerId);
    settleTurn();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: project };
  }

  function onPointerMove(e: PointerEvent) {
    if (drag?.id === e.pointerId) project = turned(drag.from, e.clientX - drag.x, e.clientY - drag.y);
  }

  function onPointerEnd(e: PointerEvent) {
    if (drag?.id === e.pointerId) drag = null;
  }

  function onCanvasKey(e: KeyboardEvent) {
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (!step) return;
    e.preventDefault();
    settleTurn();
    project = turned(project, step[0], step[1]);
  }

  function toggleSpin() {
    settleTurn();
    project = { ...project, spinning: !project.spinning };
  }

  // ---------- preset links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const next = text && projectFromLink(text, project, { reducedMotion });
    if (next) project = next;
  }

  // ---------- input ----------

  async function openFile(file: File | null) {
    if (!file) return;
    if (!acceptStill(file.type)) {
      message = t('acsta.unsupported');
      return;
    }
    if (!renderer) return;
    message = t('acsta.opening');
    try {
      const image = await decodeStill(file);
      const next = prepareDrawing(image);
      image.close();
      if (!next) {
        message = t('acsta.empty');
        return;
      }
      drawingNumber++;
      drawing = next;
    } catch {
      message = t('acsta.decodeFailed');
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dropping = 0;
    openFile(fileFromEvent(e));
  }

  function onPaste(e: ClipboardEvent) {
    const file = fileFromEvent(e);
    if (file) {
      e.preventDefault();
      openFile(file);
    }
  }

  onMount(() => {
    renderer = createRenderer(canvas);
    if (!renderer) noWebgl = true;
    else {
      renderer.onLost(() => (gpuLost = true));
      renderer.onRestored(() => {
        gpuLost = false;
        pieceVersion++;
      });
    }
    createPlateClient().then((c) => (c ? (client = c) : (noCore = true)));
    readHashLink();
    takeSharedFile().then((file) => file && openFile(file));
    const stop = startDrawing();
    return () => {
      stop();
      renderer?.dispose();
    };
  });
</script>

<svelte:window
  ondragover={(e) => e.preventDefault()}
  ondragenter={() => dropping++}
  ondragleave={() => (dropping = Math.max(0, dropping - 1))}
  ondrop={onDrop}
  onpaste={onPaste}
/>

<main class="acsta" class:ready={piece !== null}>
  <header class="topbar">
    <h1>{t('acsta.title')}</h1>
    {#if piece === null}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('acsta.preview')}>
    <div class="view" bind:clientWidth={view.width} bind:clientHeight={view.height}>
      {#if noWebgl}
        <p class="message">{t('acsta.noWebgl')}</p>
      {:else if noCore}
        <p class="message">{t('acsta.noCore')}</p>
      {:else if gpuLost}
        <p class="message">{t('acsta.lost')}</p>
      {/if}
      <!-- The canvas turns the piece: drag it, or use the arrow keys. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <canvas
        bind:this={canvas}
        hidden={piece === null || noWebgl || gpuLost}
        tabindex="0"
        aria-label={t('acsta.turnHint')}
        style:width={`${shown.width}px`}
        style:height={`${shown.height}px`}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerEnd}
        onpointercancel={onPointerEnd}
        onkeydown={onCanvasKey}
      ></canvas>
      {#if piece === null && !noWebgl && !noCore}
        <div class="drop">
          <p class="drop-title">{t('acsta.drop')}</p>
          <button type="button" class="primary" onclick={() => fileInput.click()}>{t('acsta.chooseFile')}</button>
          <p class="formats">{t('acsta.formats')}</p>
          <p class="privacy">{t('acsta.privacy')}</p>
        </div>
      {/if}
    </div>
    {#if dropping > 0}<div class="dropping" aria-hidden="true">{t('acsta.dropHere')}</div>{/if}
    <div class="bar">
      <button type="button" aria-pressed={project.spinning} disabled={piece === null} onclick={toggleSpin}>{t('acsta.turn')}</button>
      <button type="button" onclick={() => fileInput.click()}>{t('acsta.openAnother')}</button>
      <div class="status" role="status">
        {#if message}<p>{message}</p>{/if}
        {#if cutFailed}<p>{t('acsta.cutFailed')}</p>{/if}
        {#if piece && drawing?.opaque}<p>{t('acsta.opaque')}</p>{/if}
        {#if bridges === 1}<p>{t('acsta.bridgesOne')}</p>{:else if bridges > 1}<p>{t('acsta.bridges').replace('{n}', String(bridges))}</p>{/if}
      </div>
    </div>
  </section>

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
  /* As the riso page: a large preview on the left, controls in a scrolling column on the right, a bar under the
     preview. Narrow screens stack the controls under it. */
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas: 'top' 'stage';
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

  /* The title printed on clear acrylic: its shadow lies on the table behind it. */
  h1 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: -0.02em;
    line-height: 1;
    color: #0c6b63;
    text-shadow: 5px 4px 0 #cfe6e0;
  }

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
    overflow: hidden;
    display: grid;
    place-items: center;
  }

  canvas { display: block; grid-area: 1 / 1; cursor: grab; touch-action: none; }
  canvas:active { cursor: grabbing; }
  canvas[hidden] { display: none; }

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
  .privacy { margin: 0; font-size: 0.9rem; font-weight: 700; }

  .dropping {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, #2fb5a5 35%, transparent);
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

  .status { margin-left: auto; color: var(--muted); font-size: 0.9rem; }
  .status p { margin: 0; }

  .message { grid-area: 1 / 1; margin: 0; max-width: 30rem; padding: 0.75rem; border: 3px solid var(--ink); background: var(--paper); font-weight: 700; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.acsta button) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.acsta button:hover:not(:disabled)), :global(.acsta button:active:not(:disabled)),
  :global(.acsta button.selected), :global(.acsta button.primary), :global(.acsta button[aria-pressed='true']) {
    background: var(--ink);
    color: var(--paper);
  }

  :global(.acsta button:disabled) { opacity: 0.4; cursor: default; }

  @media (max-width: 52rem) {
    main { height: auto; grid-template-rows: none; }
    .view { height: 62dvh; flex: none; }
  }
</style>
