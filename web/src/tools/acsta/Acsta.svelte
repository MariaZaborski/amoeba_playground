<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { PlateClient } from '../../core/contract';
  import DemoStrip from '../../core/DemoStrip.svelte';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import { demoFile, wantsDemo } from '../../core/demo';
  import demoPicture from '../../core/demo/tachie.png';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { exportAnimated, measureAnimated } from '../../core/export/animated';
  import { animatedBytes, defaultSettings, mp4Bytes, type ExportSettings } from '../../core/export/estimate';
  import { canvasToPng, estimateZipBytes, exportFrames } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type ExportResult, type VideoCodecChoice } from '../../core/export/mp4';
  import { createHistory, undoKey } from '../../core/history';
  import KitDialog from '../../core/print/KitDialog.svelte';
  import type { KitSource } from '../../core/print/maker';
  import { loadSettings, nameOf, saveSettings } from '../../core/print/settings';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { t } from '../../core/i18n';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { createPlateClient, followPlate, type PlateAnswer } from '../../core/plate';
  import { acceptStill, decodeStill, fileFromEvent, probeSize } from '../../core/still';
  import { takeSharedFile } from '../../pwa/shared';
  import { prepareDrawing, withBack, type Drawing } from './drawing';
  import Controls from './Controls.svelte';
  import { exportFormats, exportTiming } from './export';
  import { FILES, KIT_CHECKS, PROFILES, acstaJob, defaultKit, profileOf, sourceCrop, type AcstaKit, type ProfileId } from './kit';
  import KitOptions from './KitOptions.svelte';
  import { RANGES, linkJson, projectFromLink } from './link';
  import { defaultProject, frameSize, plateRequest, stepTo, type AcstaProject } from './project';
  import { createRenderer, nextScale, type AcstaRenderer, type PieceData } from './renderer';
  import { maskBytes } from './white';
  import WhiteBrush from './WhiteBrush.svelte';

  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SPIN = 0.6; // radians per second
  const TURN_PER_PIXEL = 0.01;
  const PITCH_PER_PIXEL = 0.2;
  const FRAME_SAMPLES = 24;
  const STILL_SAMPLES = 64;
  /** For the smoke script, which has no GPU: exports are a third of the size, with one sample per frame. */
  const draft = new URLSearchParams(location.search).has('draft');

  const initial = defaultProject(reducedMotion);
  let project = $state.raw<AcstaProject>(initial);
  let committed = $state.raw<AcstaProject>(initial); // the project as of the last undo step
  const history = createHistory<AcstaProject>();
  let canUndo = $state(false);
  let canRedo = $state(false);

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let extraInput: HTMLInputElement;
  let extraFor: 'back' | 'base' = 'back';
  let renderer: AcstaRenderer | null = null;
  let client = $state.raw<PlateClient | null>(null);
  interface Source { file: File; natural: { width: number; height: number } }
  type OpenDrawing = Drawing & Source & { number: number };
  let drawing = $state.raw<OpenDrawing | null>(null);
  let backDrawing = $state.raw<OpenDrawing | null>(null); // the back's own, if it has one
  let basePicture = $state.raw<(Source & { art: OffscreenCanvas }) | null>(null);
  let whiteMask = $state.raw<OffscreenCanvas | null>(null);
  let brushOpen = $state(false);
  let piece = $state.raw<PieceData | null>(null); // the last plate cut, which stays on screen while the next is
  let answered = $state(''); // the request `piece` answers
  let pieceVersion = 0;
  let view = $state({ width: 0, height: 0 }); // the room for the preview, in CSS pixels
  let spun = 0; // how far the piece has turned by itself since the project's angle

  let opened = 0; // files opened so far; only the last one counts
  let opening = $state(false);
  let isDemo = $state(false); // the open drawing is the app's own
  let demoComing = $state(wantsDemo());
  let dropping = $state(0);
  let message = $state('');
  let noWebgl = $state(false);
  let noCore = $state(false);
  let gpuLost = $state(false);
  let cutFailed = $state(false);

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>(defaultSettings(1, 1));
  let codecs = $state<VideoCodecChoice[]>([]);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let estimateAbort: AbortController | null = null; // stops the estimate that is drawing on the canvas
  let progress = $state<{ done: number; total: number } | null>(null);
  let exportAbort: AbortController | null = null;

  const KIT_KEY = 'amoeba-kit-acsta';
  let kitOpen = $state(false);
  let kit = $state.raw<AcstaKit>(loadSettings(KIT_KEY, defaultKit(), KIT_CHECKS));
  let kitName = $state('');

  let linkNote = $state('');
  let otherTool = $state<string | null>(null); // where another tool's link opened here belongs
  let linkToCopy = $state<string | null>(null); // shown for copying by hand when the clipboard refused

  const frame = $derived(frameSize(project.frame));
  // The preview keeps the frame's shape, as large as the room allows and never finer than an export.
  const shown = $derived.by(() => {
    const k = Math.min(view.width / frame.width, view.height / frame.height, 1);
    return { width: Math.max(1, Math.floor(frame.width * k)), height: Math.max(1, Math.floor(frame.height * k)) };
  });
  const busy = $derived(progress !== null); // an export is drawing
  // From opening the export dialog to the end of the export, the canvas is the export's and the piece stays as it is.
  // So it does while the print kit or the white brush is open.
  const locked = $derived(exportOpen || kitOpen || brushOpen || busy);
  const exportSize = $derived(draft ? { width: frame.width / 3, height: frame.height / 3 } : frame);
  const bridges = $derived(piece?.plate.bridges ?? 0);

  // ---------- project changes and undo ----------

  function preview(next: AcstaProject) {
    project = next;
  }

  function commit(next: AcstaProject) {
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
    if (locked) return;
    const step = history.undo();
    if (step?.kind === 'project') goTo(stepTo(step.before, step.after, project));
  }

  function redo() {
    if (locked) return;
    const step = history.redo();
    if (step?.kind === 'project') goTo(stepTo(step.after, step.before, project));
  }

  function goTo(next: AcstaProject) {
    if (next.turn !== project.turn) spun = 0;
    project = committed = next;
    syncHistory();
  }

  function onKey(e: KeyboardEvent) {
    const action = undoKey(e);
    if (!action) return;
    e.preventDefault();
    if (action === 'undo') undo();
    else redo();
  }

  // ---------- the plate ----------

  // What the plate is cut from. An undone choice of the back's picture may come back after the picture is gone.
  const back = $derived(project.back === 'own' && !backDrawing ? 'same' : project.back);
  const ownBack = $derived(back === 'own' ? backDrawing : null);
  const sides = $derived(drawing && ownBack ? withBack(drawing, ownBack) : null);
  const shape = $derived(drawing && { number: `${drawing.number}.${ownBack?.number ?? 0}`, art: drawing.art, back: sides?.back ?? null, grid: sides?.grid ?? drawing.grid, quickGrid: sides?.quickGrid ?? drawing.quickGrid });

  const ask = $derived(client ? followPlate(client, onPlate) : null);
  // A slider that is still moving asks for a quicker plate; letting go asks for the final one.
  const sliding = $derived(shape !== null && JSON.stringify(plateRequest(project, shape.grid)) !== JSON.stringify(plateRequest(committed, shape.grid)));
  const grid = $derived(sliding ? shape?.quickGrid : shape?.grid);
  // The drawings' numbers and the request: the first tells an answer for this drawing from one for the drawing before.
  const wanted = $derived(grid ? `${shape!.number} ${JSON.stringify(plateRequest(project, grid))}` : null);
  // From choosing a file until its plate is cut, or cannot be.
  const waiting = $derived(opening || (shape !== null && !noCore && !cutFailed && !answered.startsWith(`${shape.number} `)));
  const ready = $derived(piece !== null && answered === wanted && !sliding && !opening);

  $effect(() => {
    if (grid && wanted) ask?.(wanted, JSON.parse(wanted.slice(wanted.indexOf(' '))), grid.alpha);
  });

  function onPlate(key: string, answer: PlateAnswer | null) {
    if (!shape || !key.startsWith(`${shape.number} `)) return;
    cutFailed = !answer?.result.ok;
    if (!answer?.result.ok || !answer.field) return;
    piece = { art: shape.art, back: shape.back, field: answer.field, plate: answer.result };
    renderer?.setPiece(piece);
    answered = key;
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
      if (locked) drawn = '';
      if (!renderer || !piece || gpuLost || view.width === 0 || locked) return;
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

  /** Makes the angle on screen the project's own, without an undo step: the piece turned there by itself. */
  function settleTurn() {
    const { turn } = atThisMoment();
    project = { ...project, turn };
    committed = { ...committed, turn };
    spun = 0;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0 || drag || locked) return;
    canvas.setPointerCapture(e.pointerId);
    settleTurn();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: project };
  }

  function onPointerMove(e: PointerEvent) {
    if (drag?.id === e.pointerId) project = turned(drag.from, e.clientX - drag.x, e.clientY - drag.y);
  }

  function onPointerEnd(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    drag = null;
    commit(project);
  }

  function onCanvasKey(e: KeyboardEvent) {
    const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
    if (!step || locked) return;
    e.preventDefault();
    settleTurn();
    commit(turned(project, step[0], step[1]));
  }

  function toggleSpin() {
    settleTurn();
    commit({ ...project, spinning: !project.spinning });
  }

  // ---------- preset links ----------

  // A link that arrives during an export is read when it ends.
  $effect(() => {
    if (!locked) untrack(readHashLink);
  });

  async function readHashLink() {
    const { hash } = location;
    if (!hash.startsWith(LINK_PREFIX) || locked) return;
    const text = await decodeLink(hash);
    if (locked) return;
    window.history.replaceState(null, '', location.pathname + location.search);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'acsta' ? tool : null;
    otherTool = other && `/${other}/${hash}`;
    const next = text && !other ? projectFromLink(text, project, { reducedMotion }) : null;
    if (next) {
      spun = 0;
      commit(next);
    }
    if (other) linkNote = t('link.forTool').replace('{tool}', t(`${other}.title`));
    else linkNote = t(!next ? 'acsta.link.broken' : drawing ? 'acsta.link.applied' : 'acsta.link.waiting');
  }

  async function copyLink() {
    const url = `${location.origin}${location.pathname}${LINK_PREFIX}${await encodeLink(linkJson(atThisMoment()))}`;
    try {
      await navigator.clipboard.writeText(url);
      linkToCopy = null;
      linkNote = t('acsta.link.copied');
    } catch {
      linkToCopy = url;
      linkNote = t('acsta.link.copyFailed');
    }
  }

  // ---------- print kit ----------

  // The drawing in its own file, at the file's full size.
  const art = $derived(drawing && sourceCrop(drawing.crop, drawing.natural));
  const backArt = $derived(ownBack && sourceCrop(ownBack.crop, ownBack.natural));
  const base = $derived(project.piece === 'standee' ? basePicture : null);
  const pictures = $derived.by(() => {
    if (!drawing || !art) return null;
    const size = ({ width, height }: { width: number; height: number }) => ({ width, height });
    // Without white, one print shows on both sides.
    const twice = back === 'same' && project.white > 0;
    const sources: KitSource[] = [{ file: drawing.file, crop: art }];
    if (ownBack && backArt) sources.push({ file: ownBack.file, crop: backArt });
    else if (twice) sources.push({ file: drawing.file, crop: art, mirrored: true });
    if (base) sources.push({ file: base.file, crop: { x: 0, y: 0, ...base.natural } });
    if (whiteMask) sources.push({ pixels: maskBytes(whiteMask) });
    return { sources, sizes: { art: size(art), back: backArt ? size(backArt) : twice ? size(art) : null, baseArt: base && size(base.natural), whiteMask: whiteMask && size(whiteMask) } };
  });
  const smalls = $derived(shape ? [shape.grid.alpha] : []);

  function setKit(next: AcstaKit) {
    kit = next;
    saveSettings(KIT_KEY, next);
  }

  // ---------- export ----------

  /** Draws the project as it was when the export or estimate started, until the signal is aborted. */
  type Draw = (turn: number, samples: number) => Promise<void>;

  function drawer(signal: AbortSignal): Draw {
    const p = atThisMoment();
    const size = exportSize;
    return (turn, samples) => {
      if (!renderer) throw new Error('the graphics are not available');
      return renderer.drawClean({ ...p, turn }, size, draft ? 1 : samples, signal);
    };
  }

  async function openExport() {
    if (!ready || locked) return;
    settleTurn();
    const formats = exportFormats(project);
    const format = formats.includes(exportSettings.format) ? exportSettings.format : formats[0];
    exportSettings = { ...defaultSettings(exportSize.width, exportSize.height), format };
    exportOpen = true;
    codecs = await encodableCodecs(exportSize.width, exportSize.height);
  }

  // The estimate follows the settings, a moment after they stop changing.
  $effect(() => {
    if (!exportOpen) return;
    const settings = $state.snapshot(exportSettings);
    const abort = (estimateAbort = new AbortController());
    estimate = { busy: true, bytes: untrack(() => estimate.bytes) };
    const timer = setTimeout(async () => {
      const bytes = await estimateBytes(drawer(abort.signal), settings).catch(() => null);
      if (!abort.signal.aborted) estimate = { busy: false, bytes };
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  });

  async function estimateBytes(draw: Draw, settings: ExportSettings): Promise<number | null> {
    const timing = exportTiming(project, settings.format);
    if (settings.format === 'mp4') {
      const { codec, quality } = settings.mp4;
      return mp4Bytes({ codec, quality, ...exportSize, durationUs: timing.durationUs, soundBytes: 0 });
    }
    await draw(timing.turnAt(0), 2);
    if (settings.format === 'frame') return (await canvasToPng(canvas)).size;
    const count = timing.frameTimes.length;
    if (settings.format === 'zip') return estimateZipBytes((await canvasToPng(canvas)).size, count);
    const look = settings.format === 'gif' ? settings.gif : animatedLook(settings.apng);
    const samples = await measureAnimated({ canvas, frameCount: count, drawAny: (i) => draw(timing.turnAt(i), 2), format: settings.format === 'gif' ? 'gif' : 'apng', ...look });
    return samples ? animatedBytes(samples, count) + 1000 : null;
  }

  const animatedLook = ({ lossless, colors, dither, scale }: ExportSettings['apng']) => ({ colors: lossless ? 0 : colors, dither, scale });

  function startExport() {
    if (busy) return;
    const abort = (exportAbort = new AbortController());
    const { signal } = abort;
    const settings = $state.snapshot(exportSettings);
    const timing = exportTiming(project, settings.format);
    const frameCount = timing.frameTimes.length;
    const drawAt = drawer(signal);
    const draw = (i: number) => drawAt(timing.turnAt(i), FRAME_SAMPLES);
    const drawAny = (i: number) => drawAt(timing.turnAt(i), 2); // to choose a palette from
    const common = { canvas, frameCount, frameTimes: timing.frameTimes, durationUs: timing.durationUs, draw, onProgress, signal };
    const run = (make: () => Promise<ExportResult>, fileName: string, total = frameCount) => runExport(abort, drawAt, make, fileName, total);
    if (settings.format === 'mp4') {
      run(() => exportMp4({ ...common, codec: settings.mp4.codec, quality: settings.mp4.quality }), 'acsta-turn.mp4');
    } else if (settings.format === 'gif') {
      run(() => exportAnimated({ ...common, drawAny, format: 'gif', ...settings.gif }), 'acsta-turn.gif');
    } else if (settings.format === 'apng') {
      run(() => exportAnimated({ ...common, drawAny, format: 'apng', ...animatedLook(settings.apng) }), 'acsta-turn.png');
    } else if (settings.format === 'zip') {
      run(() => exportFrames(common), 'acsta-turn-15fps.zip');
    } else {
      run(async () => {
        await drawAt(project.turn, STILL_SAMPLES);
        return { ok: true, blob: await canvasToPng(canvas) };
      }, 'acsta.png', 1);
    }
  }

  const onProgress = (done: number, total: number) => (progress = { done, total });

  async function runExport(abort: AbortController, draw: Draw, make: () => Promise<ExportResult>, fileName: string, total: number) {
    estimateAbort?.abort(); // it draws on the same canvas
    progress = { done: 0, total };
    exportOpen = false;
    message = '';
    let result: ExportResult;
    try {
      await draw(project.turn, 1); // the encoders take their size from the canvas
      result = await make();
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    }
    progress = null;
    exportAbort = null;
    if (abort.signal.aborted) return;
    if (result.ok) save(result.blob, fileName);
    else if (result.reason === 'unsupported') message = t('impact.exportUnsupported');
    else if (result.reason === 'failed') message = t('impact.exportFailed');
    else if (result.reason === 'tooLarge') message = t('impact.tooLargeStill');
  }

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  // ---------- input ----------

  async function openFile(file: File | null, demo = false) {
    if (!file || locked) return;
    if (!acceptStill(file.type)) {
      message = t('acsta.unsupported');
      return;
    }
    if (!renderer) return;
    await reading(async (number) => {
      const next = await readDrawing(file, number);
      if (!next || number !== opened) return;
      drawing = next;
      isDemo = demo;
      // The back and the painted white belong to the drawing before.
      backDrawing = null;
      whiteMask = null;
      showExtras();
      if (project.back === 'own') commit({ ...project, back: 'same' });
      kitName = nameOf(file);
      if (linkNote === t('acsta.link.waiting')) linkNote = demo ? t('acsta.link.applied') : '';
    });
  }

  async function openDemo() {
    try {
      const file = await demoFile(demoPicture, 'demo.png');
      if (!opened) await openFile(file, true);
    } catch (e) {
      console.warn('The demo could not be opened.', e);
    }
    demoComing = false;
  }

  /** Runs `read` as the newest file being opened, and says when that fails. */
  async function reading(read: (number: number) => Promise<void>) {
    const number = ++opened;
    opening = true;
    message = '';
    cutFailed = false;
    try {
      await read(number);
    } catch {
      if (number === opened) message = t('acsta.decodeFailed');
    } finally {
      if (number === opened) opening = false;
    }
  }

  /** Null, with a message, when nothing in the picture is visible. */
  async function readDrawing(file: File, number: number): Promise<OpenDrawing | null> {
    const natural = await probeSize(file);
    const image = await decodeStill(file, async () => natural);
    const next = prepareDrawing(image);
    image.close();
    if (!next && number === opened) message = t('acsta.empty');
    return next && { ...next, number, file, natural };
  }

  function chooseExtra(which: 'back' | 'base') {
    extraFor = which;
    extraInput.click();
  }

  async function openExtra(file: File | null) {
    if (!file || locked || !drawing) return;
    if (!acceptStill(file.type)) {
      message = t('acsta.unsupported');
      return;
    }
    const which = extraFor;
    await reading(async (number) => {
      if (which === 'back') {
        const next = await readDrawing(file, number);
        if (!next || number !== opened) return;
        backDrawing = next;
        commit({ ...project, back: 'own' });
        return;
      }
      const natural = await probeSize(file);
      const image = await decodeStill(file, async () => natural);
      const canvas = new OffscreenCanvas(image.width, image.height);
      canvas.getContext('2d')!.drawImage(image, 0, 0);
      image.close();
      if (number !== opened) return;
      basePicture = { art: canvas, file, natural };
      showExtras();
    });
  }

  function showExtras() {
    renderer?.setExtras({ mask: whiteMask, baseArt: basePicture?.art ?? null });
    pieceVersion++;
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
    window.addEventListener('hashchange', readHashLink);
    takeSharedFile().then((file) => {
      if (!file && demoComing) return openDemo();
      demoComing = false;
      if (file) openFile(file);
    });
    const stop = startDrawing();
    return () => {
      stop();
      window.removeEventListener('hashchange', readHashLink);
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
  onkeydown={onKey}
/>

<main class="acsta" class:ready={piece !== null}>
  <header class="topbar">
    <h1>{t('acsta.title')}</h1>
    <div class="tools">
      <button type="button" onclick={undo} disabled={!canUndo || busy} title={t('acsta.undoKeys')}>{t('acsta.undo')}</button>
      <button type="button" onclick={redo} disabled={!canRedo || busy} title={t('acsta.redoKeys')}>{t('acsta.redo')}</button>
      {#if !progress}
        <button type="button" disabled={!ready} onclick={() => (kitOpen = true)}>{t('kit.open')}</button>
        <button type="button" class="primary export" disabled={!ready} onclick={openExport}>{t('impact.export')}</button>
      {/if}
    </div>
    {#if piece === null || isDemo}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('acsta.preview')}>
    {#if isDemo}<DemoStrip open={() => fileInput.click()} formats={t('acsta.formats')} disabled={busy} />{/if}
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
        class:clear={project.background === 'transparent'}
        hidden={piece === null || noWebgl || gpuLost}
        tabindex="0"
        aria-label={t('acsta.turnHint')}
        style:width={`${shown.width}px`}
        style:height={`${shown.height}px`}
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerEnd}
        onpointercancel={onPointerEnd}
        onlostpointercapture={onPointerEnd}
        onkeydown={onCanvasKey}
      ></canvas>
      {#if piece === null && !noWebgl && !noCore && !demoComing}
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
      <button type="button" aria-pressed={project.spinning} disabled={piece === null || busy} onclick={toggleSpin}>{t('acsta.turn')}</button>
      {#if !isDemo}<button type="button" disabled={busy} onclick={() => fileInput.click()}>{t('acsta.openAnother')}</button>{/if}
      {#if progress}
        <ProgressBar
          {...progress}
          label={t('impact.exporting').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
          onstop={() => exportAbort?.abort()}
        />
      {/if}
      <div class="status" role="status">
        {#if waiting}<p>{t('acsta.opening')}</p>{/if}
        {#if message}<p>{message}</p>{/if}
        {#if cutFailed}<p>{t('acsta.cutFailed')}</p>{/if}
        {#if piece && drawing?.opaque}<p>{t('acsta.opaque')}</p>{/if}
        {#if bridges === 1}<p>{t('acsta.bridgesOne')}</p>{:else if bridges > 1}<p>{t('acsta.bridges').replace('{n}', String(bridges))}</p>{/if}
      </div>
    </div>
  </section>

  <aside class="controls">
    <Controls
      {project}
      {back}
      stand={piece?.plate.stand ?? null}
      disabled={busy}
      hasDrawing={drawing !== null}
      backFile={backDrawing?.file.name ?? null}
      baseFile={basePicture?.file.name ?? null}
      painted={whiteMask !== null}
      onpreview={preview}
      oncommit={commit}
      onpicture={chooseExtra}
      onbrush={() => (brushOpen = true)}
      onbareBase={() => {
        basePicture = null;
        showExtras();
      }}
    />
    <fieldset class="group">
      <legend>{t('acsta.share')}</legend>
      <div class="row"><button type="button" onclick={copyLink}>{t('acsta.link.copy')}</button></div>
      <p class="note">{t('acsta.link.copyHint')}</p>
      {#if linkToCopy}
        <input class="link" type="text" readonly value={linkToCopy} aria-label={t('acsta.link.copy')} onfocus={(e) => e.currentTarget.select()} />
      {/if}
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('acsta.privacy')}</p>
  </aside>

  <ExportDialog
    bind:open={exportOpen}
    bind:settings={exportSettings}
    {codecs}
    hasSound={false}
    width={exportSize.width}
    height={exportSize.height}
    frameNumber={null}
    linesHere={false}
    {estimate}
    onexport={startExport}
    formats={exportFormats(project)}
  />

  {#if drawing}
    <WhiteBrush
      bind:open={brushOpen}
      art={drawing.art}
      mask={whiteMask}
      onchange={(next) => {
        whiteMask = next;
        showExtras();
      }}
    />
  {/if}

  {#if shape && pictures}
    <KitDialog
      bind:open={kitOpen}
      bind:name={kitName}
      profiles={Object.keys(PROFILES)}
      profile={profileOf(kit)}
      onprofile={(id) => setKit({ ...kit, ...PROFILES[id as ProfileId] })}
      fileTypes={FILES}
      chosen={kit.files}
      onfiles={(files) => setKit({ ...kit, files: files as AcstaKit['files'] })}
      job={acstaJob(project, kit, kitName, shape, pictures.sizes)}
      {smalls}
      sources={pictures.sources}
    >
      {#snippet options()}<KitOptions {kit} standee={project.piece === 'standee'} onchange={setKit} />{/snippet}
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
  <input
    bind:this={extraInput}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    hidden
    onchange={(e) => {
      openExtra(fileFromEvent(e));
      extraInput.value = '';
    }}
  />
</main>

<style>
  /* As the riso page: a large preview on the left, controls in a scrolling column on the right, a bar under the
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
    overflow: hidden;
    display: grid;
    place-items: center;
  }

  canvas { display: block; grid-area: 1 / 1; cursor: grab; touch-action: none; }
  /* Squares behind a transparent picture. */
  canvas.clear { background: repeating-conic-gradient(#fff 0 25%, #dcdbd6 0 50%) 0 0 / 1.5rem 1.5rem; }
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

  .link { width: 100%; font: inherit; font-size: 0.8rem; }
  .link-note { margin: 0; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
  .controls .privacy { border-top: 3px solid var(--ink); padding-top: 0.75rem; }

  :global(.acsta .frozen) { display: grid; gap: 1rem; margin: 0; padding: 0; border: 0; min-width: 0; }
  :global(.acsta .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.acsta legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.acsta .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.acsta .group label.check) { grid-template-columns: auto 1fr; align-items: baseline; gap: 0.5rem; }
  :global(.acsta input[type='checkbox']) { accent-color: var(--ink); }
  :global(.acsta select) { font: inherit; width: 100%; padding: 0.3rem; border: 2px solid var(--ink); background: var(--paper); }
  :global(.acsta .group label.color) { grid-template-columns: auto 1fr; align-items: center; gap: 0.6rem; }
  :global(.acsta input[type='color']) { width: 3rem; height: 2.2rem; padding: 0; border: 2px solid var(--ink); background: none; cursor: pointer; }
  :global(.acsta .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.acsta .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.acsta .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.acsta .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  /* Sliders as on the riso page: a hatched track, solid ink up to the value, with a square ink thumb. */
  :global(.acsta input[type='range']) { appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; overflow: hidden; cursor: pointer; }
  :global(.acsta input[type='range']:disabled) { opacity: 0.35; cursor: default; }
  :global(.acsta input[type='range']::-webkit-slider-runnable-track) { height: 1rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.acsta input[type='range']::-moz-range-track) { height: 0.75rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.acsta input[type='range']::-webkit-slider-thumb) { appearance: none; width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }
  :global(.acsta input[type='range']::-moz-range-thumb) { width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; border-radius: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }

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
    main { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'top' 'stage' 'side'; }
    .view { height: 62dvh; flex: none; }
    .controls { overflow: visible; border-left: 0; border-top: 3px solid var(--ink); }
  }
</style>
