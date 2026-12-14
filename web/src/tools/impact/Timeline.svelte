<script lang="ts">
  // The transport and the timeline under the preview: play, step, where we are; then a ruler with one cell per
  // frame, the light / shadow frames marked on it, held frames underlined, a playhead, and the impacts as numbered
  // pins. Everything is in output frames: a held frame takes as many cells as it is shown for. A pin is dragged
  // along the ruler, or moved a frame at a time with the arrow keys, to move its impact.
  import type { FrameParams } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { frameFromPointer } from './project';

  let { frames, frameTimes, durationUs, index, pins, selected, playing, disabled = false, onplay, onseek, onselect, onmove }: {
    frames: FrameParams[] | null;
    frameTimes: number[];
    durationUs: number;
    index: number;
    /** The output frame each impact sits on, in impact order. */
    pins: number[];
    selected: number;
    playing: boolean;
    disabled?: boolean;
    onplay: () => void;
    onseek: (index: number) => void;
    onselect: (k: number) => void;
    /** Move impact k to output frame `to`. */
    onmove: (k: number, to: number) => void;
  } = $props();

  let pinRow: HTMLDivElement;
  /** The pin being dragged and the frame it is over; null when no drag has started. */
  let drag = $state<{ k: number; to: number; startX: number; moved: boolean } | null>(null);
  /** A drag ends with a click on the pin; that click must not select-and-seek back to where the pin was. */
  let swallowClick = false;

  function pinDown(e: PointerEvent, k: number) {
    if (disabled || e.button !== 0) return;
    drag = { k, to: pins[k], startX: e.clientX, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function pinMove(e: PointerEvent) {
    if (!drag) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < 4) return;
    drag.moved = true;
    const to = frameFromPointer(e.clientX, pinRow.getBoundingClientRect(), count);
    if (to !== drag.to) {
      drag.to = to;
      onseek(to);
    }
  }

  function pinUp() {
    if (!drag) return;
    const { k, to, moved } = drag;
    drag = null;
    if (!moved) return;
    swallowClick = true;
    if (to !== pins[k]) onmove(k, to);
  }

  function pinClick(k: number) {
    if (swallowClick) {
      swallowClick = false;
      return;
    }
    onselect(k);
  }

  function pinKey(e: KeyboardEvent, k: number) {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!step || disabled) return;
    e.preventDefault();
    const to = Math.min(count - 1, Math.max(0, pins[k] + step));
    if (to !== pins[k]) onmove(k, to);
  }

  const count = $derived(Math.max(1, frameTimes.length));
  /** The center of frame i's cell. */
  const pos = (i: number) => `${((i + 0.5) / count) * 100}%`;
  /** Ruler ticks every frame for short timelines, every 10 frames past 150. */
  const tickEvery = $derived(count > 150 ? 10 : 1);
  /** Runs of repeated frames, as [first repeat, length]. */
  const held = $derived.by(() => {
    const runs: [number, number][] = [];
    (frames ?? []).forEach((f, i) => {
      if (i === 0 || f.source !== frames![i - 1].source) return;
      const last = runs[runs.length - 1];
      if (last && last[0] + last[1] === i) last[1]++;
      else runs.push([i, 1]);
    });
    return runs;
  });

  function clock(us: number) {
    const s = Math.max(0, us) / 1e6;
    const m = Math.floor(s / 60);
    return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
  }
</script>

<div class="timeline" style:--count={count} style:--tick={tickEvery}>
  <div class="transport">
    <button type="button" class="play" {disabled} onclick={onplay}>{playing ? t('impact.pause') : t('impact.play')}</button>
    <button type="button" class="step" {disabled} onclick={() => onseek(Math.max(0, index - 1))} aria-label={t('impact.prevFrame')}>◀</button>
    <button type="button" class="step" {disabled} onclick={() => onseek(Math.min(count - 1, index + 1))} aria-label={t('impact.nextFrame')}>▶</button>
    <span class="count">{t('impact.frameOf').replace('{n}', String(index + 1)).replace('{total}', String(count))}</span>
    <span class="clock">{clock(frameTimes[index] ?? 0)} / {clock(durationUs)}</span>
    <span class="legend" aria-hidden="true"><i class="cell light"></i>{t('impact.legendLight')} <i class="cell shadow"></i>{t('impact.legendShadow')} <i class="cell other"></i>{t('impact.legendOther')}{#if held.length} <i class="cell held"></i>{t('impact.legendHeld')}{/if}</span>
  </div>

  <div class="ruler">
    <div class="cells" aria-hidden="true">
      {#each frames ?? [] as f, i (i)}
        {#if f.flash !== 'none'}
          <span class="cell {f.flash === 'light' ? 'light' : f.flash === 'shadow' ? 'shadow' : 'other'}" style:left={`${(i / count) * 100}%`}></span>
        {/if}
      {/each}
      {#each held as [first, length] (first)}
        <span class="held" style:left={`${(first / count) * 100}%`} style:width={`${(length / count) * 100}%`}></span>
      {/each}
    </div>
    <input
      class="scrub"
      type="range"
      min="0"
      max={count - 1}
      step="1"
      value={index}
      aria-label={t('impact.scrubLabel')}
      {disabled}
      oninput={(e) => onseek(Number((e.currentTarget as HTMLInputElement).value))}
    />
  </div>

  <div class="pins" bind:this={pinRow}>
    {#each pins as at, k (k)}
      <button
        type="button"
        class="pin"
        class:selected={k === selected}
        class:dragging={drag?.k === k && drag.moved}
        style:left={pos(drag?.k === k && drag.moved ? drag.to : at)}
        {disabled}
        onpointerdown={(e) => pinDown(e, k)}
        onpointermove={pinMove}
        onpointerup={pinUp}
        onpointercancel={() => (drag = null)}
        onclick={() => pinClick(k)}
        onkeydown={(e) => pinKey(e, k)}
        aria-label={t('impact.impactN').replace('{n}', String(k + 1))}
        title={t('impact.pinHint')}
      >{k + 1}</button>
    {/each}
  </div>
</div>

<style>
  .timeline { --head: 4px; display: grid; gap: 0.4rem; min-width: 0; }

  .transport { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; font-size: 0.9rem; }
  .transport .play { min-width: 5.5rem; }
  .transport .step { padding-inline: 0.6rem; }
  .count, .clock { font-variant-numeric: tabular-nums; font-weight: 700; }
  .clock { color: var(--muted); font-weight: 400; }
  .legend { margin-left: auto; color: var(--muted); font-size: 0.85rem; }
  .legend .cell { position: static; display: inline-block; width: 0.7rem; height: 0.7rem; vertical-align: -0.05rem; margin: 0 0.25rem 0 0.6rem; }

  /* The ruler: a hatched strip with a tick at every frame (or every tenth), like a sheet of animation paper. */
  .ruler {
    position: relative;
    height: 2.6rem;
    border: 2px solid var(--ink);
    background:
      repeating-linear-gradient(to right, var(--ink) 0 1px, transparent 1px calc(100% / var(--count) * var(--tick))) top left / 100% 0.45rem no-repeat,
      repeating-linear-gradient(-45deg, var(--tone) 0 1px, transparent 1px 6px),
      var(--paper);
  }

  .cells { position: absolute; inset: 0.45rem 0 0; pointer-events: none; }
  .cell {
    position: absolute;
    top: 0.25rem;
    bottom: 0.35rem;
    width: calc(100% / var(--count));
    min-width: 3px;
    border: 1px solid var(--ink);
  }
  .cell.light { background: var(--paper); }
  .cell.shadow { background: var(--ink); }
  .cell.other { background: var(--tone); }
  /* Held frames: a dense cross-hatch along the bottom of the ruler, like a hold line on a timesheet. */
  .held, .cell.held {
    background:
      repeating-linear-gradient(45deg, var(--ink) 0 1px, transparent 1px 3px),
      repeating-linear-gradient(-45deg, var(--ink) 0 1px, transparent 1px 3px),
      var(--paper);
  }
  .held { position: absolute; bottom: 0; height: 0.3rem; border-top: 1px solid var(--ink); }

  /* The scrubber sits over the ruler: its thumb is the playhead, centred on the frame's cell. */
  .scrub {
    position: absolute;
    top: 0;
    bottom: 0;
    left: calc(100% / var(--count) / 2 - var(--head) / 2);
    width: calc(100% - 100% / var(--count) + var(--head));
    height: 100%;
    margin: 0;
    appearance: none;
    background: transparent;
    cursor: ew-resize;
  }
  .scrub::-webkit-slider-runnable-track { height: 100%; background: transparent; }
  .scrub::-moz-range-track { height: 100%; background: transparent; }
  .scrub::-webkit-slider-thumb {
    appearance: none;
    width: var(--head);
    height: 2.6rem;
    margin-top: -0.1rem;
    background: var(--accent);
    box-shadow: 0 0 0 1px var(--paper);
    border: 0;
  }
  .scrub::-moz-range-thumb {
    width: var(--head);
    height: 2.6rem;
    background: var(--accent);
    box-shadow: 0 0 0 1px var(--paper);
    border: 0;
    border-radius: 0;
  }

  .pins { position: relative; height: 1.7rem; }
  .pin {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    min-width: 1.7rem;
    padding: 0.05rem 0.35rem;
    font-size: 0.8rem;
    touch-action: none;
    cursor: grab;
  }
  .pin.dragging { cursor: grabbing; z-index: 1; }
  .pin::before {
    content: '';
    position: absolute;
    left: 50%;
    top: -0.55rem;
    height: 0.45rem;
    border-left: 2px solid var(--ink);
  }
</style>
