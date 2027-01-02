<script lang="ts">
  // The palette: every pigment as a dried wash, the mix in the brush, and the wells that keep mixes for later.
  import type { PigmentKey, WatercolorProject, WaterMix } from '../../core/contract';
  import { currentLang, t } from '../../core/i18n';
  import { MOST_PARTS, partsOf, sameMix, withPart } from './project';
  import { PIGMENTS, pigmentOf } from './sim/parameters';
  import { washColor } from './swatch';

  interface Props {
    project: WatercolorProject;
    /** Whether the brush is the tool in hand. */
    painting: boolean;
    onchange: (p: WatercolorProject) => void;
  }
  let { project, painting, onchange }: Props = $props();

  let mixing = $state(false); // whether a tap adds to the mix, or takes the pigment alone

  const nameOf = (mix: WaterMix) => {
    const parts = Object.entries(mix) as [PigmentKey, number][];
    return parts.map(([key, n]) => `${pigmentOf(key).name[currentLang()]}${parts.length > 1 ? ` ${n}` : ''}`).join(' + ');
  };
  const pick = (key: PigmentKey) => onchange({ ...project, mix: mixing ? withPart(project.mix, key) : { [key]: 1 } });

  /** An empty well keeps the mix, a full one gives its own back, and the one in use is emptied. */
  function well(i: number) {
    const held = project.wells[i];
    if (held && !sameMix(held, project.mix)) onchange({ ...project, mix: held });
    else onchange({ ...project, wells: project.wells.map((w, k) => (k === i ? (held ? null : project.mix) : w)) });
  }
  function wellName(held: WaterMix | null) {
    if (!held) return t('watercolor.well.empty');
    return t(sameMix(held, project.mix) ? 'watercolor.well.used' : 'watercolor.well.full').replace('{mix}', nameOf(held));
  }
</script>

{#snippet wash(mix: WaterMix)}
  <span class="paint" style:--thick={washColor(mix, 1.6)} style:--wash={washColor(mix, 0.6)} style:--thin={washColor(mix, 0.2)}></span>
{/snippet}

<div class="paints" role="group" aria-label={t('watercolor.palette')}>
  {#each PIGMENTS as { key, name } (key)}
    <button type="button" aria-pressed={painting && key in project.mix} aria-label={name[currentLang()]} title={name[currentLang()]} onclick={() => pick(key)}>{@render wash({ [key]: 1 })}</button>
  {/each}
</div>
<div class="mix">
  <span class="now">{@render wash(project.mix)}</span>
  <span class="name" aria-live="polite" title={nameOf(project.mix)}>{nameOf(project.mix)}{mixing && partsOf(project.mix) >= MOST_PARTS ? ` (${t('watercolor.mixFull')})` : ''}</span>
  <button type="button" class="toggle" aria-pressed={mixing} title={t('watercolor.mixHint')} onclick={() => (mixing = !mixing)}>{t('watercolor.mix')}</button>
  <div class="wells" role="group" aria-label={t('watercolor.wells')}>
    {#each project.wells as held, i (i)}
      <button type="button" class="well" aria-pressed={!!held && sameMix(held, project.mix)} aria-label={wellName(held)} title={wellName(held)} onclick={() => well(i)}>
        {#if held}{@render wash(held)}{:else}<span aria-hidden="true">+</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .paints { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 2px; padding: 3px; background: #f3ecdb; border: 2px solid var(--ink); }
  .paints button, .mix .well { display: grid; place-items: center; min-height: 2.5rem; padding: 0.25rem; border: 2px solid transparent; background: none; color: inherit; font: inherit; cursor: pointer; }
  .paints button:hover { border-color: #b9ad93; }
  .paints button[aria-pressed='true'] { border-color: var(--ink); }
  @media (pointer: coarse) { .paints button { min-height: 2.75rem; } }

  /* A wash as it dries: thick to thin, with a dark edge. */
  .paint { display: block; width: 100%; height: 100%; min-height: 1.5rem; border: 1.5px solid var(--thick); border-radius: 48% 52% 44% 56% / 62% 46% 54% 38%; background: linear-gradient(98deg, var(--thick), var(--wash) 38%, var(--thin)); }
  .paints button:nth-child(even) .paint { border-radius: 55% 45% 58% 42% / 44% 60% 40% 56%; }

  .mix { display: flex; align-items: center; gap: 0.5rem; min-width: 0; }
  .now { flex: 0 0 3rem; height: 2.5rem; padding: 0.25rem; background: #f3ecdb; }
  .name { flex: 1 1 0; min-width: 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; font-size: 0.85rem; font-weight: 700; line-height: 1.2; }
  .mix .toggle { min-height: 2.5rem; padding: 0.3rem 0.6rem; }
  .wells { display: flex; gap: 0.25rem; }
  .mix .well { width: 2.5rem; border: 2px solid #b9ad93; background: #f3ecdb; font-size: 1.2rem; }
  .mix .well[aria-pressed='true'] { border-color: var(--ink); }
  @media (pointer: coarse) { .mix .toggle, .mix .well { min-height: 2.75rem; }
    .mix .well { width: 2.75rem; } }
</style>
