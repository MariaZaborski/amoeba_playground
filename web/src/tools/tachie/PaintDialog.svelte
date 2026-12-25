<script lang="ts">
  // Painting over a drawing: what sways, or where a variant may differ from the base. The paint shows as a tint and
  // is kept as alpha.
  import { t } from '../../core/i18n';

  interface Props {
    open: boolean;
    art: ImageBitmap;
    /** Painted already, as alpha at any size; null is nothing. */
    paint: OffscreenCanvas | null;
    /** The part of the drawing to work on, in its pixels. */
    box: { x: number; y: number; width: number; height: number };
    title: string;
    intro: string;
    onchange: (paint: OffscreenCanvas | null) => void;
  }
  let { open = $bindable(), art, paint, box, title, intro, onchange }: Props = $props();

  const SIDE = 1024; // the paint's longer side
  const STEPS = 20;
  let dialog: HTMLDialogElement;
  let canvas: HTMLCanvasElement;
  let erasing = $state(false);
  let size = $state(5); // percent of the longer side of what shows
  let steps = $state.raw<ImageData[]>([]);
  let work: OffscreenCanvasRenderingContext2D | null = null;
  let stroke: { id: number; x: number; y: number } | null = null;

  const read = (w: OffscreenCanvasRenderingContext2D) => w.getImageData(0, 0, w.canvas.width, w.canvas.height);

  $effect(() => {
    if (open && !dialog.open) start();
    if (!open && dialog.open) dialog.close();
  });

  function start() {
    const k = Math.min(1, SIDE / Math.max(art.width, art.height));
    work = new OffscreenCanvas(Math.max(1, Math.round(art.width * k)), Math.max(1, Math.round(art.height * k))).getContext('2d', { willReadFrequently: true })!;
    if (paint) work.drawImage(paint, 0, 0, work.canvas.width, work.canvas.height);
    steps = [];
    erasing = false;
    const zoom = Math.min(4, Math.max(1, 900 / Math.max(box.width, box.height)));
    Object.assign(canvas, { width: Math.round(box.width * zoom), height: Math.round(box.height * zoom) });
    dialog.showModal();
    show();
  }

  function show() {
    if (!work) return;
    const g = canvas.getContext('2d')!;
    const { width, height } = canvas;
    const k = work.canvas.width / art.width;
    g.globalCompositeOperation = 'copy';
    g.globalAlpha = 1;
    g.drawImage(work.canvas, box.x * k, box.y * k, box.width * k, box.height * k, 0, 0, width, height);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ff2f92';
    g.fillRect(0, 0, width, height);
    const tint = new OffscreenCanvas(width, height);
    tint.getContext('2d')!.drawImage(canvas, 0, 0);
    g.globalCompositeOperation = 'copy';
    g.drawImage(art, box.x, box.y, box.width, box.height, 0, 0, width, height);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 0.6;
    g.drawImage(tint, 0, 0);
    g.globalAlpha = 1;
  }

  /** Where the pointer is, on the paint. */
  function at(e: PointerEvent) {
    const shown = canvas.getBoundingClientRect();
    const k = work!.canvas.width / art.width;
    return { x: (box.x + ((e.clientX - shown.left) / shown.width) * box.width) * k, y: (box.y + ((e.clientY - shown.top) / shown.height) * box.height) * k };
  }

  function draw(from: { x: number; y: number }, to: { x: number; y: number }) {
    if (!work) return;
    work.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    work.lineCap = 'round';
    work.lineWidth = (size / 100) * Math.max(box.width, box.height) * (work.canvas.width / art.width);
    work.beginPath();
    work.moveTo(from.x, from.y);
    work.lineTo(to.x, to.y);
    work.stroke();
    // A line without length draws nothing, so a tap needs its own dot.
    work.beginPath();
    work.arc(to.x, to.y, work.lineWidth / 2, 0, 2 * Math.PI);
    work.fill();
    show();
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || stroke || !work) return;
    canvas.setPointerCapture(e.pointerId);
    steps = [...steps.slice(1 - STEPS), read(work)];
    const p = at(e);
    stroke = { id: e.pointerId, ...p };
    draw(p, p);
  }

  function move(e: PointerEvent) {
    if (stroke?.id !== e.pointerId) return;
    const p = at(e);
    draw(stroke, p);
    stroke = { id: e.pointerId, ...p };
  }

  const up = (e: PointerEvent) => stroke?.id === e.pointerId && (stroke = null);

  function undo() {
    const last = steps.at(-1);
    if (!last || !work) return;
    work.putImageData(last, 0, 0);
    steps = steps.slice(0, -1);
    show();
  }

  function clear() {
    if (!work) return;
    steps = [...steps.slice(1 - STEPS), read(work)];
    work.clearRect(0, 0, work.canvas.width, work.canvas.height);
    show();
  }

  function done() {
    if (!work) return;
    const { data } = read(work);
    let empty = true;
    for (let i = 3; i < data.length && empty; i += 4) empty = data[i] < 128;
    onchange(empty ? null : work.canvas);
    open = false;
  }
</script>

<dialog bind:this={dialog} class="paint" aria-labelledby="paint-title" onclose={() => (open = false)}>
  <header>
    <h2 id="paint-title">{title}</h2>
    <p>{intro}</p>
  </header>
  <div class="paper">
    <canvas bind:this={canvas} aria-label={title} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}></canvas>
  </div>
  <div class="actions">
    <div class="row" role="group" aria-label={title}>
      <button type="button" aria-pressed={!erasing} onclick={() => (erasing = false)}>{t('tachie.paint.paint')}</button>
      <button type="button" aria-pressed={erasing} onclick={() => (erasing = true)}>{t('tachie.paint.erase')}</button>
    </div>
    <label class="size"><span class="name">{t('tachie.paint.size')}</span><input type="range" min="1" max="25" step="0.5" bind:value={size} /></label>
    <button type="button" disabled={!steps.length} onclick={undo}>{t('tachie.undo')}</button>
    <button type="button" onclick={clear}>{t('tachie.paint.clear')}</button>
    <span class="end">
      <button type="button" onclick={() => (open = false)}>{t('tachie.paint.cancel')}</button>
      <button type="button" class="primary" onclick={done}>{t('tachie.paint.done')}</button>
    </span>
  </div>
</dialog>

<style>
  .paint { width: min(60rem, calc(100vw - 2rem)); height: calc(100dvh - 2rem); padding: 0; border: 3px solid var(--ink); background: var(--paper); color: var(--ink); }
  .paint[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
  .paint::backdrop { background: color-mix(in srgb, var(--ink) 45%, transparent); }
  header { padding: 0.9rem 1.1rem 0.7rem; border-bottom: 3px solid var(--ink); }
  h2 { margin: 0; font-size: 1.3rem; font-weight: 900; }
  header p { margin: 0.25rem 0 0; color: var(--muted); font-size: 0.92rem; }
  .paper { min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; padding: 0.75rem; background: #dfe4e2; }
  canvas { max-width: 100%; max-height: 100%; min-width: 0; min-height: 0; cursor: crosshair; touch-action: none; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.7rem 1.1rem; border-top: 3px solid var(--ink); }
  .size { display: grid; gap: 0.2rem; width: 10rem; }
  .end { margin-left: auto; display: flex; gap: 0.6rem; }
</style>
