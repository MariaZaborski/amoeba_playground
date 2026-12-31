<script lang="ts">
  // The palette under the picture: the painting's four pigments and clear water, each painted as it dries, thick to
  // thin with a dark edge. Choosing one also chooses what the brush does.
  import type { PigmentKey } from '../../core/contract';
  import { currentLang, t } from '../../core/i18n';
  import { pigmentOf } from './sim/parameters';
  import { washColor } from './swatch';

  let { palette, slot, disabled, onchoose }: { palette: PigmentKey[]; slot: number | null; disabled: boolean; onchoose: (slot: number | null) => void } = $props();
</script>

<div class="palette" role="group" aria-label={t('watercolor.palette')}>
  {#each palette as key, i (key)}
    <button
      type="button"
      aria-pressed={slot === i}
      {disabled}
      onclick={() => onchoose(i)}
      style:--thick={washColor(key, 1.6)}
      style:--wash={washColor(key, 0.6)}
      style:--thin={washColor(key, 0.2)}
    >
      <span class="paint"></span>{pigmentOf(key).name[currentLang()]}
    </button>
  {/each}
  <button type="button" aria-pressed={slot === null} {disabled} onclick={() => onchoose(null)} style:--thick="#a9bcc4" style:--wash="#e9f0f2" style:--thin="#f8fbfb">
    <span class="paint"></span>{t('watercolor.water')}
  </button>
</div>

<style>
  .palette { display: flex; flex: 1 1 24rem; gap: 0.25rem; min-width: 0; }

  .palette button {
    display: grid;
    flex: 1 1 0;
    align-content: start;
    justify-items: center;
    gap: 0.3rem;
    min-width: 0;
    max-width: 7.5rem;
    padding: 0.35rem 0.25rem;
    border: 2px solid transparent;
    background: none;
    color: var(--ink);
    font: inherit;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.15;
    text-align: center;
    cursor: pointer;
  }
  .palette button:disabled { cursor: default; opacity: 0.5; }
  .palette button:hover:not(:disabled) { border-color: var(--tone); }
  .palette button[aria-pressed='true'] { border-color: var(--ink); }

  .paint {
    width: 100%;
    max-width: 4.2rem;
    height: 1.9rem;
    border: 1.5px solid var(--thick);
    border-radius: 48% 52% 44% 56% / 62% 46% 54% 38%;
    background: linear-gradient(98deg, var(--thick), var(--wash) 38%, var(--thin));
  }
  .palette button:nth-child(even) .paint { border-radius: 55% 45% 58% 42% / 44% 60% 40% 56%; }
</style>
