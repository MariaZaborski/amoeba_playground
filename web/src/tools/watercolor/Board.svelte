<script lang="ts">
  // The board's tilt: a round pad whose knob lies where the water would run to.
  import { t } from '../../core/i18n';
  import { STEEPEST, tiltWithin } from './project';

  let { tilt, onchange }: { tilt: [number, number]; onchange: (tilt: [number, number]) => void } = $props();

  let pad: HTMLDivElement;
  const degrees = $derived(Math.round(Math.hypot(...tilt)));
  const way = $derived.by(() => {
    const names = ['right', 'downRight', 'down', 'downLeft', 'left', 'upLeft', 'up', 'upRight'];
    return t(`watercolor.way.${names[(Math.round(Math.atan2(tilt[1], tilt[0]) / (Math.PI / 4)) + 8) % 8]}`);
  });

  function point(e: PointerEvent) {
    if (!(e.buttons & 1)) return;
    const box = pad.getBoundingClientRect();
    const at = (v: number, from: number, size: number) => ((v - from) / size - 0.5) * 2 * STEEPEST;
    const next = tiltWithin([at(e.clientX, box.left, box.width), at(e.clientY, box.top, box.height)]);
    onchange(Math.hypot(...next) < 5 ? [0, 0] : next); // easy to lay flat
  }

  function key(e: KeyboardEvent) {
    const step = { ArrowRight: [5, 0], ArrowLeft: [-5, 0], ArrowDown: [0, 5], ArrowUp: [0, -5], Home: [-tilt[0], -tilt[1]] }[e.key];
    if (!step) return;
    e.preventDefault();
    onchange(tiltWithin([tilt[0] + step[0], tilt[1] + step[1]]));
  }
</script>

<div class="board">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={pad}
    class="pad"
    role="slider"
    tabindex="0"
    aria-label={t('watercolor.tilt')}
    aria-valuemin="0"
    aria-valuemax={STEEPEST}
    aria-valuenow={degrees}
    aria-valuetext={degrees ? t('watercolor.tiltValue').replace('{n}', String(degrees)).replace('{way}', way) : t('watercolor.flat')}
    onpointerdown={(e) => { pad.setPointerCapture(e.pointerId); point(e); }}
    onpointermove={point}
    onkeydown={key}
  >
    <svg viewBox="-50 -50 100 100" aria-hidden="true">
      <circle r="24" /><path d="M-48 0H48M0-48V48" /><line class="lean" x2={(48 * tilt[0]) / STEEPEST} y2={(48 * tilt[1]) / STEEPEST} />
      <circle class="knob" r="8" cx={(41 * tilt[0]) / STEEPEST} cy={(41 * tilt[1]) / STEEPEST} />
    </svg>
  </div>
  <button type="button" disabled={!degrees} title={t('watercolor.layFlat')} onclick={() => onchange([0, 0])}>{degrees ? `${t('watercolor.tilt')} ${degrees}°` : t('watercolor.flat')}</button>
</div>

<style>
  .board { display: grid; justify-items: center; gap: 0.35rem; }
  .pad { width: 6rem; height: 6rem; border: 2px solid var(--ink); border-radius: 50%; touch-action: none; cursor: grab; }
  .pad:active { cursor: grabbing; }
  svg { display: block; width: 100%; height: 100%; overflow: visible; }
  svg :is(circle, path) { fill: none; stroke: var(--tone); stroke-width: 1; }
  svg .lean { stroke: var(--ink); stroke-width: 3; }
  svg .knob { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
  .board button { padding: 0.25rem 0.5rem; font-size: 0.85rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
</style>
