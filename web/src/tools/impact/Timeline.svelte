<script lang="ts">
  // The transport and the timeline under the preview: play, step, where we are; then a ruler with one cell per
  // frame, the light / shadow frames marked on it, a playhead, and the impacts as numbered pins.
  import type { FrameParams } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { frameIndexAt } from '../../core/loop';
  import type { ImpactMarker } from './project';

  let { frames, frameTimes, durationUs, index, impacts, selected, playing, disabled = false, onplay, onseek, onselect }: {
    frames: FrameParams[] | null;
    frameTimes: number[];
    durationUs: number;
    index: number;
    impacts: ImpactMarker[];
    selected: number;
    playing: boolean;
    disabled?: boolean;
    onplay: () => void;
    onseek: (index: number) => void;
    onselect: (k: number) => void;
  } = $props();

  const count = $derived(Math.max(1, frameTimes.length));
  /** The center of frame i's cell. */
  const pos = (i: number) => `${((i + 0.5) / count) * 100}%`;
  /** Ruler ticks every frame for short timelines, every 10 frames past 150. */
  const tickEvery = $derived(count > 150 ? 10 : 1);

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
    <span class="legend" aria-hidden="true"><i class="cell light"></i>{t('impact.legendLight')} <i class="cell shadow"></i>{t('impact.legendShadow')} <i class="cell other"></i>{t('impact.legendOther')}</span>
  </div>

  <div class="ruler">
    <div class="cells" aria-hidden="true">
      {#each frames ?? [] as f, i (i)}
        {#if f.flash !== 'none'}
          <span class="cell {f.flash === 'light' ? 'light' : f.flash === 'shadow' ? 'shadow' : 'other'}" style:left={`${(i / count) * 100}%`}></span>
        {/if}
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

  <div class="pins">
    {#each impacts as imp, k (k)}
      <button
        type="button"
        class="pin"
        class:selected={k === selected}
        style:left={pos(frameIndexAt(frameTimes, imp.at))}
        {disabled}
        onclick={() => onselect(k)}
        aria-label={t('impact.impactN').replace('{n}', String(k + 1))}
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
  }
  .pin::before {
    content: '';
    position: absolute;
    left: 50%;
    top: -0.55rem;
    height: 0.45rem;
    border-left: 2px solid var(--ink);
  }
</style>
