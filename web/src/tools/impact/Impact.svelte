<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { acceptClip, clipLengthUs, ClipError, clipTooLarge, MAX_CLIP_US, openClip, type Clip } from '../../core/clip';
  import { createLru } from '../../core/lru';
  import type { FrameParams, TimelineClient } from '../../core/contract';
  import { t } from '../../core/i18n';
  import LanguageSwitch from '../../core/i18n/LanguageSwitch.svelte';
  import { LOOP_DURATION_US, LOOP_FPS, frameIndexAt, loopFrameTimes } from '../../core/loop';
  import { exportFrames, estimateZipBytes, framesZipName, singleFrameName } from '../../core/export/frames';
  import { encodableCodecs, exportMp4, type AudioCopy, type ExportResult, type Mp4Quality, type SourceVideo, type VideoCodecChoice } from '../../core/export/mp4';
  import { exportMov } from '../../core/export/mov';
  import { exportAnimated, measureAnimated, sampleIndices } from '../../core/export/animated';
  import { animatedBytes, defaultSettings, mp4Bytes, type ExportSettings } from '../../core/export/estimate';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import ExportDialog from '../../core/export/ExportDialog.svelte';
  import { PRESETS } from '../../core/presets';
  import { acceptStill, decodeStill, fileFromEvent, fullSize, probeSize } from '../../core/still';
  import { createTimelineClient, timelineBackend } from '../../core/timeline';
  import { takeSharedFile } from '../../pwa/shared';
  import BackgroundControls from './BackgroundControls.svelte';
  import { backgroundActive, paintBackground } from './background';
  import LightControls from './LightControls.svelte';
  import MaskControls from './MaskControls.svelte';
  import Timeline from './Timeline.svelte';
  import { DEFAULT_LOOK, drawsLines } from './look';
  import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from '../../core/link';
  import { linkImpactCount, linkJson, projectFromLink, readWebPart } from './link';
  import { changedRect, createHistory, readRect, undoKey, writeRect, type Rect } from '../../core/history';
  import { computeMask, hasTransparency, maskSize } from './mask';
  import { createImageOpener } from './open-image';
  import { createPaint, type Brush, type Paint } from './paint';
  import { audioGapsFor, centerFromPointer, impactFor, MAX_HOLDS, newImpact, newProject, outputDurationUs, outputIndexAt, requestFor, type Project, type Timing } from './project';
  import { createRenderer, type DrawOptions, type Renderer } from './renderer';

  type Size = { width: number; height: number };
  type Source = { kind: 'still'; image: ImageBitmap; file: File; natural: Size } | { kind: 'clip'; clip: Clip };

  const stillTiming = (): Timing => ({ frameTimes: loopFrameTimes(), durationUs: LOOP_DURATION_US, loops: true });
  const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const presetIds = PRESETS.map((p) => p.id);

  let canvas: HTMLCanvasElement;
  let fileInput: HTMLInputElement;
  let renderer: Renderer | null = null;
  let source: Source | null = null; // kept so exports can render it on their own canvas
  let client: TimelineClient | null = null;
  let backend = $state<'wasm' | 'standin' | null>(null);

  let hasSource = $state(false);
  let isClip = $state(false);
  let sourceVideo = $state.raw<SourceVideo | null>(null); // how the open clip was encoded; null for stills and GIFs
  /** The still has transparent pixels, so it can be put over a background. */
  let stillHasAlpha = $state(false);
  /** The user's background image; like the picture, it is not part of the project or its history. */
  let bgImage = $state.raw<ImageBitmap | null>(null);
  let bgImageName = $state<string | null>(null);
  let bgFile: File | null = null; // for a single-frame PNG, which takes the background at its own size
  let size = $state({ width: 1, height: 1 });
  /** The open picture's own size and the graphics card's limit, which the single-frame PNGs go by; clips keep `size`. */
  let natural = $state.raw<Size | null>(null);
  let maxSide = $state(0);
  const still = $derived(natural ? fullSize(natural, maxSide) : undefined);
  let message = $state<string | null>(null);
  let opening = $state(false);
  let trim = $state<{ file: File; lengthUs: number; startUs: number } | null>(null);
  let timing = $state.raw<Timing>(stillTiming());
  let project = $state<Project>(newProject());
  let selected = $state(0);
  let frames = $state.raw<FrameParams[] | null>(null);
  let limited = $state.raw<number[]>([]);
  let index = $state(0);
  let playing = $state(!reduceMotion);
  let tool = $state<'point' | Brush>('point');
  let brushSize = $state(0.03);
  let showMask = $state(false);
  let hover = $state<[number, number] | null>(null);
  let progress = $state<{ done: number; total: number } | null>(null);
  /** A preset link's JSON text, waiting for a picture or clip to be applied to. */
  let pendingLink: string | null = null;
  let linkNote = $state<string | null>(null);
  let otherTool = $state<string | null>(null); // where another tool's link opened here belongs
  /** The link that was copied, shown for copying by hand when the clipboard refused it. */
  let linkToCopy = $state<string | null>(null);
  /** The applied link asked for intense mode; the user decides. */
  let askIntense = $state(false);

  let exportAbort: AbortController | null = null;
  let paint: Paint | null = null;
  let stillMask: Uint8Array | null = null;
  const clipMasks = createLru<number, Uint8Array>(240); // masks of the clip frames seen most recently
  let clipImage: CanvasImageSource | null = null; // the clip frame on screen
  let dirty = true;
  let dragging = false;
  let lastPaint: [number, number] | null = null;
  let requestId = 0;
  let playToken = 0;
  let seekToken = 0;
  let playStart = 0;
  const openImage = createImageOpener(async (file) => {
    const natural = await probeSize(file);
    const image = await decodeStill(file, async () => natural);
    return { image, natural, close: () => image.close() };
  }, () => !progress);

  // Undo history: the project as JSON (with the impact selected at the time), and brush strokes.
  type Saved = { project: string; selected: number };
  const history = createHistory<Saved>();
  let committed = ''; // set when a file opens
  let strokeBefore: Uint8Array | null = null;
  let canUndo = $state(false);
  let canRedo = $state(false);

  const current = $derived(project.impacts[selected] ?? null);
  // The output timeline: holds make it longer than the source. Until the timeline answers, the source's own.
  const outTimes = $derived(frames ? frames.map((f) => f.timeUs) : timing.frameTimes);
  const outDuration = $derived(outputDurationUs(frames, timing));
  /** The source frame shown at output frame i. */
  const sourceOf = (i: number) => frames?.[i]?.source ?? i;
  let shownSource = -1; // the source frame clipImage holds

  onMount(() => {
    try {
      renderer = createRenderer(canvas);
      maxSide = renderer.maxSide;
    } catch {
      message = t('impact.noWebgl');
    }
    canvas.addEventListener('webglcontextlost', () => {
      renderer = null; // the GPU was reset (common on phones after switching apps); stop drawing blank frames
      message = t('impact.gpuLost');
    });
    createTimelineClient(PRESETS).then(useClient);
    takeSharedFile().then((file) => file && openFile(file));
    readHashLink();
    window.addEventListener('hashchange', readHashLink);

    let raf = requestAnimationFrame(function tick(now) {
      if (frames && renderer && source && !progress) {
        if (source.kind === 'still' && playing) {
          const i = frameIndexAt(outTimes, ((now - playStart) * 1000) % outDuration);
          if (i !== index) {
            index = i;
            dirty = true;
          }
        }
        if (dirty) {
          dirty = false;
          drawPreview();
        }
      }
      raf = requestAnimationFrame(tick);
    });
    return () => {
      window.removeEventListener('hashchange', readHashLink);
      cancelAnimationFrame(raf);
      playToken++;
      renderer?.dispose();
      closeSource();
    };
  });

  // Any change to the impacts or the timing is evaluated again; any change at all is drawn again.
  $effect(() => {
    const request = requestFor(project, timing);
    if (hasSource) evaluate(request);
  });
  $effect(() => {
    JSON.stringify(project.impacts);
    void showMask;
    dirty = true;
  });

  function useClient(c: TimelineClient) {
    client = c;
    backend = timelineBackend();
    return c;
  }

  async function evaluate(request = requestFor(project, timing)) {
    const c = client ?? useClient(await createTimelineClient(PRESETS));
    const id = ++requestId;
    const result = await c.evaluate(request);
    if (id !== requestId) return; // a newer request was sent meanwhile
    if (result.ok) {
      frames = result.frames;
      limited = result.limited.map((l) => l.impact);
      if (index >= frames.length) index = frames.length - 1;
      if (source?.kind === 'clip' && !playing && sourceOf(index) !== shownSource) seek(index);
      dirty = true;
    } else {
      frames = null;
      message = t('impact.timelineError');
    }
  }

  // ---------- mask ----------

  let maskReader: { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D } | null = null;

  function readMask(image: CanvasImageSource): { mask: Uint8Array; width: number; height: number } {
    const m = maskSize(size.width, size.height);
    if (!maskReader || maskReader.canvas.width !== m.width || maskReader.canvas.height !== m.height) {
      const c = new OffscreenCanvas(m.width, m.height);
      maskReader = { canvas: c, ctx: c.getContext('2d', { willReadFrequently: true })! };
    }
    const { ctx } = maskReader;
    ctx.clearRect(0, 0, m.width, m.height);
    ctx.drawImage(image, 0, 0, m.width, m.height);
    const pixels = ctx.getImageData(0, 0, m.width, m.height).data;
    return { mask: computeMask(pixels, m.width, m.height, project.mask), ...m };
  }

  function maskFor(i: number, image: CanvasImageSource) {
    const m = maskSize(size.width, size.height);
    if (source?.kind === 'still') {
      stillMask ??= readMask(image).mask;
      return { mask: stillMask, ...m };
    }
    const key = sourceOf(i); // masks belong to source frames; a held frame reuses its mask
    let mask = clipMasks.get(key);
    if (!mask) {
      mask = readMask(image).mask;
      clipMasks.set(key, mask);
    }
    return { mask, ...m };
  }

  function onMaskChange() {
    stillMask = null;
    clipMasks.clear();
    dirty = true;
  }

  // ---------- background ----------

  /** Read at mask size: enough to see whether a character was cut out, without reading a large picture whole. */
  function pictureHasTransparency(image: ImageBitmap): boolean {
    const m = maskSize(image.width, image.height);
    const ctx = new OffscreenCanvas(m.width, m.height).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0, m.width, m.height);
    return hasTransparency(ctx.getImageData(0, 0, m.width, m.height).data);
  }

  /** What the renderer draws behind the still, or null for white. */
  function backgroundPainter(image = bgImage): ((ctx: OffscreenCanvasRenderingContext2D, width: number, height: number) => void) | null {
    if (isClip || !stillHasAlpha || !backgroundActive(project.background, !!bgImage)) return null;
    const settings = $state.snapshot(project.background);
    return (ctx, width, height) => paintBackground(ctx, width, height, settings, image);
  }

  // Undo and redo change the project, so the background follows them like every other setting.
  $effect(() => {
    if (!hasSource || isClip || !renderer) return;
    void JSON.stringify(project.background);
    void bgImage;
    renderer.setBackground(backgroundPainter());
    dirty = true;
  });

  async function pickBackgroundImage(file: File) {
    if (!acceptStill(file.type)) {
      message = t('impact.unsupported');
      return;
    }
    try {
      const image = await decodeStill(file);
      bgImage?.close();
      bgImage = image;
      bgImageName = file.name;
      bgFile = file;
    } catch {
      message = t('impact.decodeFailed');
    }
  }

  // ---------- drawing ----------

  function optionsFor(i: number, overlay: boolean): DrawOptions {
    const f = frames![i];
    const imp = impactFor(project, f, timing.frameTimes[f.source] ?? 0);
    return { look: imp?.look ?? DEFAULT_LOOK, lightCenter: imp?.center ?? f.smear.center, showMask: overlay };
  }

  function drawWith(r: Renderer, i: number, image: CanvasImageSource, overlay: boolean, linesOnly = false) {
    if (source?.kind === 'clip') r.setFrame(image as TexImageSource);
    const m = maskFor(i, image);
    r.setMask(m.mask, m.width, m.height);
    r.draw(frames![i], { ...optionsFor(i, overlay), linesOnly });
  }

  function drawPreview() {
    if (!renderer || !frames || !source) return;
    const image = source.kind === 'still' ? source.image : clipImage;
    if (image && frames[index]) drawWith(renderer, index, image, showMask);
  }

  // ---------- opening files ----------

  function closeSource() {
    bgImage?.close();
    bgImage = null;
    bgImageName = null;
    bgFile = null;
    stillHasAlpha = false;
    playToken++;
    if (source?.kind === 'still') source.image.close();
    if (source?.kind === 'clip') source.clip.dispose();
    source = null;
    clipImage = null;
    stillMask = null;
    clipMasks.clear();
  }

  function startOver(next: Source, width: number, height: number, nextTiming: Timing, nextProject: Project) {
    size = { width, height };
    natural = next.kind === 'still' ? next.natural : null;
    sourceVideo = next.kind === 'clip' ? next.clip.sourceVideo : null;
    exportSettings = defaultSettings(width, height, sourceVideo);
    soundBytes = undefined;
    const m = maskSize(width, height);
    paint = createPaint(m.width, m.height);
    renderer!.setPaint(paint);
    source = next;
    isClip = next.kind === 'clip';
    timing = nextTiming;
    project = nextProject;
    selected = 0;
    history.clear();
    committed = JSON.stringify(nextProject);
    syncHistory();
    index = 0;
    frames = null;
    hasSource = true;
    message = null;
    linkNote = null;
    askIntense = false;
    dirty = true;
    applyPendingLink();
  }

  async function openFile(file: File | null) {
    if (!file || progress || !renderer) return; // never swap the picture during an export
    if (acceptClip(file.type)) return openClipFile(file);
    if (!acceptStill(file.type)) {
      message = t('impact.unsupported');
      return;
    }
    let opened: Awaited<ReturnType<typeof openImage>>;
    try {
      opened = await openImage(file);
    } catch {
      message = t('impact.decodeFailed');
      return;
    }
    if (!opened) return; // overtaken by a newer picture, or an export started meanwhile
    const { image } = opened;
    try {
      renderer.setImage(image);
    } catch {
      image.close();
      message = t('impact.decodeFailed');
      return;
    }
    closeSource();
    trim = null;
    stillHasAlpha = pictureHasTransparency(image);
    startOver({ kind: 'still', image, file, natural: opened.natural }, image.width, image.height, stillTiming(), newProject());
    playing = !reduceMotion;
    playStart = performance.now();
  }

  async function openClipFile(file: File) {
    if (clipTooLarge(file.size)) {
      message = t('impact.clipTooLarge');
      return;
    }
    opening = true;
    message = null;
    try {
      const length = await clipLengthUs(file);
      if (length > MAX_CLIP_US + 50_000) {
        trim = { file, lengthUs: length, startUs: 0 };
        return;
      }
      await useClip(file, 0);
    } catch (e) {
      clipFailed(e);
    } finally {
      opening = false;
    }
  }

  async function useClip(file: File, startUs: number) {
    opening = true;
    try {
      const clip = await openClip(file, startUs);
      const first = await clip.frame(0);
      if (!first) throw new ClipError('empty');
      renderer!.setImage(first as unknown as TexImageSource & { width: number; height: number });
      closeSource();
      trim = null;
      startOver({ kind: 'clip', clip }, clip.width, clip.height, { frameTimes: clip.frameTimes, durationUs: clip.durationUs, loops: false }, newProject([]));
      clipImage = first;
      playing = false;
    } catch (e) {
      clipFailed(e);
    } finally {
      opening = false;
    }
  }

  function clipFailed(e: unknown) {
    message = e instanceof ClipError && e.reason === 'empty' ? t('impact.clipEmpty') : t('impact.clipUnsupported');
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

  // ---------- playback and seeking ----------

  const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

  async function playClip(token: number) {
    if (source?.kind !== 'clip') return;
    const clip = source.clip;
    while (token === playToken && frames) {
      // Output frames in order; a held frame shows the same source picture again.
      const out = frames;
      const times = outTimes;
      const from = index >= out.length - 1 ? 0 : index;
      const start = performance.now() - times[from] / 1000;
      const pictures = clip.frames(out[from].source)[Symbol.asyncIterator]();
      let at = -1;
      let image: CanvasImageSource | null = null;
      try {
        for (let i = from; i < out.length; i++) {
          while (at < out[i].source) {
            const next = await pictures.next();
            if (next.done) break;
            at = next.value.index;
            image = next.value.image;
          }
          if (token !== playToken || out !== frames) return;
          const wait = start + times[i] / 1000 - performance.now();
          if (wait > 0) await sleep(wait);
          if (token !== playToken || out !== frames) return;
          clipImage = image;
          shownSource = at;
          index = i;
          dirty = true;
        }
      } finally {
        void pictures.return?.(undefined);
      }
      if (token !== playToken) return;
      index = out.length - 1;
    }
  }

  function setPlaying(on: boolean) {
    playing = on;
    playToken++;
    if (!on) return;
    if (source?.kind === 'clip') playClip(playToken);
    else playStart = performance.now() - outTimes[index] / 1000;
  }

  async function seek(i: number) {
    if (playing) setPlaying(false);
    index = i;
    dirty = true;
    if (source?.kind !== 'clip') return;
    const token = ++seekToken;
    const wanted = sourceOf(i);
    const image = await source.clip.frame(wanted);
    if (token !== seekToken || !image) return;
    clipImage = image;
    shownSource = wanted;
    dirty = true;
  }

  // ---------- impacts ----------

  function addImpact(center?: [number, number]) {
    const at = timing.frameTimes[sourceOf(index)];
    const base = current;
    const before = selected;
    project.impacts.push(newImpact(at, center ?? base?.center ?? [0.5, 0.5], base ? $state.snapshot(base.look) : DEFAULT_LOOK));
    selected = project.impacts.length - 1;
    commit(before);
  }

  /** Puts impact k on output frame i (the source frame shown there) and shows that frame. */
  function moveImpact(k: number, i: number) {
    const imp = project.impacts[k];
    if (!imp) return;
    const before = selected;
    imp.at = timing.frameTimes[sourceOf(i)];
    selected = k;
    commit(before);
    seek(i);
  }

  /** Whether the selected impact already sits on the frame on screen. */
  const impactHere = $derived(!!current && current.at === timing.frameTimes[sourceOf(index)]);

  function removeImpact() {
    const before = selected;
    project.impacts.splice(selected, 1);
    selected = Math.max(0, Math.min(selected, project.impacts.length - 1));
    commit(before);
  }

  // ---------- holds ----------

  const holdAt = $derived(timing.frameTimes[sourceOf(index)] ?? 0);
  const sortedHolds = $derived([...project.holds].sort((a, b) => a.at - b.at));
  const canHold = $derived(isClip && project.holds.length < MAX_HOLDS && !project.holds.some((h) => h.at === holdAt));

  function addHold() {
    if (!canHold) return;
    project.holds.push({ at: holdAt, durationUs: 500_000 });
    commit();
  }

  function removeHold(at: number) {
    project.holds = project.holds.filter((h) => h.at !== at);
    commit();
  }

  function setHoldLength(at: number, seconds: number) {
    const hold = project.holds.find((h) => h.at === at);
    if (hold) hold.durationUs = Math.round(seconds * 1e6);
  }

  function goToHold(at: number) {
    if (frames) seek(outputIndexAt(frames, timing, at));
  }

  function selectImpact(k: number) {
    selected = k;
    goToImpact();
  }

  function goToImpact() {
    if (current) seek(frames ? outputIndexAt(frames, timing, current.at) : frameIndexAt(timing.frameTimes, current.at));
  }

  function lookToAll() {
    if (!current) return;
    const look = $state.snapshot(current.look);
    for (const imp of project.impacts) imp.look = { ...look };
    commit();
  }

  // ---------- preset links ----------

  async function readHashLink() {
    if (!location.hash.startsWith(LINK_PREFIX)) return;
    const text = await decodeLink(location.hash);
    const tool = text && linkTool(text);
    const other = tool && tool !== 'impact' ? tool : null;
    otherTool = other && `/${other}/${location.hash}`;
    if (!text || other) {
      clearHash();
      linkNote = other ? t('link.forTool').replace('{tool}', t(`${other}.title`)) : t('impact.link.broken');
      return;
    }
    pendingLink = text;
    if (hasSource) applyPendingLink();
    else linkNote = t('impact.link.waiting');
  }

  function clearHash() {
    window.history.replaceState(null, '', location.pathname + location.search);
  }

  /** Puts the pending link's settings on the open picture or clip, as one undo step. */
  async function applyPendingLink() {
    const text = pendingLink;
    if (!text || !hasSource) return;
    pendingLink = null;
    clearHash();
    const on = timing;
    const c = client ?? useClient(await createTimelineClient(PRESETS));
    const fit = await c.readLink(text, { frameTimes: on.frameTimes, duration: on.durationUs, loops: on.loops });
    if (timing !== on) return; // another file opened meanwhile
    if (!fit.ok) {
      linkNote = t(fit.error.code === 'badVersion' ? 'impact.link.otherVersion' : 'impact.link.broken');
      return;
    }
    const total = linkImpactCount(text);
    const before = selected;
    const mask = JSON.stringify(project.mask);
    project = projectFromLink(fit, readWebPart(text, total));
    selected = 0;
    if (JSON.stringify(project.mask) !== mask) onMaskChange();
    commit(before);
    dirty = true;
    const notes = [t('impact.link.applied')];
    if (fit.impacts.length < total) notes.push(t('impact.link.droppedImpacts').replace('{n}', String(total - fit.impacts.length)));
    if (fit.droppedHolds.length > 0) notes.push(t('impact.link.droppedHolds').replace('{n}', String(fit.droppedHolds.length)));
    linkNote = notes.join(' ');
    askIntense = fit.intense;
  }

  function turnOnIntense() {
    project.intense = true;
    askIntense = false;
    commit();
  }

  async function copyLink() {
    const url = `${location.origin}${location.pathname}${LINK_PREFIX}${await encodeLink(linkJson(project))}`;
    try {
      await navigator.clipboard.writeText(url);
      linkToCopy = null;
      linkNote = t('impact.link.copied');
    } catch {
      linkToCopy = url;
      linkNote = t('impact.link.copyFailed');
    }
  }

  // ---------- undo and redo ----------

  function syncHistory() {
    canUndo = history.canUndo;
    canRedo = history.canRedo;
  }

  /** Records the project as one step if it changed since the last step. Called when a gesture ends. */
  function commit(selectedBefore = selected) {
    const now = JSON.stringify(project);
    if (now === committed) return;
    history.push({ kind: 'project', before: { project: committed, selected: selectedBefore }, after: { project: now, selected } });
    committed = now;
    syncHistory();
  }

  function recordPaint(before: Uint8Array) {
    if (!paint) return;
    const rect = changedRect(before, paint.rgba, paint.width, paint.height);
    if (!rect) return;
    history.push({ kind: 'paint', rect, before: readRect(before, paint.width, rect), after: readRect(paint.rgba, paint.width, rect) });
    syncHistory();
  }

  function restoreProject(saved: Saved) {
    const mask = JSON.stringify(project.mask);
    project = JSON.parse(saved.project);
    committed = saved.project;
    selected = Math.max(0, Math.min(saved.selected, project.impacts.length - 1));
    if (JSON.stringify(project.mask) !== mask) onMaskChange();
    dirty = true;
  }

  function restorePaint(rect: Rect, data: Uint8Array) {
    if (!paint) return;
    writeRect(paint.rgba, paint.width, rect, data);
    renderer?.setPaint(paint);
    dirty = true;
  }

  function undo() {
    if (dragging || progress) return;
    const step = history.undo();
    if (step?.kind === 'project') restoreProject(step.before);
    else if (step) restorePaint(step.rect, step.before);
    syncHistory();
  }

  function redo() {
    if (dragging || progress) return;
    const step = history.redo();
    if (step?.kind === 'project') restoreProject(step.after);
    else if (step) restorePaint(step.rect, step.after);
    syncHistory();
  }

  function onKey(e: KeyboardEvent) {
    const action = undoKey(e);
    if (!action || !hasSource) return;
    e.preventDefault();
    if (action === 'undo') undo();
    else redo();
  }

  // ---------- pointer: impact point or brush ----------

  function pointerAt(e: PointerEvent): [number, number] {
    return centerFromPointer(e.clientX, e.clientY, canvas.getBoundingClientRect());
  }

  function usePointer(e: PointerEvent, start: boolean) {
    const p = pointerAt(e);
    if (tool === 'point') {
      if (!current) addImpact(p);
      else current.center = p;
      return;
    }
    if (!paint || !renderer) return;
    paint.stroke(tool, (start ? null : lastPaint)?.[0] ?? p[0], (start ? null : lastPaint)?.[1] ?? p[1], p[0], p[1], brushSize);
    lastPaint = p;
    renderer.setPaint(paint);
    dirty = true;
  }

  function endPointer() {
    if (!dragging) return;
    dragging = false;
    lastPaint = null;
    if (strokeBefore) recordPaint(strokeBefore);
    strokeBefore = null;
    commit();
  }

  function clearPaint() {
    if (paint) {
      const before = paint.rgba.slice();
      paint.clear();
      recordPaint(before);
    }
    if (paint) renderer?.setPaint(paint);
    dirty = true;
  }

  // ---------- export ----------

  function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  /** An offscreen copy of the preview for exports and estimates: draws frames in order, or any frame on request. */
  interface ExportSurface {
    surface: OffscreenCanvas;
    draw: (i: number) => Promise<void>;
    /** Any frame, in any order; with linesOnly, only its lines on a transparent background. */
    drawAny: (i: number, linesOnly?: boolean) => Promise<void>;
    audio: () => Promise<AudioCopy | null>;
    close: () => void;
  }

  /** With `single`, for one frame as a PNG: a picture is drawn at its own size, not at the video's. */
  async function openSurface(single = false): Promise<ExportSurface> {
    const out = frames!;
    const surface = new OffscreenCanvas(size.width, size.height);
    const r = createRenderer(surface);
    r.setPaint(paint!);
    if (source!.kind === 'still') {
      const { image, file, natural } = source!; // masks are read from the image on screen, whatever size is drawn
      const own: ImageBitmap[] = [];
      const close = () => {
        r.dispose();
        own.forEach((picture) => picture.close());
      };
      try {
        if (single && (still!.width !== size.width || still!.height !== size.height)) {
          own.push(await decodeStill(file, async () => natural, () => still!));
          if (bgFile && project.background.kind === 'image') own.push(await decodeStill(bgFile, probeSize, (width, height) => fullSize({ width, height }, maxSide)));
        }
        r.setImage(own[0] ?? image);
        r.setBackground(backgroundPainter(own[1]));
      } catch (e) {
        close();
        throw e;
      }
      const drawAny = async (i: number, linesOnly = false) => drawWith(r, i, image, false, linesOnly);
      return { surface, draw: (i) => drawAny(i), drawAny, audio: async () => null, close };
    }
    const clip = source!.clip;
    const first = await clip.frame(0);
    r.setImage(first as unknown as TexImageSource & { width: number; height: number });
    let it: AsyncIterator<{ index: number; image: CanvasImageSource }> | null = null;
    let at = -1;
    let image: CanvasImageSource | null = first;
    return {
      surface,
      draw: async (i) => {
        it ??= clip.frames(0)[Symbol.asyncIterator]();
        while (at < out[i].source) {
          const next = await it.next();
          if (next.done) break;
          at = next.value.index;
          image = next.value.image;
        }
        drawWith(r, i, image!, false);
      },
      drawAny: async (i, linesOnly = false) => {
        const picture = await clip.frame(out[i].source);
        if (picture) drawWith(r, i, picture, false, linesOnly);
      },
      audio: () => clip.audio(),
      close: () => {
        void it?.return?.(undefined);
        r.dispose();
      },
    };
  }

  // ---------- export ----------

  let exportOpen = $state(false);
  let exportSettings = $state<ExportSettings>(defaultSettings(1, 1));
  let codecs = $state<VideoCodecChoice[]>([]);
  /** The clip's sound in bytes, or null without sound; undefined until looked up. */
  let soundBytes = $state<number | null | undefined>(undefined);
  let estimate = $state<{ busy: boolean; bytes: number | null }>({ busy: false, bytes: null });
  let estimateToken = 0;

  async function openExport() {
    if (!frames || progress) return;
    setPlaying(false); // the single-frame PNGs are of the frame on screen, so it must stay put
    exportOpen = true;
    codecs = await encodableCodecs(size.width, size.height);
    if (soundBytes === undefined) soundBytes = await measureSound();
  }

  async function measureSound(): Promise<number | null> {
    if (source?.kind !== 'clip') return null;
    const audio = await source.clip.audio();
    if (!audio) return null;
    let bytes = 0;
    for await (const packet of audio.packets()) bytes += packet.data.byteLength;
    return bytes;
  }

  // The estimate follows the settings, a moment after they stop changing.
  $effect(() => {
    if (!exportOpen || !frames) return;
    const settings = $state.snapshot(exportSettings);
    void soundBytes;
    const token = ++estimateToken;
    estimate = { busy: true, bytes: untrack(() => estimate.bytes) };
    const timer = setTimeout(async () => {
      const bytes = await estimateBytes(settings).catch(() => null);
      if (token === estimateToken) estimate = { busy: false, bytes };
    }, 250);
    return () => clearTimeout(timer);
  });

  function mp4Size(quality: Mp4Quality): number {
    const { codec, sound } = exportSettings.mp4;
    return mp4Bytes({ codec, quality, ...size, durationUs: outDuration, soundBytes: sound && soundBytes ? soundBytes : 0, source: sourceVideo });
  }

  const isSingle = (format: ExportSettings['format']) => format === 'frame' || format === 'lines';

  async function estimateBytes(settings: ExportSettings): Promise<number | null> {
    const count = frames!.length;
    if (settings.format === 'mp4') return mp4Size(settings.mp4.quality);
    const s = await openSurface(isSingle(settings.format));
    try {
      if (isSingle(settings.format)) {
        await s.drawAny(index, settings.format === 'lines');
        return (await s.surface.convertToBlob({ type: 'image/png' })).size;
      }
      if (settings.format === 'zip' || settings.format === 'mov') {
        // Flash frames and quiet frames differ a lot in size, so a few are measured, not only the first.
        const at = sampleIndices(count, 6);
        let bytes = 0;
        for (const i of at) {
          await s.drawAny(i);
          bytes += (await s.surface.convertToBlob({ type: 'image/png' })).size;
        }
        return estimateZipBytes(bytes / at.length, count) + (settings.format === 'mov' && settings.mov.sound && soundBytes ? soundBytes : 0);
      }
      const o = settings.format === 'gif' ? { ...settings.gif, colors: settings.gif.colors } : { ...settings.apng, colors: settings.apng.lossless ? 0 : settings.apng.colors };
      const samples = await measureAnimated({ canvas: s.surface, frameCount: count, drawAny: s.drawAny, format: settings.format === 'gif' ? 'gif' : 'apng', ...o });
      return samples ? animatedBytes(samples, count) + 1000 : null;
    } finally {
      s.close();
    }
  }

  async function runExport(run: (s: ExportSurface, signal: AbortSignal) => Promise<ExportResult>, fileName: string, total = frames?.length ?? 0, single = false) {
    if (!frames || !renderer || !source || progress) return;
    setPlaying(false);
    exportOpen = false;
    exportAbort = new AbortController();
    progress = { done: 0, total };
    message = null;
    let result: ExportResult;
    let s: ExportSurface | null = null;
    try {
      s = await openSurface(single);
      result = await run(s, exportAbort.signal);
    } catch (e) {
      result = { ok: false, reason: 'failed', detail: String(e) };
    } finally {
      s?.close();
    }
    progress = null;
    exportAbort = null;
    dirty = true;
    if (result.ok) {
      download(result.blob, fileName);
      if (result.audioDropped) message = t('impact.audioDropped');
    } else if (result.reason === 'unsupported') message = t('impact.exportUnsupported');
    else if (result.reason === 'failed') message = t('impact.exportFailed');
    else if (result.reason === 'tooLarge') message = t('impact.tooLarge');
  }

  const onProgress = (done: number, total: number) => (progress = { done, total });

  function startExport() {
    const settings = $state.snapshot(exportSettings);
    const frameCount = frames!.length;
    const frameTimes = outTimes;
    const durationUs = outDuration;
    const audioGaps = isClip && frames ? audioGapsFor(frames, timing) : [];
    if (settings.format === 'mp4') {
      const { codec, quality, sound } = settings.mp4;
      const original = sourceVideo;
      runExport(
        async (s, signal) =>
          exportMp4({ canvas: s.surface, frameCount, frameTimes, durationUs, draw: s.draw, audio: sound ? await s.audio() : null, audioGaps, codec, quality, source: original, onProgress, signal }),
        'impact-frames.mp4',
      );
    } else if (settings.format === 'mov') {
      const { sound } = settings.mov;
      runExport(
        async (s, signal) => exportMov({ canvas: s.surface, frameCount, frameTimes, durationUs, draw: s.draw, audio: sound ? await s.audio() : null, audioGaps, onProgress, signal }),
        'impact-frames.mov',
      );
    } else if (settings.format === 'frame' || settings.format === 'lines') {
      const at = index;
      const linesOnly = settings.format === 'lines';
      runExport(
        async (s) => {
          await s.drawAny(at, linesOnly);
          return { ok: true, blob: await s.surface.convertToBlob({ type: 'image/png' }) };
        },
        singleFrameName(settings.format, at, frameCount),
        1,
        true,
      );
    } else if (settings.format === 'zip') {
      runExport((s, signal) => exportFrames({ canvas: s.surface, frameCount, draw: s.draw, onProgress, signal }), framesZipName(isClip ? undefined : LOOP_FPS));
    } else {
      const format = settings.format === 'gif' ? 'gif' : 'apng';
      const o = format === 'gif' ? settings.gif : { ...settings.apng, colors: settings.apng.lossless ? 0 : settings.apng.colors };
      runExport(
        (s, signal) => exportAnimated({ canvas: s.surface, frameCount, frameTimes, durationUs, draw: s.draw, drawAny: s.drawAny, format, ...o, onProgress, signal }),
        format === 'gif' ? 'impact-frames.gif' : 'impact-frames.png',
      );
    }
  }

  /** Whether the frame on screen draws lines, for the lines-only PNG. */
  const linesHere = $derived(!!frames?.[index] && drawsLines(frames[index].lines, optionsFor(index, false).look));

  // ---------- overlay geometry, in canvas pixels ----------

  const unit = $derived(Math.min(size.width, size.height));
  const conePoints = $derived.by(() => {
    if (!current || current.look.emission !== 'cone') return null;
    const [cx, cy] = [current.center[0] * size.width, current.center[1] * size.height];
    const len = Math.hypot(size.width, size.height);
    const ray = (deg: number) => `${cx},${cy} ${cx + Math.cos((deg * Math.PI) / 180) * len},${cy + Math.sin((deg * Math.PI) / 180) * len}`;
    const half = Math.min(180, current.look.spread / 2);
    return [ray(current.look.direction - half), ray(current.look.direction + half), ray(current.look.direction)];
  });
</script>

<svelte:window ondragover={(e) => e.preventDefault()} ondrop={onDrop} onpaste={onPaste} onkeydown={onKey} />

<main class="impact" class:editing={hasSource}>
  <header class="topbar">
    <h1>{t('impact.title')}</h1>
    {#if hasSource}
      <div class="tools">
        <button type="button" onclick={undo} disabled={!canUndo || !!progress} title={t('impact.undoKeys')}>{t('impact.undo')}</button>
        <button type="button" onclick={redo} disabled={!canRedo || !!progress} title={t('impact.redoKeys')}>{t('impact.redo')}</button>
        <button type="button" onclick={() => fileInput.click()} disabled={!!progress}>{t('impact.chooseAnother')}</button>
        {#if !progress}<button type="button" class="primary export" onclick={openExport} disabled={!frames}>{t('impact.export')}</button>{/if}
      </div>
    {/if}
    {#if !hasSource}<LanguageSwitch />{/if}
  </header>

    <div class="stage">
      <div class="panel" class:empty={!hasSource}>
        <div class="frame" hidden={!hasSource}>
          <canvas
            bind:this={canvas}
            aria-label={t('impact.previewLabel')}
            class:brush={tool !== 'point'}
            onpointerdown={(e) => {
              if (progress) return;
              dragging = true;
              try {
                canvas.setPointerCapture(e.pointerId);
              } catch {
                // Capture only keeps the drag going outside the canvas; nothing depends on it.
              }
              if (tool !== 'point' && paint) strokeBefore = paint.rgba.slice();
              usePointer(e, true);
            }}
            onpointermove={(e) => {
              hover = pointerAt(e);
              if (dragging) usePointer(e, false);
            }}
            onpointerleave={() => (hover = null)}
            onpointerup={endPointer}
            onpointercancel={endPointer}
          ></canvas>
          <svg class="overlay" viewBox="0 0 {size.width} {size.height}" aria-hidden="true">
            {#if conePoints}
              {#each conePoints as pts, k (k)}
                <polyline points={pts} class:aim={k === 2} />
              {/each}
            {/if}
            {#each project.impacts as imp, k (k)}
              <g class="point" class:selected={k === selected} transform="translate({imp.center[0] * size.width} {imp.center[1] * size.height})">
                <circle r={unit * 0.025} />
                <line x1={-unit * 0.04} x2={unit * 0.04} y1="0" y2="0" />
                <line y1={-unit * 0.04} y2={unit * 0.04} x1="0" x2="0" />
              </g>
            {/each}
            {#if hover && tool !== 'point'}
              <circle class="brush-cursor" cx={hover[0] * size.width} cy={hover[1] * size.height} r={brushSize * Math.max(size.width, size.height)} />
            {/if}
          </svg>
        </div>

        {#if trim}
          <div class="drop">
            <p class="drop-title">{t('impact.trimTitle')}</p>
            <label>
              <span>{t('impact.trimStart').replace('{s}', (trim.startUs / 1e6).toFixed(1)).replace('{end}', ((trim.startUs + MAX_CLIP_US) / 1e6).toFixed(1))}</span>
              <input type="range" min="0" max={trim.lengthUs - MAX_CLIP_US} step="100000" bind:value={trim.startUs} />
            </label>
            <button type="button" class="primary" disabled={opening} onclick={() => trim && useClip(trim.file, trim.startUs)}>{t('impact.trimUse')}</button>
          </div>
        {:else if !hasSource}
          <div class="drop">
            <p class="drop-title">{t('impact.drop')}</p>
            <button type="button" class="primary" onclick={() => fileInput.click()}>{t('impact.chooseFile')}</button>
            <p class="formats">{t('impact.formats')}</p>
          </div>
        {/if}
      </div>

    </div>

    {#if hasSource}
      <div class="time">
        {#if progress}
          <ProgressBar
            {...progress}
            label={t('impact.exporting').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))}
            onstop={() => exportAbort?.abort()}
          />
        {/if}
        <Timeline
          {frames}
          frameTimes={outTimes}
          durationUs={outDuration}
          {index}
          pins={project.impacts.map((imp) => (frames ? outputIndexAt(frames, timing, imp.at) : frameIndexAt(outTimes, imp.at)))}
          {selected}
          {playing}
          disabled={!!progress}
          onplay={() => setPlaying(!playing)}
          onseek={seek}
          onselect={selectImpact}
          onmove={moveImpact}
        />
      </div>
    {/if}

    <aside class="controls" onchange={() => commit()}>
      {#if message}<p class="message" role="alert">{message}</p>{/if}
      {#if opening}<p class="hint" aria-live="polite">{t('impact.opening')}</p>{/if}
      {#if linkNote}<p class="hint" aria-live="polite">{linkNote}</p>{/if}
      {#if otherTool}<a href={otherTool}>{t('link.openTool')}</a>{/if}
      {#if askIntense}
        <div class="ask" role="group" aria-labelledby="ask-intense">
          <p id="ask-intense">{t('impact.link.askIntense')}</p>
          <p class="warning">{t('impact.intenseWarning')}</p>
          <div class="row">
            <button type="button" class="small" onclick={() => (askIntense = false)}>{t('impact.link.keepOff')}</button>
            <button type="button" class="small" onclick={turnOnIntense}>{t('impact.link.turnOn')}</button>
          </div>
        </div>
      {/if}

      {#if hasSource}
        <fieldset class="group" disabled={!!progress}>
          <legend>{t('impact.section.impact')}</legend>
          {#if project.impacts.length > 1}
            <div class="chips">
              {#each project.impacts as _imp, k (k)}
                <button type="button" class:selected={k === selected} onclick={() => selectImpact(k)}>{t('impact.impactN').replace('{n}', String(k + 1))}</button>
              {/each}
            </div>
          {/if}
          {#if current}
            <label>
              <span>{t('impact.preset')}</span>
              <select bind:value={current.preset}>
                {#each presetIds as id (id)}
                  <option value={id}>{t(`impact.preset.${id}`)}</option>
                {/each}
              </select>
            </label>
            <label>
              <span>{t('impact.intensity')}</span>
              <input type="range" min="0" max="1" step="0.01" bind:value={current.intensity} />
            </label>
            <label>
              <span>{t('impact.length')}</span>
              <input type="range" min="0" max="1" step="0.01" bind:value={current.length} />
            </label>
            <div class="sub">
              <h3>{t('impact.shake')}</h3>
              <label>
                <span>{t('impact.shakeStrength')}</span>
                <input type="range" min="0" max="2" step="0.05" bind:value={current.shake.strength} />
              </label>
              <label>
                <span>{t('impact.shakeLength')}</span>
                <input type="range" min="0" max="1" step="0.01" bind:value={current.shake.length} />
              </label>
              <label>
                <span>{t('impact.shakeAxis')}</span>
                <select bind:value={current.shake.axis}>
                  <option value="both">{t('impact.shakeAxis.both')}</option>
                  <option value="x">{t('impact.shakeAxis.x')}</option>
                  <option value="y">{t('impact.shakeAxis.y')}</option>
                </select>
              </label>
              <label>
                <span>{t('impact.shakeRate')}</span>
                <select bind:value={current.shake.rate}>
                  {#each [1, 2, 3, 4] as n (n)}
                    <option value={n}>{t(n === 1 ? 'impact.shakeRateOne' : 'impact.shakeRateN').replace('{n}', String(n))}</option>
                  {/each}
                </select>
              </label>
            </div>
            <p class="hint">{t('impact.dragCenter')}</p>
            <div class="row">
              <button type="button" class="small" onclick={goToImpact}>{t('impact.goToImpact')}</button>
              <button type="button" class="small" onclick={() => moveImpact(selected, index)} disabled={impactHere}>{t('impact.moveImpact')}</button>
              <button type="button" class="small" onclick={removeImpact}>{t('impact.removeImpact')}</button>
            </div>
          {:else}
            <p class="hint">{t('impact.noImpacts')}</p>
          {/if}
          <button type="button" onclick={() => addImpact()}>{t('impact.addImpact')}</button>
          {#if limited.length > 0}
            <p class="hint">{t('impact.limited').replace('{list}', limited.map((k) => k + 1).join(', '))}</p>
          {/if}
          <label class="inline">
            <input type="checkbox" bind:checked={project.intense} />
            {t('impact.intense')}
          </label>
          {#if project.intense}<p class="warning">{t('impact.intenseWarning')}</p>{/if}
        </fieldset>

        {#if isClip}
          <fieldset class="group" disabled={!!progress}>
            <legend>{t('impact.section.holds')}</legend>
            <p class="hint">{t('impact.holdsHint').replace('{max}', String(MAX_HOLDS))}</p>
            {#each sortedHolds as hold (hold.at)}
              <div class="hold">
                <label>
                  <span>{t('impact.holdFrame').replace('{n}', String(frameIndexAt(timing.frameTimes, hold.at) + 1)).replace('{s}', (hold.durationUs / 1e6).toFixed(2))}</span>
                  <input
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.05"
                    value={hold.durationUs / 1e6}
                    oninput={(e) => setHoldLength(hold.at, Number((e.currentTarget as HTMLInputElement).value))}
                  />
                </label>
                <div class="row">
                  <button type="button" class="small" onclick={() => goToHold(hold.at)}>{t('impact.goToHold')}</button>
                  <button type="button" class="small" onclick={() => removeHold(hold.at)}>{t('impact.removeHold')}</button>
                </div>
              </div>
            {/each}
            <button type="button" onclick={addHold} disabled={!canHold}>{t('impact.holdThis')}</button>
          </fieldset>
        {/if}

        {#if current}
          <LightControls
            bind:look={current.look}
            disabled={!!progress}
            onchange={() => (dirty = true)}
            onapplyall={project.impacts.length > 1 ? lookToAll : undefined}
          />
        {/if}

        {#if !isClip && stillHasAlpha}
          <BackgroundControls bind:background={project.background} imageName={bgImageName} disabled={!!progress} onpickimage={pickBackgroundImage} />
        {/if}

        <MaskControls
          bind:mask={project.mask}
          bind:tool
          bind:brushSize
          bind:showMask
          disabled={!!progress}
          onmaskchange={onMaskChange}
          onclearpaint={clearPaint}
          onshowchange={() => (dirty = true)}
        />

        <fieldset class="group share">
          <legend>{t('impact.section.share')}</legend>
          <button type="button" onclick={copyLink}>{t('impact.link.copy')}</button>
          <p class="hint">{t('impact.link.copyHint')}</p>
          {#if linkToCopy}
            <input class="link" type="text" readonly value={linkToCopy} aria-label={t('impact.link.copy')} onfocus={(e) => e.currentTarget.select()} />
          {/if}
        </fieldset>
      {/if}

      <p class="privacy">{t('impact.privacy')}</p>
      {#if backend}
        <p class="backend">{t(backend === 'wasm' ? 'impact.backendWasm' : 'impact.backendStandin')}</p>
      {/if}
    </aside>

  <input
    bind:this={fileInput}
    type="file"
    accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm,image/gif"
    hidden
    onchange={(e) => {
      openFile(fileFromEvent(e));
      fileInput.value = '';
    }}
  />
  {#if hasSource}
    <ExportDialog
      bind:open={exportOpen}
      bind:settings={exportSettings}
      {codecs}
      hasSound={!!soundBytes}
      width={size.width}
      height={size.height}
      {still}
      clipSize={sourceVideo}
      frameNumber={index + 1}
      linesHere={linesHere}
      {estimate}
      onexport={startExport}
      likeOriginal={sourceVideo !== null}
      {mp4Size}
    />
  {/if}
</main>

<style>
  /* Editing: the page is the size of the window, like a video editor. The preview fills the middle, settings
     scroll on the right, and the transport and timeline run across the bottom. */
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 21rem;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-areas: 'top top' 'stage side' 'time time';
    gap: 0.9rem 1.25rem;
    max-width: 96rem;
    margin: 0 auto;
    padding: 0.9rem clamp(0.75rem, 2vw, 1.5rem) 1rem;
  }

  main.editing { height: 100dvh; }

  .topbar { grid-area: top; display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; min-width: 0; }

  h1 {
    margin: 0;
    font-size: clamp(1.6rem, 3vw, 2.2rem);
    font-weight: 900;
    font-style: italic;
    letter-spacing: -0.03em;
    line-height: 1;
    transform: skewX(-8deg);
    transform-origin: left bottom;
  }

  .tools { display: flex; gap: 0.5rem; margin-left: auto; flex-wrap: wrap; }

  .tools .export { font-size: 1.05rem; padding: 0.55rem 1.3rem; }

  .stage { grid-area: stage; min-height: 0; display: grid; }

  .panel {
    border: 6px solid var(--ink);
    background: var(--paper);
    display: grid;
    place-items: center;
    min-height: min(70dvh, 34rem);
    padding: 0.75rem;
    overflow: hidden;
  }

  main.editing .panel { min-height: 0; }

  /* Screentone: the empty panel is printed with halftone dots. */
  .panel.empty {
    background-image: radial-gradient(var(--tone) 22%, transparent 24%);
    background-size: 9px 9px;
  }

  .frame { position: relative; line-height: 0; }
  .frame[hidden] { display: none; }

  canvas {
    display: block;
    max-width: 100%;
    max-height: calc(100dvh - 17rem);
    width: auto;
    height: auto;
    touch-action: none;
    cursor: crosshair;
  }

  canvas.brush { cursor: none; }

  .overlay { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
  .overlay * { vector-effect: non-scaling-stroke; fill: none; }
  .overlay polyline { stroke: var(--accent); stroke-width: 2; stroke-dasharray: 6 5; }
  .overlay polyline.aim { stroke-dasharray: none; stroke-width: 1.5; opacity: 0.6; }
  .overlay .point { stroke: var(--paper); stroke-width: 4; opacity: 0.55; }
  .overlay .point circle, .overlay .point line { paint-order: stroke; }
  .overlay .point.selected { stroke: var(--accent); stroke-width: 2.5; opacity: 1; }
  .overlay .brush-cursor { stroke: var(--accent); stroke-width: 2; }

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

  .drop label { display: grid; gap: 0.3rem; font-weight: 700; width: 100%; }

  .formats { margin: 0; color: var(--muted); font-size: 0.875rem; }

  .time { grid-area: time; min-width: 0; }

  .controls {
    grid-area: side;
    display: grid;
    align-content: start;
    gap: 1rem;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding-right: 0.25rem;
  }

  :global(.controls .group) {
    display: grid;
    gap: 0.8rem;
    margin: 0;
    padding: 0.75rem 0.9rem 0.9rem;
    border: 3px solid var(--ink);
    min-width: 0;
  }

  :global(.controls legend) { font-weight: 900; padding: 0 0.35rem; }

  :global(.controls label) { display: grid; gap: 0.3rem; font-weight: 700; font-size: 0.92rem; min-width: 0; }

  :global(.controls label.inline) { display: flex; gap: 0.45rem; align-items: baseline; font-weight: 400; }

  :global(.controls .choice), :global(.controls .tones) { display: grid; gap: 0.3rem; }

  :global(.controls .label) { font-weight: 700; font-size: 0.92rem; }

  :global(.controls label .value) { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }

  :global(.controls select) { font: inherit; width: 100%; min-width: 0; padding: 0.3rem; border: 2px solid var(--ink); background: var(--paper); }

  :global(.controls input[type='color']) { width: 2.2rem; height: 1.6rem; border: 2px solid var(--ink); padding: 0; background: none; }

  .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }

  .hint, .privacy { margin: 0; color: var(--muted); font-size: 0.9rem; }

  .ask { display: grid; gap: 0.5rem; border: 2px solid var(--ink); padding: 0.6rem; }
  .ask p { margin: 0; }
  .link { width: 100%; font: inherit; font-size: 0.8rem; }
  .warning { margin: 0; font-size: 0.9rem; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }

  .privacy { border-top: 3px solid var(--ink); padding-top: 0.75rem; color: var(--ink); font-weight: 700; }

  .backend { margin: 0; color: var(--muted); font-size: 0.8rem; }

  .message { margin: 0; padding: 0.75rem; border: 3px solid var(--ink); font-weight: 700; }

  .share { justify-items: start; }

  /* Shake sits inside the impact group, under a dashed rule like a panel border in a storyboard. */
  .sub { display: grid; gap: 0.8rem; border-top: 2px dashed var(--ink); padding-top: 0.6rem; }
  .sub h3 { margin: 0; font-size: 0.92rem; font-weight: 900; }

  .hold { display: grid; gap: 0.4rem; padding-bottom: 0.6rem; border-bottom: 2px dashed var(--ink); }

  :global(.controls .row) { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }

  /* Buttons: flat, outlined in ink, filled in ink when pressed. */
  :global(.impact button) {
    font: inherit;
    font-weight: 700;
    padding: 0.45rem 0.9rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
    cursor: pointer;
    line-height: 1.2;
  }

  :global(.impact button:hover:not(:disabled)), :global(.impact button:active:not(:disabled)),
  :global(.impact button.selected), :global(.impact button.primary) {
    background: var(--ink);
    color: var(--paper);
  }

  :global(.impact button.primary:hover:not(:disabled)) { box-shadow: inset 0 0 0 2px var(--paper); }

  :global(.impact button.small) { padding: 0.2rem 0.6rem; font-size: 0.85rem; }

  :global(.impact button:disabled) { opacity: 0.4; cursor: default; }

  /* Sliders: a hatched track in a thin ink outline, filled solid ink up to the value, with a square
     ink thumb. The fill is the thumb's shadow, clipped by the track. */
  :global(.impact input[type='range']:not(.scrub)) {
    appearance: none;
    width: 100%;
    height: 1rem;
    margin: 0;
    background: transparent;
    overflow: hidden;
    cursor: pointer;
  }

  :global(.impact input[type='range']:not(.scrub)::-webkit-slider-runnable-track) {
    height: 1rem;
    border: 2px solid var(--ink);
    background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px);
  }

  :global(.impact input[type='range']:not(.scrub)::-moz-range-track) {
    height: 0.75rem;
    border: 2px solid var(--ink);
    background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 5px);
  }

  :global(.impact input[type='range']:not(.scrub)::-webkit-slider-thumb) {
    appearance: none;
    width: 0.7rem;
    height: 0.75rem;
    background: var(--ink);
    border: 0;
    box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper);
  }

  :global(.impact input[type='range']:not(.scrub)::-moz-range-thumb) {
    width: 0.7rem;
    height: 0.75rem;
    background: var(--ink);
    border: 0;
    border-radius: 0;
    box-shadow: -100vw 0 0 100vw var(--ink), 0 0 0 1px var(--paper);
  }

  @media (max-width: 52rem) {
    main, main.editing {
      height: auto;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: none;
      grid-template-areas: 'top' 'stage' 'time' 'side';
    }
    .controls { overflow: visible; padding-right: 0; }
    .panel { min-height: 50dvh; border-width: 4px; padding: 0.5rem; }
    canvas { max-height: 62dvh; }
  }
</style>
