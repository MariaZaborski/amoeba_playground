<script lang="ts">
  // How far a file is: a hatched track that fills with ink, the words beside it, and a way to stop.
  import { t } from './i18n';

  let { done, total, label, onstop }: { done: number; total: number; label: string; onstop?: () => void } = $props();
  const percent = $derived(total > 0 ? Math.min(100, Math.floor((100 * done) / total)) : 0);
</script>

<div class="progress-row">
  <p class="progress" aria-live="polite">{label}</p>
  <div class="track" role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}><span style:width={`${percent}%`}></span></div>
  <p class="percent">{percent}%</p>
  {#if onstop}<button type="button" onclick={onstop}>{t('impact.cancel')}</button>{/if}
</div>

<style>
  .progress-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem 0.8rem; flex: 1 1 20rem; min-width: 0; }
  p { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
  .percent { min-width: 3.2ch; text-align: right; }
  .track { flex: 1 1 10rem; height: 1.2rem; border: 2px solid var(--ink); background: repeating-linear-gradient(-45deg, var(--ink) 0 1px, var(--paper) 1px 6px); }
  .track span { display: block; height: 100%; background: var(--ink); transition: width 0.15s linear; }
  @media (prefers-reduced-motion: reduce) { .track span { transition: none; } }
</style>
