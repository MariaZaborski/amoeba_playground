<script lang="ts">
  import { onMount } from 'svelte';
  import type { WatercolorClient, WatercolorProject, WaterDab } from '../../core/contract';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { defaultSettings, mp4Bytes, type ExportFormat, type ExportSettings } from '../../core/export/estimate';
  import { canvasToPng } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type ExportResult, type VideoCodecChoice } from '../../core/export/mp4';
  import { hash32 } from '../../core/hash';
  import { undoKey } from '../../core/history';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { currentLang, t } from '../../core/i18n';
  import { forget, keep, kept } from '../../core/keep';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { PROJECT_ENDING, isProject } from '../../core/project-file';
  import { acceptStill, fileFromEvent } from '../../core/still';
  import { createWatercolorClient } from '../../core/watercolor';
  import { takeSharedFile } from '../../pwa/shared';
  import Board from './Board.svelte';
  import Brush from './Brush.svelte';
  import Controls from './Controls.svelte';
  import { openLineart, pixelsOf, placedOn, trouble, type Lineart } from './lineart';
  import { linkJson, projectFromLink } from './link';
  import { createPainting, type Painting, type PaintState, type Sheet } from './painting';
  import Paints from './Paints.svelte';
  import { defaultProject } from './project';
  import { openPainting, startSaver, type SavedPainting } from './saved';
  import { sheetSize, type Shape } from './sheet';
  import { gridFor, timeGrid } from './sim/grid';
  import { createSimulation, type Simulation, type Size } from './sim/simulation';
  import { dabsAlong, handOf, type Hand, type Point, type Tool } from './strokes';
  import { SECONDS, createTimelapse, frameSize, spread, type Timelapse } from './timelapse';
  import { MOST_STROKES } from './undo';

  const ZOOMS = [1, 2, 4]; // times the size that fits
  const FORMATS: ExportFormat[] = ['picture', 'layer', 'mp4'];
  /** How much wet paper darkens and shines in the preview and the timelapse. Files of the picture have none. */
  const WETNESS = 1;
  /** A press that moves less than this, in CSS pixels, is a tap. */
  const TAP = 4;
  /** A finger that stays down this long, in ms, means to paint; before, a second one may follow for a pinch. */
  const SETTLED = 120;
  /** How long after the last change the painting is kept in the browser, in ms. */
  const KEEP_AFTER = 4000;
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // a phone or tablet
  const UNDO_BYTES = small ? 160e6 : 512e6;
  const TIMELAPSE_BYTES = small ? 48e6 : 160e6;
  /** The preview is drawn with at most this many pixels on its longer side, and up to twice as many when zoomed in. */
  const PREVIEW_SIDE = 1600;

  /** What an undo step for settings holds. */
  interface Setup extends Sheet { leak: number; line: Lineart | null }

  let project = $state.raw<WatercolorProject>(defaultProject());
  let tool = $state<Tool>('brush');
  let drying = $state(false);

  let canvas: HTMLCanvasElement;
  let view: HTMLDivElement;
  let room = $state<Size>({ width: 0, height: 0 }); // inside the view
  let fileInput: HTMLInputElement;
  let projectInput: HTMLInputElement;
  let placing: HTMLDialogElement;
  let sim: Simulation | null = null;
  let client: Promise<WatercolorClient | null>;
  let shorter = 0; // the cells on a grid's shorter side, once timed

  let size = $state.raw<Size | null>(null); // the sheet's, in pixels
  let shape = $state<Shape | null>(null); // none when a lineart gave the sheet its own
  let line = $state.raw<Lineart | null>(null);
  let grid: SavedPainting['grid'] = { cells: [1, 1], scale: 1 };
  let painting: Painting<Setup> | null = null;
  let lapse: Timelapse | null = null;
  let settled: Setup = { paper: 'medium', seed: 1, leak: 0, line: null }; // as of the last undo step
  let walls: Uint8Array<ArrayBufferLike> = new Uint8Array(1);
  let wallsFor: { line: Lineart | null; leak: number } = { line: null, leak: 0 };
  let wallsAsked = 0;
  let dirty = false; // the picture has to be drawn again

  // What the painting last said, for the page.
  let wet = $state(false);
  let begun = $state(false);
  let canUndo = $state(false);
  let canRedo = $state(false);

  let zoom = $state(0);
  let dragging = $state(0);
  let ring = $state<{ x: number; y: number; wide: number; high: number; turn: number } | null>(null); // the brush's outline under the pointer
  let message = $state('');
  let undoNote = $state('');
  let wallNote = $state(''); // that nothing holds the water
  let noWebgl = $state(false);
  let noCore = $state(false);
  let gpuLost = $state(false);
  let opening = $state(false);
  let toPlace = $state.raw<Lineart | null>(null); // opened over a painting, waiting for the artist's choice
  let linkNote = $state('');
  let otherTool = $state<string | null>(null);
  let linkToCopy = $state<string | null>(null);

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>({ ...defaultSettings(1, 1), format: 'picture' });
  let whitePaper = $state(false);
  let codecs = $state<VideoCodecChoice[]>([]);
  let seconds = $state(20);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let progress = $state<{ done: number; total: number; label: string } | null>(null);
  let exportAbort = $state.raw<AbortController | null>(null);

  let lastTime = $state.raw<{ project: Blob; at: number } | null>(null); // the painting kept from the last visit
  let saver: ReturnType<typeof startSaver> | null = null;
  let changedAt = 0; // when the painting last changed, or 0 once it is kept
  let keeping = false;
  let keepFailed = $state(false);

  const ready = $derived(size !== null);
  const busy = $derived(progress !== null || opening); // the painting stands still
  const fit = $derived(size ? Math.max(0.01, Math.min(room.width / size.width, room.height / size.height)) : 1);
  const shown = $derived(size ? { width: size.width * fit * ZOOMS[zoom], height: size.height * fit * ZOOMS[zoom] } : { width: 0, height: 0 });

  // ---------- settings ----------

  function sync() {
    if (painting) ({ wet, begun, canUndo, canRedo } = painting);
  }
  const touched = () => (changedAt = performance.now());
  const setupOf = (p: WatercolorProject, l: Lineart | null): Setup => ({ paper: p.paper, seed: p.seed, leak: p.leak, line: l });

  function setLine(next: Lineart | null) {
    if (next === line) return;
    line = next;
    sim?.setLine(next?.picture ?? null, next?.reading === 'luminance');
  }

  /** The brush, its mixes and the board are not worth an undo step: Undo should reach the last stroke. */
  function change(next: WatercolorProject) {
    project = next;
    painting?.tilt(next.tilt);
  }

  /** Changes the sheet or its lineart, as one undo step. */
  function commit(next: WatercolorProject, nextLine = line) {
    change(next);
    const [before, after] = [settled, setupOf(next, nextLine)];
    if ((Object.keys(after) as (keyof Setup)[]).every((key) => before[key] === after[key])) return;
    settled = after;
    setLine(nextLine);
    painting?.show(after);
    painting?.settle(before, after);
    dirty = true;
    touched();
    refreshWalls();
    sync();
  }

  function travel(to: 'undo' | 'redo') {
    if (!painting || busy || stroke) return;
    settled = painting[to]();
    const { paper, seed, leak } = settled;
    project = { ...project, paper, seed, leak };
    setLine(settled.line);
    dirty = true;
    touched();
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

  function dry(on: boolean) {
    if (on === drying || (on && busy)) return;
    drying = on;
    painting?.dry(on);
  }

  // ---------- links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const from = text && linkTool(text);
    const other = from && from !== 'watercolor' ? from : null;
    otherTool = other && `/${other}/${location.hash}`;
    const next = text && !other ? projectFromLink(text, project) : null;
    window.history.replaceState(null, '', location.pathname + location.search);
    if (next) commit(next);
    linkNote = next ? t('watercolor.link.applied') : other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('riso.link.broken');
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

  // ---------- sheets ----------

  interface NewSheet { size: Size; shape?: Shape; line?: Lineart | null; walls?: Uint8Array; grid?: SavedPainting['grid']; state?: PaintState; frames?: SavedPainting['frames'] }

  /** Puts a new sheet on the board: clean, or with the painting of a file. The old one is gone. */
  function newSheet(next: NewSheet) {
    painting?.free();
    size = next.size;
    shape = next.shape ?? null;
    grid = next.grid ?? gridFor(next.size, shorter);
    walls = next.walls ?? new Uint8Array(grid.cells[0] * grid.cells[1]);
    setLine(next.line ?? null);
    settled = setupOf(project, line);
    wallsFor = { line, leak: project.leak };
    lapse = createTimelapse(Math.round(12 * grid.scale), TIMELAPSE_BYTES); // ten pictures a second
    lapse.show(next.frames ?? []);
    painting = createPainting(sim!, grid, settled, UNDO_BYTES, lapse, next.state);
    painting.setWalls(walls);
    painting.tilt(project.tilt);
    zoom = 0;
    [undoNote, wallNote] = ['', ''];
    changedAt = 0;
    dirty = true;
    sync();
  }

  const setShape = (next: Shape) => newSheet({ size: sheetSize(next, sim!.maxSide), shape: next });

  // ---------- opening a lineart or a painting ----------

  async function openFile(file: File | null) {
    if (!file || busy || !sim || !ready || gpuLost) return;
    if (isProject(file)) return openProjectFile(file);
    if (!acceptStill(file.type)) {
      message = t('riso.unsupported');
      return;
    }
    opening = true;
    message = t('riso.opening');
    try {
      if (!(await client)) return void (message = t('watercolor.noCore'));
      const next = await openLineart(file, sim.maxSide).catch(() => null);
      if (!next || next === 'small') return void (message = t(next ? 'watercolor.tooSmall' : 'riso.decodeFailed'));
      message = '';
      if (begun) {
        toPlace = next;
        placing.showModal();
      } else await onNewSheet(next);
    } finally {
      opening = false;
    }
  }

  /** A clean sheet in the lineart's own shape and size. */
  async function onNewSheet(next: Lineart) {
    const mask = await wallsOf(next, project.leak, gridFor(next, shorter).cells);
    if (!mask) return;
    newSheet({ size: { width: next.width, height: next.height }, line: next, walls: mask.walls });
    wallNote = mask.note;
    if (next.reduced) message = t('watercolor.reduced').replace('{w}', String(next.width)).replace('{h}', String(next.height));
  }

  /** The lineart on the painting there is, as an undo step. */
  async function onThisSheet(next: Lineart) {
    const placed = placedOn(next, size!);
    const mask = await wallsOf(placed, project.leak, grid.cells);
    if (!mask) return;
    putWalls(placed, mask);
    commit(project, placed);
  }

  async function place(where: 'here' | 'new' | null) {
    const next = toPlace;
    toPlace = null;
    placing.close();
    if (!next || !where) return;
    opening = true;
    try {
      await (where === 'here' ? onThisSheet : onNewSheet)(next);
    } finally {
      opening = false;
    }
  }

  /** The walls of a lineart, and what to say about them; null, with the reason on the page, when it cannot be used. */
  async function wallsOf(l: Lineart, leak: number, cells: [number, number]): Promise<{ walls: Uint8Array; note: string } | null> {
    const request = { version: 1 as const, width: l.width, height: l.height, cells, leak, reading: l.reading };
    const answer = await client.then((c) => c!.waterBarrier(request, pixelsOf(l))).catch(() => null);
    const found = answer?.result.ok ? trouble(answer.result, answer.mask!, leak) : null;
    if (!answer?.result.ok || found === 'dark') {
      message = t(found ? 'watercolor.dark' : 'watercolor.wallsFailed');
      return null;
    }
    return { walls: answer.mask!, note: found ? t(`watercolor.${found}`) : '' };
  }

  function putWalls(l: Lineart | null, mask: { walls: Uint8Array; note: string }) {
    wallsFor = { line: l, leak: project.leak };
    walls = mask.walls;
    wallNote = mask.note;
    painting!.setWalls(walls);
    dirty = true;
  }

  /** Makes the walls again when the lineart or the leak has changed. */
  async function refreshWalls() {
    const p = painting;
    if (!p || (wallsFor.line === line && (!line || wallsFor.leak === project.leak))) return;
    const asked = ++wallsAsked;
    wallsFor = { line, leak: project.leak };
    const mask = line ? await wallsOf(line, project.leak, p.cells) : { walls: new Uint8Array(p.cells[0] * p.cells[1]), note: '' };
    if (mask && asked === wallsAsked && p === painting) putWalls(wallsFor.line, mask);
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

  // ---------- saving ----------

  /** The painting as a file; null when the graphics card was reset meanwhile. */
  async function asFile(): Promise<Blob | null> {
    const at = { project, size: size!, grid, line, walls, frames: lapse!.frames.slice() };
    const state = await painting!.state();
    saver ??= startSaver();
    saver.catch(() => (saver = null)); // the next time may go better
    return state && (await saver)({ ...at, state });
  }

  async function saveProject() {
    if (!painting || busy) return;
    opening = true;
    message = t('watercolor.saving');
    try {
      const file = await asFile();
      if (file) {
        const now = new Date();
        const stamp = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
        download(file, `watercolor-${stamp}${PROJECT_ENDING}`);
      }
      message = file ? t('watercolor.saved') : '';
    } catch {
      message = t('watercolor.saveFailed');
    } finally {
      opening = false;
    }
  }

  async function openProjectFile(file: Blob, ask = true) {
    if (!sim || busy) return;
    if (ask && begun && !confirm(t('watercolor.replace'))) return;
    opening = true;
    message = t('riso.opening');
    try {
      const opened = await openPainting(file, sim.maxSide);
      if (!opened.ok) {
        const other = opened.reason === 'otherTool' ? opened.tool! : '';
        message = t(`watercolor.open.${opened.reason}`).replace('{tool}', t(`${other}.title`));
        return;
      }
      const { project: next, ...rest } = opened.painting;
      project = { ...next, tilt: rest.state.board.tilt };
      newSheet(rest);
      lastTime = null;
      touched(); // keeps it in the browser too
      message = '';
    } finally {
      opening = false;
    }
  }

  async function keepNow() {
    if (!painting?.begun || !changedAt || keeping || busy || gpuLost) return;
    keeping = true;
    const since = changedAt;
    try {
      const file = await asFile();
      if (!file) return;
      await keep('watercolor', file, Date.now());
      lastTime = null; // it has taken its place
      if (changedAt === since) changedAt = 0;
      keepFailed = false;
    } catch {
      if (changedAt === since) changedAt = 0; // not again until the next change
      keepFailed = true;
    } finally {
      keeping = false;
    }
  }

  async function forgetLastTime() {
    lastTime = null;
    await forget('watercolor').catch(() => {});
  }

  // ---------- painting ----------

  let stroke: { from: Point; last: Point; x: number; y: number; at: number; hand: Hand; begun: boolean } | null = null;

  const radiusOf = (hand: Hand) => Math.max(0.5, project.brush * hand.size * Math.min(...painting!.cells));

  function cellAt(e: PointerEvent): Point {
    const box = canvas.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * painting!.cells[0], ((e.clientY - box.top) / box.height) * painting!.cells[1]];
  }

  function dabAt(at: Point, hand: Hand): WaterDab {
    const touch = { at, radius: radiusOf(hand), lean: hand.lean ?? project.lean, turn: hand.turn ?? project.turn };
    const { water, pigment, mix } = project;
    return tool === 'towel' ? { kind: tool, ...touch } : tool === 'water' ? { kind: tool, water, ...touch } : { kind: tool, water, pigment, mix, ...touch };
  }

  function begin(at: Point) {
    if (painting!.begin() && painting!.strokes < MOST_STROKES) undoNote = t('watercolor.undoShort').replace('{n}', String(painting!.strokes));
    stroke!.begun = true;
    paint([at], stroke!.hand);
  }

  /** Dabs at these places; the last one goes on while the brush is held there. */
  function paint(points: Point[], hand: Hand) {
    const dabs = points.map((at) => dabAt(at, hand));
    painting!.dab(dabs);
    painting!.hold(dabs.at(-1)!);
    touched();
  }

  function press(e: PointerEvent) {
    if (!painting || busy || !e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    const at = cellAt(e);
    stroke = { from: at, last: at, x: e.clientX, y: e.clientY, at: performance.now(), hand: handOf(e), begun: false };
    if (e.pointerType !== 'touch') begin(painting.beside(at, radiusOf(stroke.hand)));
  }

  function move(e: PointerEvent) {
    showRing(e);
    if (!stroke || !e.isPrimary) return;
    if (!stroke.begun) {
      if (Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) < TAP) return;
      begin(stroke.from);
    }
    const missed = e.getCoalescedEvents?.() ?? []; // some browsers leave it empty
    for (const each of missed.length ? missed : [e]) {
      stroke.hand = handOf(each);
      const points = dabsAlong(stroke.last, cellAt(each), radiusOf(stroke.hand));
      if (!points.length) continue;
      paint(points, stroke.hand);
      stroke.last = points.at(-1)!;
    }
  }

  const tap = () => begin(painting!.beside(stroke!.from, radiusOf(stroke!.hand)));

  function lift(e: PointerEvent) {
    if (!stroke || !e.isPrimary) return;
    if (!stroke.begun) tap();
    stroke = null;
    painting!.hold(null);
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
    const hand = handOf({ ...pen(e), pressure: stroke ? e.pressure : 0 }); // full size while it hovers
    const { radius, lean, turn } = dabAt([0, 0], hand);
    const across = (2 * radius * shown.width) / painting.cells[0];
    ring = { x: e.clientX, y: e.clientY, wide: across * (1 + 0.7 * lean), high: across * (1 - 0.6 * lean), turn };
  }
  const pen = ({ pointerType, tiltX, tiltY, altitudeAngle, azimuthAngle }: PointerEvent) => ({ pointerType, tiltX, tiltY, altitudeAngle, azimuthAngle });

  // ---------- drawing ----------

  function draw() {
    if (!size || !painting) return;
    const sharp = Math.max(shown.width, shown.height) * Math.min(3, devicePixelRatio);
    const scale = Math.min(1, Math.min(sharp, PREVIEW_SIDE * Math.min(2, ZOOMS[zoom])) / Math.max(size.width, size.height));
    sim?.draw({ width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }, { wetness: WETNESS, runs: painting.traces });
  }

  let pocket: OffscreenCanvas | null = null; // where a timelapse picture is made small

  /** The preview as it stands, small, as a JPEG. */
  function snap(): Promise<Blob> {
    const small = frameSize(size!);
    if (pocket?.width !== small.width || pocket.height !== small.height) pocket = new OffscreenCanvas(small.width, small.height);
    pocket.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
    return pocket.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  }

  function tick(ms: number, now: number) {
    if (!painting || busy || gpuLost) return;
    if (stroke && !stroke.begun && now - stroke.at > SETTLED) tap();
    if (changedAt && !stroke && now - changedAt > KEEP_AFTER) keepNow();
    if (sim!.behind()) return; // a slow card paints slower, but never lags behind the hand
    const flowed = painting.advance(ms);
    if (flowed || dirty) draw();
    dirty = false;
    if (flowed && lapse?.due(painting.step)) {
      const [into, step] = [lapse, painting.step];
      snap().then((picture) => into.add(step, picture), () => {}); // without it the timelapse has one picture less
    }
    if (painting.wet !== wet || painting.begun !== begun) {
      if (!painting.wet) touched(); // kept once more, dry
      sync();
    }
  }

  $effect(() => {
    void shown;
    dirty = true;
  });

  // ---------- the graphics card ----------

  async function comeBack() {
    gpuLost = false;
    if (!painting || !size) return start();
    stroke = null;
    sim!.setLine(line?.picture ?? null, line?.reading === 'luminance');
    progress = { done: 0, total: 1, label: t('watercolor.repainting') };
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
    if (!size || busy) return;
    const { width, height } = frameSize(size);
    exportOpen = true;
    codecs = await encodableCodecs(width, height);
  }

  /** The file's picture at a share of its size, then the preview again. */
  async function pictureFile(format: ExportFormat, share = 1): Promise<Blob | null> {
    const at = { width: Math.max(1, Math.round(size!.width * share)), height: Math.max(1, Math.round(size!.height * share)) };
    const drawn = sim!.draw(at, { mode: format === 'layer' ? 'layer' : 'picture', ground: whitePaper ? 'white' : 'sheet' });
    const png = drawn ? canvasToPng(canvas) : null; // taken from the canvas as it is now
    draw();
    return png;
  }

  $effect(() => {
    if (!exportOpen || !size) return;
    void whitePaper;
    const { format, mp4 } = $state.snapshot(exportSettings);
    if (format === 'mp4') {
      estimate = { busy: false, bytes: mp4Bytes({ ...mp4, ...frameSize(size), durationUs: seconds * 1e6, soundBytes: 0 }) };
      return;
    }
    let current = true;
    estimate = { busy: true, bytes: null };
    const share = Math.min(1, 1000 / Math.max(size.width, size.height)); // a small one is quicker, and near enough
    pictureFile(format, share).then(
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
        let blob = await pictureFile(format).catch(() => null);
        if (!blob && !gpuLost) {
          blob = await pictureFile(format, 0.5); // too large for this device's memory
          if (blob) message = t('watercolor.halfSize').replace('{w}', String(Math.round(size!.width / 2))).replace('{h}', String(Math.round(size!.height / 2)));
        }
        result = blob ? { ok: true, blob } : { ok: false, reason: 'failed' };
      }
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    }
    progress = null;
    exportAbort = null;
    dirty = true;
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
    const { width, height } = frameSize(size!);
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

  // ---------- the start ----------

  /** Times the graphics card and puts the first sheet on the board, in the shape that suits the screen. */
  function start() {
    shorter = timeGrid(sim!).shorter;
    setShape(view.clientWidth > view.clientHeight ? 'landscape' : 'portrait');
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
    kept('watercolor').then((found) => (lastTime = found ?? null), () => {});

    const measure = new ResizeObserver(() => {
      const pad = parseFloat(getComputedStyle(view).paddingLeft);
      room = { width: view.clientWidth - 2 * pad, height: view.clientHeight - 2 * pad };
    });
    measure.observe(view);
    const leaving = () => document.visibilityState === 'hidden' && keepNow();
    window.addEventListener('hashchange', readHashLink);
    document.addEventListener('visibilitychange', leaving);

    let raf = requestAnimationFrame(async () => {
      if (sim) start(); // once the page is on screen: compiling the shaders takes a moment
      await readHashLink();
      const shared = await takeSharedFile();
      if (shared) openFile(shared);
      let last = performance.now();
      raf = requestAnimationFrame(function frame(now) {
        tick(now - last, performance.now());
        last = now;
        raf = requestAnimationFrame(frame);
      });
    });
    return () => {
      cancelAnimationFrame(raf);
      measure.disconnect();
      window.removeEventListener('hashchange', readHashLink);
      document.removeEventListener('visibilitychange', leaving);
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
  onbeforeunload={(e) => begun && (changedAt || keepFailed) && e.preventDefault()}
/>

<main class="watercolor">
  <div class="desk">
    <header class="topbar">
      <h1>{t('watercolor.title')}</h1>
      <div class="actions">
        <button type="button" onclick={() => travel('undo')} disabled={!canUndo || busy} title={t('riso.undoKeys')}>{t('riso.undo')}</button>
        <button type="button" onclick={() => travel('redo')} disabled={!canRedo || busy} title={t('riso.redoKeys')}>{t('riso.redo')}</button>
        <button type="button" class="primary export" onclick={openExport} disabled={!ready || busy || gpuLost}>{t('impact.export')}</button>
      </div>
    </header>

    <section class="stage" aria-label={t('watercolor.preview')}>
      <div class="view" class:zoomed={zoom > 0} bind:this={view}>
        {#if noWebgl}
          <p class="message">{t('watercolor.noWebgl')}</p>
        {:else if gpuLost}
          <p class="message">{t('watercolor.lost')}</p>
        {:else if !ready}
          <p class="message">{t('watercolor.starting')}</p>
        {/if}
        <canvas
          bind:this={canvas}
          hidden={!ready || noWebgl || gpuLost}
          aria-label={t('watercolor.preview')}
          style:width={`${shown.width}px`}
          style:height={`${shown.height}px`}
          onpointerdown={press}
          onpointermove={move}
          onpointerup={lift}
          onpointercancel={callOff}
          onpointerleave={() => (ring = null)}
          oncontextmenu={(e) => e.preventDefault()}
        ></canvas>
      </div>
      {#if ring && !busy}<div class="ring" aria-hidden="true" style:left={`${ring.x}px`} style:top={`${ring.y}px`} style:width={`${ring.wide}px`} style:height={`${ring.high}px`} style:rotate={`${ring.turn}rad`}></div>{/if}
      {#if dragging > 0}<div class="dropping" aria-hidden="true">{t('watercolor.dropHere')}</div>{/if}
      <div class="foot">
        {#if progress}
          <div class="card"><ProgressBar {...progress} onstop={exportAbort ? () => exportAbort?.abort() : undefined} /></div>
        {:else if lastTime && ready && !begun}
          <div class="card last">
            <p>{t('watercolor.last').replace('{when}', new Date(lastTime.at).toLocaleString(currentLang(), { dateStyle: 'medium', timeStyle: 'short' }))}</p>
            <button type="button" class="primary" disabled={busy} onclick={() => openProjectFile(lastTime!.project, false)}>{t('watercolor.lastOpen')}</button>
            <button type="button" disabled={busy} onclick={forgetLastTime}>{t('watercolor.lastDelete')}</button>
          </div>
        {/if}
        <div class="strip">
          <p class="state" role="status">{[message, wallNote, undoNote, keepFailed ? t('watercolor.keepFailed') : ''].filter(Boolean).join('\n') || (ready ? (begun ? t(wet ? 'watercolor.wet' : 'watercolor.dry') : t('watercolor.hint')) : '')}</p>
          <button type="button" onclick={() => (zoom = (zoom + 1) % ZOOMS.length)} disabled={!ready}>{zoom ? t('watercolor.zoomTimes').replace('{n}', String(ZOOMS[zoom])) : t('watercolor.zoomFit')}</button>
        </div>
      </div>
    </section>

    <!-- Frozen while a file is made, so that it shows the painting it started with. -->
    <fieldset class="dock" disabled={busy || !ready}>
      <Brush {project} {tool} {drying} shorter={size ? Math.min(size.width, size.height) : 0} onchange={change} onchoose={(next) => (tool = next)} ondry={dry} />
      <Board tilt={project.tilt} onchange={(tilt) => change({ ...project, tilt })} />
      <div class="palette"><Paints {project} painting={tool === 'brush'} onchange={(next) => { if (next.mix !== project.mix) tool = 'brush'; change(next); }} /></div>
    </fieldset>
  </div>

  <aside class="controls">
    <fieldset class="frozen" disabled={busy || !ready}>
      <Controls {project} {begun} {shape} hasLine={line !== null} canRead={!noCore} onchange={change} oncommit={commit} onshape={setShape} onopen={() => fileInput.click()} onremove={() => commit(project, null)} onreroll={reroll} onclear={clearPaper} />
      <fieldset class="group">
        <legend>{t('watercolor.file')}</legend>
        <div class="row">
          <button type="button" onclick={saveProject} disabled={!begun}>{t('watercolor.save')}</button>
          <button type="button" onclick={() => projectInput.click()}>{t('watercolor.open')}</button>
        </div>
        <p class="note">{t('watercolor.saveNote')}</p>
      </fieldset>
      <fieldset class="group">
        <legend>{t('riso.share')}</legend>
        <div class="row"><button type="button" onclick={copyLink}>{t('riso.link.copy')}</button></div>
        <p class="note">{t('watercolor.link.hint')}</p>
        {#if linkToCopy}
          <input class="link" type="text" readonly value={linkToCopy} aria-label={t('riso.link.copy')} onfocus={(e) => e.currentTarget.select()} />
        {/if}
        <div class="row"><button type="button" onclick={saveStrokes} disabled={!begun}>{t('watercolor.saveStrokes')}</button></div>
        <p class="note">{t('watercolor.strokesNote')}</p>
      </fieldset>
    </fieldset>
    {#if linkNote}<p class="link-note" role="status">{linkNote}</p>{/if}
    {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
    <p class="privacy">{t('riso.privacy')}</p>
    <LanguageSwitch />
  </aside>

  <dialog bind:this={placing} class="placing" aria-labelledby="placing-title" onclose={() => (toPlace = null)}>
    <h2 id="placing-title">{t('watercolor.place.title')}</h2>
    <p>{t('watercolor.place.about')}</p>
    <div class="row">
      <button type="button" class="primary" onclick={() => place('here')}>{t('watercolor.place.here')}</button>
      <button type="button" onclick={() => place('new')}>{t('watercolor.place.new')}</button>
      <button type="button" onclick={() => place(null)}>{t('watercolor.place.cancel')}</button>
    </div>
  </dialog>

  {#if size}
    <ExportDialog
      bind:open={exportOpen}
      bind:settings={exportSettings}
      {codecs}
      hasSound={false}
      width={size.width}
      height={size.height}
      frameNumber={null}
      linesHere={false}
      {estimate}
      onexport={startExport}
      formats={FORMATS}
      notes={{ mp4: t('watercolor.mp4Note') }}
    >
      {#snippet options(format)}
        {#if format === 'picture'}
          <label class="white"><input type="checkbox" bind:checked={whitePaper} /> {t('watercolor.whitePaper')}</label>
        {:else if format === 'mp4'}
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
  <input
    bind:this={projectInput}
    class="project-input"
    type="file"
    accept={`${PROJECT_ENDING},application/zip,application/octet-stream`}
    hidden
    onchange={(e) => {
      const file = fileFromEvent(e);
      if (file) openProjectFile(file);
      projectInput.value = '';
    }}
  />
</main>

<style>
  /* The sheet lies in a grey well that stays in view; what the hand needs is beside it, and the rest follows below.
     A phone held upright has the sheet, the tools and the paints on one screen, and the rest under it. */
  main { display: grid; grid-template-columns: minmax(0, 1fr) 24rem; grid-template-rows: auto auto 1fr; grid-template-areas: 'top top' 'stage dock' 'stage more'; }
  .desk { display: contents; }

  .topbar {
    grid-area: top;
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 0.5rem 1rem;
    height: 4rem;
    padding: 0 clamp(0.75rem, 2vw, 1.5rem);
    border-bottom: 3px solid var(--ink);
    background: var(--paper);
  }

  /* The title as a dried wash: pale inside, dark where the pigment gathered at the edge. */
  h1 {
    margin: 0;
    font-size: clamp(1.25rem, 3vw, 2.2rem);
    font-weight: 900;
    letter-spacing: 0;
    line-height: 1;
    color: #a9c4e6;
    -webkit-text-stroke: 0.045em #2f5494;
    paint-order: stroke fill;
  }

  .actions { display: flex; gap: 0.5rem; margin-left: auto; }

  .stage { grid-area: stage; position: sticky; top: 4rem; display: flex; flex-direction: column; height: calc(100dvh - 4rem); background: #dfe5e2; }
  .view { flex: 1; min-height: 0; overflow: auto; display: grid; place-items: center; padding: clamp(0.5rem, 2vw, 1.5rem); }
  .view.zoomed { place-items: start; }

  /* One finger paints; two still zoom the page. */
  canvas { display: block; touch-action: pinch-zoom; cursor: crosshair; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; box-shadow: 0 1px 3px rgb(0 0 0 / 0.35); }
  canvas[hidden] { display: none; }

  .dropping { position: absolute; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, #7fa6d6 45%, transparent); font-size: 1.6rem; font-weight: 900; pointer-events: none; }
  .ring { position: fixed; translate: -50% -50%; border: 1px solid var(--ink); outline: 1px solid var(--paper); border-radius: 50%; pointer-events: none; }

  .foot { display: grid; gap: 0.5rem; padding: 0 0.5rem 0.4rem; }
  .strip { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
  .strip button { flex: none; padding: 0.3rem 0.6rem; font-size: 0.85rem; }
  .state { margin: 0; min-width: 0; font-size: 0.85rem; line-height: 1.3; white-space: pre-line; }
  .card { padding: 0.6rem 0.75rem; border: 2px solid var(--ink); background: var(--paper); }
  .last { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
  .last p { flex: 1 1 14rem; margin: 0; font-size: 0.9rem; font-weight: 700; }
  .message { margin: 0; max-width: 30rem; padding: 0.75rem; border: 3px solid var(--ink); background: var(--paper); font-weight: 700; }

  .dock { grid-area: dock; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.7rem 1rem; margin: 0; padding: 0.9rem clamp(0.75rem, 2vw, 1.25rem); border: 0; border-left: 3px solid var(--ink); min-width: 0; }
  .palette { grid-column: 1 / -1; display: grid; gap: 0.5rem; min-width: 0; }

  .controls { grid-area: more; display: grid; align-content: start; gap: 1rem; padding: 0.25rem clamp(0.75rem, 2vw, 1.25rem) 2rem; border-left: 3px solid var(--ink); }
  .frozen { display: grid; gap: 1rem; margin: 0; padding: 0; border: 0; min-width: 0; }
  .privacy { margin: 0; font-size: 0.9rem; font-weight: 700; border-top: 3px solid var(--ink); padding-top: 0.75rem; }
  .link { width: 100%; font: inherit; font-size: 0.8rem; }
  .link-note { margin: 0; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
  .length { display: grid; gap: 0.3rem; font-weight: 700; font-size: 0.92rem; }
  .white { display: flex; align-items: center; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }

  .placing { max-width: 28rem; padding: 1.25rem; border: 3px solid var(--ink); background: var(--paper); color: var(--ink); }
  .placing::backdrop { background: rgb(0 0 0 / 0.45); }
  .placing h2 { margin: 0 0 0.5rem; font-size: 1.2rem; }
  .placing p { margin: 0 0 1rem; }

  :global(.watercolor .group) { display: grid; gap: 0.8rem; margin: 0; padding: 0.75rem 0.9rem 0.9rem; border: 3px solid var(--ink); min-width: 0; }
  :global(.watercolor legend) { font-weight: 900; padding: 0 0.35rem; }
  :global(.watercolor .group label) { display: grid; gap: 0.3rem; min-width: 0; }
  :global(.watercolor .name) { display: flex; justify-content: space-between; gap: 0.5rem; font-weight: 700; font-size: 0.92rem; }
  :global(.watercolor label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  :global(.watercolor .row) { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  :global(.watercolor .note) { margin: 0; color: var(--muted); font-size: 0.85rem; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed (the 2026-12-11 look). */
  :global(.watercolor button:not(.paints *, .well)) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.watercolor button:hover:not(:disabled, .paints *, .well)), :global(.watercolor button:active:not(:disabled, .paints *, .well)),
  :global(.watercolor button.primary), :global(.watercolor button[aria-pressed='true']:not(.paints *, .well)) {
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

  @media (pointer: coarse) {
    :global(.watercolor button:not(.paints *, .well)) { min-height: 2.75rem; }
    .strip button { min-height: 2.25rem; }
    :global(.watercolor .dock input[type='range']) { height: 1.5rem; }
    :global(.watercolor .dock input[type='range']::-webkit-slider-runnable-track) { height: 1.5rem; }
    :global(.watercolor .dock input[type='range']::-webkit-slider-thumb) { width: 1rem; height: 1.25rem; }
  }

  @media (max-width: 52rem) and (orientation: portrait) {
    main { display: block; }
    .desk { display: flex; flex-direction: column; height: 100dvh; min-height: 38rem; }
    .topbar { position: static; flex: none; height: 3.25rem; padding: 0 0.6rem; gap: 0.5rem; }
    .actions { gap: 0.3rem; }
    .actions button { padding: 0.3rem 0.6rem; font-size: 0.9rem; }
    .stage { position: relative; top: 0; flex: 1; height: auto; min-height: 0; }
    .dock { flex: none; gap: 0.45rem 0.75rem; padding: 0.5rem 0.6rem 0.6rem; border-left: 0; border-top: 3px solid var(--ink); }
    .controls { border-left: 0; border-top: 3px solid var(--ink); padding-top: 1rem; }
  }
</style>
