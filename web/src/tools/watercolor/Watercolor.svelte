<script lang="ts">
  import { onMount } from 'svelte';
  import type { WatercolorClient, WatercolorProject } from '../../core/contract';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { defaultSettings, mp4Bytes, type ExportFormat, type ExportSettings } from '../../core/export/estimate';
  import { canvasToPng } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type ExportResult, type VideoCodecChoice } from '../../core/export/mp4';
  import { hash32 } from '../../core/hash';
  import { undoKey } from '../../core/history';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { t } from '../../core/i18n';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { acceptStill, fileFromEvent } from '../../core/still';
  import { createWatercolorClient } from '../../core/watercolor';
  import { takeSharedFile } from '../../pwa/shared';
  import Controls from './Controls.svelte';
  import { openLineart, pixelsOf, trouble, type Lineart } from './lineart';
  import { linkJson, projectFromLink } from './link';
  import Palette from './Palette.svelte';
  import { createPainting, type Painting } from './painting';
  import { BRUSH_RANGE, defaultProject, keepingUsed } from './project';
  import { gridFor, timeGrid } from './sim/grid';
  import { createSimulation, type Mode, type Simulation } from './sim/simulation';
  import { dabsAlong, type Point } from './strokes';
  import { SECONDS, createTimelapse, frameSize, spread, type Timelapse } from './timelapse';
  import { MOST_STROKES } from './undo';

  const ZOOMS = [0, 1, 2]; // fit, 100%, 200%
  const FORMATS: ExportFormat[] = ['picture', 'layer', 'mp4'];
  /** How much wet paper darkens in the preview and the timelapse. Files of the picture have none. */
  const WETNESS = 0.08;
  /** The preview is drawn with at most this many pixels on its longer side, unless it is zoomed in. */
  const PREVIEW_SIDE = 1600;
  /** A press that moves less than this, in CSS pixels, is a click. */
  const CLICK = 4;
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // a phone or tablet
  const UNDO_BYTES = small ? 160e6 : 512e6;
  const TIMELAPSE_BYTES = small ? 48e6 : 160e6;

  let project = $state.raw<WatercolorProject>(defaultProject());
  let settled: WatercolorProject = defaultProject(); // the project as of the last undo step
  let slot = $state<number | null>(0); // the chosen pigment, or null for clear water

  let canvas: HTMLCanvasElement;
  let view: HTMLDivElement;
  let fileInput: HTMLInputElement;
  let sim: Simulation | null = null;
  let client: Promise<WatercolorClient | null>;
  let shorter = 0; // the cells on a grid's shorter side, once timed
  let lineart = $state.raw<Lineart | null>(null);
  let painting: Painting | null = null;
  let lapse: Timelapse | null = null;
  let wallsAt = 0; // the leak the walls were made for
  let wallsAsked = 0;
  let dirty = false; // the picture has to be drawn again

  // What the painting last said, for the page.
  let wet = $state(false);
  let begun = $state(false);
  let used = $state<boolean[]>([false, false, false, false]);
  let canUndo = $state(false);
  let canRedo = $state(false);

  let zoom = $state(0);
  let dragging = $state(0);
  let ring = $state<{ x: number; y: number; size: number } | null>(null); // the brush's outline under the pointer
  let message = $state('');
  let undoNote = $state('');
  let wallNote = $state(''); // that nothing holds the water
  let noWebgl = $state(false);
  let noCore = $state(false);
  let gpuLost = $state(false);
  let goneForGood = $state(false);
  let opening = $state(false);
  let pendingLink: string | null = null; // a link's JSON, waiting for a lineart
  let linkNote = $state('');
  let otherTool = $state<string | null>(null);
  let linkToCopy = $state<string | null>(null);

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>({ ...defaultSettings(1, 1), format: 'picture' });
  let codecs = $state<VideoCodecChoice[]>([]);
  let seconds = $state(20);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let progress = $state<{ done: number; total: number; label: string } | null>(null);
  let exportAbort = $state.raw<AbortController | null>(null);

  const ready = $derived(lineart !== null);
  const busy = $derived(progress !== null || opening); // the painting stands still
  const zoomLabel = $derived(t('riso.zoom').replace('{level}', zoom ? `${ZOOMS[zoom] * 100}%` : t('riso.zoomFit')));

  const round = (v: number) => Math.round(v * 1000) / 1000;

  // ---------- settings ----------

  function sync() {
    if (!painting) return;
    ({ wet, begun, canUndo, canRedo } = painting);
    used = painting.used;
  }

  function preview(next: WatercolorProject) {
    project = next;
  }

  function commit(next: WatercolorProject) {
    project = next;
    if (JSON.stringify(next) === JSON.stringify(settled)) return;
    if (painting) {
      painting.show(next);
      painting.settle(settled, next);
      dirty = true;
    }
    settled = next;
    refreshWalls();
    sync();
  }

  /** The brush's size is not worth an undo step: Undo should reach the last stroke. */
  function setBrush(value: number) {
    const brush = Math.min(BRUSH_RANGE[1], Math.max(BRUSH_RANGE[0], round(value)));
    project = { ...project, brush };
    settled = { ...settled, brush };
  }

  function travel(to: 'undo' | 'redo') {
    if (!painting || busy || stroke) return;
    settled = project = { ...painting[to](), brush: project.brush };
    dirty = true;
    refreshWalls();
    sync();
  }

  // The new seed comes from the old one, so the picture stays reproducible from the project.
  const reroll = () => commit({ ...project, seed: hash32(project.seed, 0x5eed, 0, 0) });

  function clearPaper() {
    painting?.wash();
    dirty = true;
    sync();
  }

  // ---------- links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'watercolor' ? tool : null;
    otherTool = other && `/${other}/${location.hash}`;
    if (!text || other || !projectFromLink(text, project)) {
      clearHash();
      linkNote = other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('riso.link.broken');
      return;
    }
    pendingLink = text;
    if (ready) applyPendingLink();
    else linkNote = t('watercolor.link.waiting');
  }

  function clearHash() {
    window.history.replaceState(null, '', location.pathname + location.search);
  }

  /** Puts the pending link's settings on the painting, as one undo step. */
  function applyPendingLink() {
    const text = pendingLink;
    if (!text || !ready || busy) return;
    pendingLink = null;
    clearHash();
    const asked = projectFromLink(text, project);
    if (!asked) return;
    const next = keepingUsed(asked, project, used);
    commit(next);
    linkNote = t(next.palette === asked.palette ? 'riso.link.applied' : 'watercolor.link.usedPalette');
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

  function saveStrokes() {
    const recording = painting?.recording();
    if (recording) download(new Blob([JSON.stringify(recording)], { type: 'application/json' }), 'watercolor-strokes.json');
    else linkNote = t('watercolor.strokesFull');
  }

  // ---------- opening a lineart ----------

  async function openFile(file: File | null) {
    if (!file || busy || !sim || gpuLost) return;
    if (!acceptStill(file.type)) {
      message = t('riso.unsupported');
      return;
    }
    if (begun && !confirm(t('watercolor.replace'))) return;
    opening = true;
    message = t('riso.opening');
    try {
      const from = await client;
      if (!from) return void ([noCore, message] = [true, '']);
      const next = await openLineart(file, sim.maxSide).catch(() => null);
      if (!next || next === 'small') return void (message = t(next ? 'watercolor.tooSmall' : 'riso.decodeFailed'));
      if (!shorter) {
        await new Promise((ok) => setTimeout(ok)); // lets "Opening…" show
        shorter = timeGrid(sim).shorter;
      }
      const grid = gridFor(next, shorter);
      const { result, mask } = await from.waterBarrier(barrierRequest(next, grid.cells), pixelsOf(next));
      const found = result.ok ? trouble(result, mask!, project.leak) : null;
      if (!result.ok || found === 'dark') return void (message = t(found ? 'watercolor.dark' : 'watercolor.wallsFailed'));

      painting?.free();
      lapse = createTimelapse(Math.round(6 * grid.scale), TIMELAPSE_BYTES); // ten pictures a second
      painting = createPainting(sim, grid, project, UNDO_BYTES, lapse);
      painting.setWalls(mask!);
      wallsAt = project.leak;
      settled = project;
      sim.setLine(next.picture, next.reading === 'luminance');
      lineart = next;
      goneForGood = false;
      undoNote = '';
      dirty = true;
      wallNote = found ? t(`watercolor.${found}`) : '';
      message = next.reduced ? t('watercolor.reduced').replace('{w}', String(next.width)).replace('{h}', String(next.height)) : '';
      sync();
    } catch {
      message = t('watercolor.wallsFailed');
    } finally {
      opening = false;
      applyPendingLink();
    }
  }

  const barrierRequest = (l: Lineart, cells: [number, number]) => ({ version: 1 as const, width: l.width, height: l.height, cells, leak: project.leak, reading: l.reading });

  /** Makes the walls again when the leak has changed. */
  async function refreshWalls() {
    const [l, p] = [lineart, painting];
    if (!l || !p || project.leak === wallsAt) return;
    const asked = ++wallsAsked;
    wallsAt = project.leak;
    const answer = await client.then((c) => c!.waterBarrier(barrierRequest(l, p.cells), pixelsOf(l))).catch(() => null);
    if (asked !== wallsAsked || p !== painting) return;
    if (answer?.mask && answer.result.ok) {
      p.setWalls(answer.mask);
      const found = trouble(answer.result, answer.mask, wallsAt);
      wallNote = found ? t(`watercolor.${found}`) : '';
    } else message = t('watercolor.wallsFailed');
    dirty = true;
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = 0;
    openFile(fileFromEvent(e));
  }

  function onPaste(e: ClipboardEvent) {
    const file = fileFromEvent(e);
    if (!file) return;
    e.preventDefault();
    openFile(file);
  }

  function onKey(e: KeyboardEvent) {
    const action = undoKey(e);
    if (!action) return;
    e.preventDefault();
    travel(action);
  }

  // ---------- painting ----------

  let stroke: { from: Point; last: Point; x: number; y: number; begun: boolean } | null = null;

  const radius = () => Math.max(0.5, project.brush * Math.min(...painting!.cells));

  function cellAt(e: PointerEvent): Point {
    const box = canvas.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * painting!.cells[0], ((e.clientY - box.top) / box.height) * painting!.cells[1]];
  }

  function dab(points: Point[], e: PointerEvent, click = false) {
    const amount = e.pointerType === 'pen' && e.pressure > 0 ? Math.min(1, Math.max(0.15, 1.3 * e.pressure)) : 1;
    const common = { radius: radius(), amount };
    painting!.dab(points.map((at) => (slot === null ? { kind: 'water', slot, at, ...common } : { kind: click ? 'drop' : 'brush', slot, at, ...common })));
  }

  function begin() {
    if (painting!.begin() && painting!.strokes < MOST_STROKES) undoNote = t('watercolor.undoShort').replace('{n}', String(painting!.strokes));
  }

  function press(e: PointerEvent) {
    if (!painting || busy || !e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const at = cellAt(e);
    stroke = { from: at, last: at, x: e.clientX, y: e.clientY, begun: false };
  }

  function move(e: PointerEvent) {
    showRing(e);
    if (!stroke || !e.isPrimary) return;
    if (!stroke.begun) {
      if (Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) < CLICK) return;
      begin();
      stroke.begun = true;
      dab([stroke.from], e);
    }
    const missed = e.getCoalescedEvents?.() ?? []; // some browsers leave it empty
    for (const each of missed.length ? missed : [e]) {
      const points = dabsAlong(stroke.last, cellAt(each), radius());
      if (!points.length) continue;
      dab(points, each);
      stroke.last = points.at(-1)!;
    }
  }

  function lift(e: PointerEvent) {
    if (!stroke || !e.isPrimary) return;
    if (!stroke.begun) {
      begin();
      dab([painting!.beside(stroke.from, radius())], e, true);
    }
    stroke = null;
    sync();
  }

  /** The browser took the pointer, for a pinch or a call: the stroke was not meant. */
  function callOff() {
    if (stroke?.begun) {
      painting!.cancel();
      dirty = true;
      sync();
    }
    stroke = null;
  }

  function showRing(e: PointerEvent) {
    if (!painting || e.pointerType === 'touch') return void (ring = null);
    ring = { x: e.clientX, y: e.clientY, size: (2 * radius() * canvas.getBoundingClientRect().width) / painting.cells[0] };
  }

  // ---------- drawing ----------

  function previewSize(l: Lineart) {
    const room = zoom ? Infinity : Math.max(view.clientWidth, view.clientHeight) * Math.min(3, devicePixelRatio);
    const scale = zoom ? 1 : Math.min(1, Math.min(room, PREVIEW_SIDE) / Math.max(l.width, l.height));
    return { width: Math.max(1, Math.round(l.width * scale)), height: Math.max(1, Math.round(l.height * scale)) };
  }

  function draw() {
    if (lineart) sim?.draw(previewSize(lineart), { wetness: WETNESS });
  }

  let pocket: OffscreenCanvas | null = null; // where a timelapse picture is made small

  /** The preview as it stands, small, as a JPEG. */
  function snap(): Promise<Blob> {
    const size = frameSize(lineart!);
    if (pocket?.width !== size.width || pocket.height !== size.height) pocket = new OffscreenCanvas(size.width, size.height);
    pocket.getContext('2d')!.drawImage(canvas, 0, 0, size.width, size.height);
    return pocket.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  }

  function tick(ms: number) {
    if (!painting || busy || gpuLost) return;
    const flowed = painting.advance(ms);
    if (flowed || dirty) draw();
    dirty = false;
    if (lapse?.due(painting.step)) {
      const [into, step] = [lapse, painting.step];
      snap().then((picture) => into.add(step, picture), () => {}); // without it the timelapse has one picture less
    }
    if (painting.wet !== wet) sync();
  }

  $effect(() => {
    void zoom;
    dirty = true;
  });

  // ---------- the graphics card ----------

  async function comeBack() {
    gpuLost = false;
    if (!painting || !lineart || !sim) return;
    if (painting.begun && !painting.recording()) {
      goneForGood = true;
      painting = null;
      lineart = null;
      begun = canUndo = canRedo = false;
      return;
    }
    stroke = null;
    progress = { done: 0, total: 1, label: t('watercolor.repainting') };
    sim.setLine(lineart.picture, lineart.reading === 'luminance');
    await painting.repaint(async (done, total) => {
      progress = { done, total, label: t('watercolor.repainting') };
      await new Promise(requestAnimationFrame);
    });
    progress = null;
    dirty = true;
    sync();
  }

  // ---------- export ----------

  async function openExport() {
    if (!lineart || busy) return;
    const { width, height } = frameSize(lineart);
    exportOpen = true;
    codecs = await encodableCodecs(width, height);
  }

  /** The file's picture at a share of its size, then the preview again. */
  async function pictureFile(mode: Mode, share = 1): Promise<Blob | null> {
    const size = { width: Math.max(1, Math.round(lineart!.width * share)), height: Math.max(1, Math.round(lineart!.height * share)) };
    const png = sim!.draw(size, { mode }) ? canvasToPng(canvas) : null; // taken from the canvas as it is now
    draw();
    return png;
  }

  $effect(() => {
    if (!exportOpen || !lineart) return;
    const { format, mp4 } = $state.snapshot(exportSettings);
    if (format === 'mp4') {
      estimate = { busy: false, bytes: mp4Bytes({ ...mp4, ...frameSize(lineart), durationUs: seconds * 1e6, soundBytes: 0 }) };
      return;
    }
    let current = true;
    estimate = { busy: true, bytes: null };
    const share = Math.min(1, 1000 / Math.max(lineart.width, lineart.height)); // a small one is quicker, and near enough
    pictureFile(format === 'layer' ? 'layer' : 'picture', share).then(
      (png) => current && (estimate = { busy: false, bytes: png && png.size / share ** 1.7 }),
      () => current && (estimate = { busy: false, bytes: null }),
    );
    return () => void (current = false);
  });

  async function startExport() {
    exportOpen = false;
    const { format, mp4 } = $state.snapshot(exportSettings);
    message = '';
    let result: ExportResult;
    try {
      if (format === 'mp4') result = await timelapseFile(mp4);
      else {
        const blob = await pictureFile(format === 'layer' ? 'layer' : 'picture');
        result = blob ? { ok: true, blob } : { ok: false, reason: 'failed' };
      }
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    }
    progress = null;
    exportAbort = null;
    dirty = true;
    applyPendingLink();
    if (result.ok) download(result.blob, { picture: 'watercolor.png', layer: 'watercolor-paint.png', mp4: 'watercolor-timelapse.mp4' }[format as 'picture' | 'layer' | 'mp4']);
    else if (result.reason === 'unsupported') message = t('impact.exportUnsupported');
    else if (result.reason !== 'cancelled') message = t('impact.exportFailed');
  }

  async function timelapseFile(mp4: ExportSettings['mp4']): Promise<ExportResult> {
    draw();
    const pictures = [...lapse!.frames.map((f) => f.picture), await snap()];
    const { frames, frameTimes, durationUs } = spread(pictures.length, seconds);
    const label = (done: number, total: number) => t('impact.exporting').replace('{done}', String(done)).replace('{total}', String(total));
    const onProgress = (done: number, total: number) => (progress = { done, total, label: label(done, total) });
    onProgress(0, frames.length);
    const { signal } = (exportAbort = new AbortController());
    const { width, height } = frameSize(lineart!);
    const film = new OffscreenCanvas(width, height);
    const context = film.getContext('2d', { alpha: false })!;
    const drawFrame = async (i: number) => {
      const picture = await createImageBitmap(pictures[frames[i]]);
      context.drawImage(picture, 0, 0, width, height);
      picture.close();
    };
    return exportMp4({ canvas: film, frameCount: frames.length, frameTimes, durationUs, draw: drawFrame, codec: mp4.codec, quality: mp4.quality, onProgress, signal });
  }

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  onMount(() => {
    sim = createSimulation(canvas);
    if (!sim) noWebgl = true;
    else {
      sim.onLost(() => (gpuLost = true));
      sim.onRestored(comeBack);
    }
    client = createWatercolorClient();
    client.then((c) => (noCore = !c));
    takeSharedFile().then((file) => file && openFile(file));
    readHashLink();
    window.addEventListener('hashchange', readHashLink);
    const resized = new ResizeObserver(() => (dirty = true));
    resized.observe(view);

    let last = performance.now();
    let raf = requestAnimationFrame(function frame(now) {
      tick(now - last);
      last = now;
      raf = requestAnimationFrame(frame);
    });
    return () => {
      cancelAnimationFrame(raf);
      resized.disconnect();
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
  onbeforeunload={(e) => begun && e.preventDefault()}
/>

<main class="watercolor" class:ready>
  <header class="topbar">
    <h1>{t('watercolor.title')}</h1>
    <div class="tools">
      <button type="button" onclick={() => travel('undo')} disabled={!canUndo || busy} title={t('riso.undoKeys')}>{t('riso.undo')}</button>
      <button type="button" onclick={() => travel('redo')} disabled={!canRedo || busy} title={t('riso.redoKeys')}>{t('riso.redo')}</button>
      {#if !progress}
        <button type="button" class="primary export" onclick={openExport} disabled={!ready || busy || gpuLost}>{t('impact.export')}</button>
      {/if}
    </div>
    {#if !ready}<LanguageSwitch />{/if}
  </header>

  <section class="stage" aria-label={t('watercolor.preview')}>
    <div class="view" class:zoomed={zoom > 0} bind:this={view}>
      {#if noWebgl}
        <p class="message">{t('watercolor.noWebgl')}</p>
      {:else if gpuLost}
        <p class="message">{t('watercolor.lost')}</p>
      {:else if noCore}
        <p class="message">{t('watercolor.noCore')}</p>
      {/if}
      <canvas
        bind:this={canvas}
        hidden={!ready || noWebgl || gpuLost}
        aria-label={t('watercolor.preview')}
        style:width={zoom && lineart ? `${lineart.width * ZOOMS[zoom]}px` : null}
        style:height={zoom && lineart ? `${lineart.height * ZOOMS[zoom]}px` : null}
        onpointerdown={press}
        onpointermove={move}
        onpointerup={lift}
        onpointercancel={callOff}
        onpointerleave={() => (ring = null)}
      ></canvas>
      {#if !ready && !noWebgl && !noCore && !gpuLost}
        <div class="drop">
          {#if goneForGood}<p class="gone">{t('watercolor.lostForGood')}</p>{/if}
          <p class="drop-title">{t('watercolor.drop')}</p>
          <button type="button" class="primary" onclick={() => fileInput.click()} disabled={busy}>{t('watercolor.chooseFile')}</button>
          <p class="formats">{t('watercolor.formats')}</p>
          <p class="privacy">{t('riso.privacy')}</p>
        </div>
      {/if}
    </div>
    {#if ring && !busy}<div class="ring" aria-hidden="true" style:left={`${ring.x}px`} style:top={`${ring.y}px`} style:width={`${ring.size}px`} style:height={`${ring.size}px`}></div>{/if}
    {#if dragging > 0}<div class="dropping" aria-hidden="true">{t('watercolor.dropHere')}</div>{/if}
    <div class="bar">
      {#if ready}
        <Palette palette={project.palette} {slot} disabled={busy} onchoose={(chosen) => (slot = chosen)} />
        <label class="brush">
          <span>{t('watercolor.brush')} <span class="value">{Math.round(2 * project.brush * Math.min(lineart!.width, lineart!.height))} px</span></span>
          <!-- The slider moves evenly in feel: twice as far to the right, four times as wide. -->
          <input type="range" min={round(Math.sqrt(BRUSH_RANGE[0]))} max={round(Math.sqrt(BRUSH_RANGE[1]))} step="0.001" value={Math.sqrt(project.brush)} oninput={(e) => setBrush(Number(e.currentTarget.value) ** 2)} />
        </label>
      {/if}
    </div>
    <div class="bar under">
      {#if progress}
        <ProgressBar {...progress} onstop={exportAbort ? () => exportAbort?.abort() : undefined} />
      {:else if ready}
        <button type="button" onclick={() => (zoom = (zoom + 1) % ZOOMS.length)}>{zoomLabel}</button>
        <button type="button" onclick={() => fileInput.click()} disabled={busy}>{t('watercolor.openOther')}</button>
        <span class="state">{begun ? t(wet ? 'watercolor.wet' : 'watercolor.dry') : t('watercolor.hint')}</span>
      {/if}
      {#if message || wallNote || undoNote}<p class="status" role="status">{[message, wallNote, undoNote].filter(Boolean).join('\n')}</p>{/if}
    </div>
  </section>

  <aside class="controls">
    <!-- Frozen while an export runs, so the file shows the painting it started with. -->
    <fieldset class="frozen" disabled={busy}>
      <Controls {project} {used} {begun} onpreview={preview} oncommit={commit} onreroll={reroll} onclear={clearPaper} />
    </fieldset>
    <fieldset class="group">
      <legend>{t('riso.share')}</legend>
      <div class="row"><button type="button" onclick={copyLink}>{t('riso.link.copy')}</button></div>
      <p class="note">{t('watercolor.link.hint')}</p>
      {#if linkToCopy}
        <input class="link" type="text" readonly value={linkToCopy} aria-label={t('riso.link.copy')} onfocus={(e) => e.currentTarget.select()} />
      {/if}
      <div class="row"><button type="button" onclick={saveStrokes} disabled={!begun || busy}>{t('watercolor.saveStrokes')}</button></div>
      <p class="note">{t('watercolor.strokesNote')}</p>
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('riso.privacy')}</p>
  </aside>

  {#if lineart}
    <ExportDialog
      bind:open={exportOpen}
      bind:settings={exportSettings}
      {codecs}
      hasSound={false}
      width={lineart.width}
      height={lineart.height}
      frameNumber={null}
      linesHere={false}
      {estimate}
      onexport={startExport}
      formats={FORMATS}
      notes={{ mp4: t('watercolor.mp4Note') }}
    >
      {#snippet options(format)}
        {#if format === 'mp4'}
          <label class="length">
            <span>{t('watercolor.length')} <span class="value">{t('watercolor.lengthValue').replace('{n}', String(seconds))}</span></span>
            <input type="range" min={SECONDS[0]} max={SECONDS[1]} step="5" bind:value={seconds} />
          </label>
        {/if}
      {/snippet}
    </ExportDialog>
  {/if}

  <input
    bind:this={fileInput}
    class="lineart-input"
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

  /* The title as a dried wash: pale inside, dark where the pigment gathered at the edge. */
  h1 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: 0;
    line-height: 1;
    color: #a9c4e6;
    -webkit-text-stroke: 0.045em #2f5494;
    paint-order: stroke fill;
  }

  .tools { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-left: auto; }
  .tools .export { font-size: 1.05rem; padding: 0.55rem 1.3rem; }

  .stage {
    grid-area: stage;
    position: relative;
    display: flex;
    flex-direction: column;
    min-height: 0;
    background: #dfe5e2;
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
  /* One finger paints; two still zoom the page. */
  canvas { touch-action: pinch-zoom; cursor: crosshair; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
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
  .gone { margin: 0; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
  .formats { margin: 0; color: var(--muted); font-size: 0.875rem; }

  .dropping {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, #7fa6d6 45%, transparent);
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

  .bar:empty { display: none; }
  .bar.under { border-top: 0; padding-top: 0; }
  .brush { display: grid; gap: 0.3rem; flex: 0 1 13rem; font-weight: 700; font-size: 0.85rem; }
  .brush .value { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  .state { color: var(--muted); font-size: 0.9rem; }
  .length { display: grid; gap: 0.3rem; font-weight: 700; font-size: 0.92rem; }

  .ring { position: fixed; translate: -50% -50%; border: 1px solid var(--ink); outline: 1px solid var(--paper); border-radius: 50%; pointer-events: none; }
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

  :global(.watercolor .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.watercolor legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.watercolor .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.watercolor .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.watercolor label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.watercolor .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.watercolor .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.watercolor button:not(.palette *)) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.watercolor button:hover:not(:disabled, .palette *)), :global(.watercolor button:active:not(:disabled, .palette *)),
  :global(.watercolor button.primary), :global(.watercolor button[aria-pressed='true']:not(.palette *)) {
    background: var(--ink);
    color: var(--paper);
  }

  :global(.watercolor button:disabled) { opacity: 0.4; cursor: default; }

  /* Sliders: a hatched track in a thin ink outline, filled solid ink up to the value, with a square ink thumb. */
  :global(.watercolor input[type='range']) { appearance: none; width: 100%; height: 1rem; margin: 0; background: transparent; overflow: hidden; cursor: pointer; }
  :global(.watercolor input[type='range']:disabled) { opacity: 0.35; cursor: default; }
  :global(.watercolor input[type='range']::-webkit-slider-runnable-track) { height: 1rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.watercolor input[type='range']::-moz-range-track) { height: 0.75rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px); }
  :global(.watercolor input[type='range']::-webkit-slider-thumb) { appearance: none; width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }
  :global(.watercolor input[type='range']::-moz-range-thumb) { width: 0.7rem; height: 0.75rem; background: var(--ink); border: 0; border-radius: 0; box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper); }

  @media (max-width: 52rem) {
    main { height: auto; grid-template-columns: minmax(0, 1fr); grid-template-rows: none; grid-template-areas: 'top' 'stage' 'side'; }
    .view { min-height: 50dvh; }
    canvas { max-height: 58dvh; }
    .brush { flex: 1 1 100%; }
    .controls { overflow: visible; border-left: 0; border-top: 3px solid var(--ink); }
  }
</style>
