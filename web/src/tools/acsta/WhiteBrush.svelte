<script lang="ts">
  // The white plate by hand: take white away where light should come through the ink, or put it back.
  import { t } from '../../core/i18n';
  import { emptyMask } from './white';

  interface Props {
    open: boolean;
    art: OffscreenCanvas;
    /** Where white may go, as alpha; null is everywhere. */
    mask: OffscreenCanvas | null;
    onchange: (mask: OffscreenCanvas | null) => void;
  }
  let { open = $bindable(), art, mask, onchange }: Props = $props();

  const STEPS = 20;
  let dialog: HTMLDialogElement;
  let canvas: HTMLCanvasElement;
  let erasing = $state(true);
  let size = $state(8); // percent of the longer side
  let steps = $state.raw<ImageData[]>([]);
  let work: OffscreenCanvasRenderingContext2D | null = null;
  let stroke: { id: number; x: number; y: number } | null = null;

  const read = (w: OffscreenCanvasRenderingContext2D) => w.getImageData(0, 0, w.canvas.width, w.canvas.height);

  $effect(() => {
    if (open && !dialog.open) start();
    if (!open && dialog.open) dialog.close();
  });

  function start() {
    work = emptyMask(art).getContext('2d', { willReadFrequently: true })!;
    if (mask) {
      work.clearRect(0, 0, work.canvas.width, work.canvas.height);
      work.drawImage(mask, 0, 0, work.canvas.width, work.canvas.height);
    }
    steps = [];
    dialog.showModal();
    show();
  }

  /** The ink over its white; where there is none, over the hatching behind the canvas. */
  function show() {
    if (!work) return;
    const { width, height } = work.canvas;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const g = canvas.getContext('2d')!;
    g.globalCompositeOperation = 'copy';
    g.drawImage(art, 0, 0, width, height);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#fff';
    g.fillRect(0, 0, width, height);
    g.globalCompositeOperation = 'destination-in';
    g.drawImage(work.canvas, 0, 0);
    g.globalAlpha = 0.45; // ink alone is see-through
    g.globalCompositeOperation = 'destination-over';
    g.drawImage(art, 0, 0, width, height);
    g.globalAlpha = 1;
    // The ink itself, solid where the white is.
    const solid = new OffscreenCanvas(width, height);
    const s = solid.getContext('2d')!;
    s.drawImage(art, 0, 0, width, height);
    s.globalCompositeOperation = 'destination-in';
    s.drawImage(work.canvas, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(solid, 0, 0);
  }

  function at(e: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * canvas.width, y: ((e.clientY - box.top) / box.height) * canvas.height };
  }

  function paint(from: { x: number; y: number }, to: { x: number; y: number }) {
    if (!work) return;
    work.globalCompositeOperation = erasing ? 'destination-out' : 'source-over';
    work.lineCap = 'round';
    work.lineWidth = (size / 100) * Math.max(canvas.width, canvas.height);
    work.strokeStyle = work.fillStyle = '#fff';
    work.beginPath();
    work.moveTo(from.x, from.y);
    work.lineTo(to.x, to.y);
    work.stroke();
    // A line without length draws nothing, so a tap needs its own dot.
    work.beginPath();
    work.arc(to.x, to.y, work.lineWidth / 2, 0, 2 * Math.PI);
    work.fill();
    work.globalCompositeOperation = 'source-over';
    show();
  }

  function down(e: PointerEvent) {
    if (e.button !== 0 || stroke || !work) return;
    canvas.setPointerCapture(e.pointerId);
    steps = [...steps.slice(1 - STEPS), read(work)];
    const p = at(e);
    stroke = { id: e.pointerId, ...p };
    paint(p, p);
  }

  function move(e: PointerEvent) {
    if (stroke?.id !== e.pointerId) return;
    const p = at(e);
    paint(stroke, p);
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

  function reset() {
    if (!work) return;
    steps = [...steps.slice(1 - STEPS), read(work)];
    work.fillStyle = '#fff';
    work.fillRect(0, 0, work.canvas.width, work.canvas.height);
    show();
  }

  function done() {
    if (!work) return;
    const { data } = read(work);
    let whole = true;
    for (let i = 3; i < data.length && whole; i += 4) whole = data[i] === 255;
    onchange(whole ? null : work.canvas);
    open = false;
  }
</script>

<dialog bind:this={dialog} class="brush" aria-labelledby="brush-title" onclose={() => (open = false)}>
  <header>
    <h2 id="brush-title">{t('acsta.brush.title')}</h2>
    <p>{t('acsta.brush.intro')}</p>
  </header>
  <div class="paper">
    <canvas bind:this={canvas} aria-label={t('acsta.brush.canvas')} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}></canvas>
  </div>
  <div class="actions">
    <div class="row" role="group" aria-label={t('acsta.brush.title')}>
      <button type="button" aria-pressed={erasing} onclick={() => (erasing = true)}>{t('acsta.brush.erase')}</button>
      <button type="button" aria-pressed={!erasing} onclick={() => (erasing = false)}>{t('acsta.brush.restore')}</button>
    </div>
    <label class="size"><span class="name">{t('acsta.brush.size')}</span><input type="range" min="1" max="30" step="1" bind:value={size} /></label>
    <button type="button" disabled={!steps.length} onclick={undo}>{t('acsta.brush.undo')}</button>
    <button type="button" onclick={reset}>{t('acsta.brush.reset')}</button>
    <span class="end">
      <button type="button" onclick={() => (open = false)}>{t('acsta.brush.cancel')}</button>
      <button type="button" class="primary" onclick={done}>{t('acsta.brush.done')}</button>
    </span>
  </div>
</dialog>

<style>
  .brush { width: min(60rem, calc(100vw - 2rem)); height: calc(100dvh - 2rem); padding: 0; border: 3px solid var(--ink); background: var(--paper); color: var(--ink); }
  .brush[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
  .brush::backdrop { background: color-mix(in srgb, var(--ink) 45%, transparent); }
  header { padding: 0.9rem 1.1rem 0.7rem; border-bottom: 3px solid var(--ink); }
  h2 { margin: 0; font-size: 1.3rem; font-weight: 900; }
  header p { margin: 0.25rem 0 0; color: var(--muted); font-size: 0.92rem; }
  /* Teal hatching shows through where there is ink without white. */
  .paper { min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; padding: 0.75rem; background: repeating-linear-gradient(45deg, #8fc9c0 0 6px, #6fb3a9 6px 12px); }
  canvas { max-width: 100%; max-height: 100%; min-width: 0; min-height: 0; cursor: crosshair; touch-action: none; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; padding: 0.7rem 1.1rem; border-top: 3px solid var(--ink); }
  .size { display: grid; gap: 0.2rem; width: 10rem; }
  .end { margin-left: auto; display: flex; gap: 0.6rem; }
</style>
