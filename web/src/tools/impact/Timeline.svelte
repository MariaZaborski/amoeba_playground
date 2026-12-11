<script lang="ts">
  // The frame scrubber: every frame of the loop or clip, with its light / shadow frames marked and the impacts
  // shown as markers that can be selected.
  import type { FrameParams } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { frameIndexAt } from '../../core/loop';
  import type { ImpactMarker } from './project';

  let { frames, frameTimes, index, impacts, selected, disabled = false, onseek, onselect }: {
    frames: FrameParams[] | null;
    frameTimes: number[];
    index: number;
    impacts: ImpactMarker[];
    selected: number;
    disabled?: boolean;
    onseek: (index: number) => void;
    onselect: (k: number) => void;
  } = $props();

  const last = $derived(Math.max(1, frameTimes.length - 1));
  const pos = (i: number) => `${(i / last) * 100}%`;
</script>

<div class="timeline">
  <div class="track">
    <input
      type="range"
      min="0"
      max={frameTimes.length - 1}
      step="1"
      value={index}
      aria-label={t('impact.scrubLabel')}
      {disabled}
      oninput={(e) => onseek(Number((e.currentTarget as HTMLInputElement).value))}
    />
    <div class="marks" aria-hidden="true">
      {#each frames ?? [] as f, i (i)}
        {#if f.flash !== 'none'}
          <span class="mark {f.flash === 'light' ? 'light' : f.flash === 'shadow' ? 'shadow' : 'other'}" style:left={pos(i)}></span>
        {/if}
      {/each}
    </div>
  </div>
  <div class="impacts">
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
  <div class="row">
    <button type="button" {disabled} onclick={() => onseek(Math.max(0, index - 1))} aria-label={t('impact.prevFrame')}>◀</button>
    <button type="button" {disabled} onclick={() => onseek(Math.min(frameTimes.length - 1, index + 1))} aria-label={t('impact.nextFrame')}>▶</button>
    <span class="count">{t('impact.frameOf').replace('{n}', String(index + 1)).replace('{total}', String(frameTimes.length))}</span>
    <span class="legend"><i class="mark light"></i>{t('impact.legendLight')} <i class="mark shadow"></i>{t('impact.legendShadow')} <i class="mark other"></i>{t('impact.legendOther')}</span>
  </div>
</div>

<style>
  .timeline { display: grid; gap: 0.35rem; margin-top: 0.75rem; }
  .track { position: relative; }
  .track input { width: 100%; accent-color: var(--accent); margin: 0; }
  .marks { position: relative; height: 0.6rem; margin: 0 0.5rem; }
  .impacts { position: relative; height: 1.6rem; margin: 0 0.5rem; }
  .mark { position: absolute; top: 0; width: 4px; height: 0.6rem; transform: translateX(-2px); border: 1px solid var(--ink); }
  .mark.light { background: var(--paper); }
  .mark.shadow { background: var(--ink); }
  .mark.other { background: var(--tone); }
  .legend .mark { position: static; display: inline-block; transform: none; vertical-align: middle; margin: 0 0.2rem 0 0.5rem; }
  .pin {
    position: absolute;
    transform: translateX(-50%);
    min-width: 1.6rem;
    padding: 0.05rem 0.3rem;
    font: inherit;
    font-weight: 700;
    font-size: 0.8rem;
    border: 2px solid var(--ink);
    background: var(--paper);
    cursor: pointer;
  }
  .pin.selected { background: var(--ink); color: var(--paper); }
  .row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; font-size: 0.85rem; }
  .row button { font: inherit; font-weight: 700; padding: 0.2rem 0.6rem; border: 2px solid var(--ink); background: var(--paper); cursor: pointer; }
  .count { font-variant-numeric: tabular-nums; font-weight: 700; }
  .legend { color: var(--muted); }
</style>
