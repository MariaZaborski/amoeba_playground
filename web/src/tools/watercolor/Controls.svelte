<script lang="ts">
  import type { PigmentKey, WatercolorProject } from '../../core/contract';
  import { currentLang, t } from '../../core/i18n';
  import { PAPERS } from './project';
  import { PIGMENTS } from './sim/parameters';

  interface Props {
    project: WatercolorProject;
    /** Which of the palette's slots have been painted with, and so stay. */
    used: boolean[];
    begun: boolean;
    /** A slider's value while it moves. */
    onpreview: (p: WatercolorProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: WatercolorProject) => void;
    onreroll: () => void;
    onclear: () => void;
  }
  let { project, used, begun, onpreview, oncommit, onreroll, onclear }: Props = $props();

  function swap(slot: number, key: PigmentKey) {
    oncommit({ ...project, palette: project.palette.map((p, i) => (i === slot ? key : p)) });
  }
</script>

<fieldset class="group">
  <legend>{t('watercolor.pigments')}</legend>
  {#each project.palette as key, slot (slot)}
    <select aria-label={t('watercolor.pigment').replace('{n}', String(slot + 1))} value={key} disabled={used[slot]} onchange={(e) => swap(slot, e.currentTarget.value as PigmentKey)}>
      {#each PIGMENTS as p (p.key)}
        <option value={p.key} disabled={p.key !== key && project.palette.includes(p.key)}>{p.name[currentLang()]}</option>
      {/each}
    </select>
  {/each}
  <p class="note">{t('watercolor.pigmentsNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('watercolor.lines')}</legend>
  <label>
    <span class="name">{t('watercolor.leak')} <span class="value">{Math.round(project.leak * 100)}%</span></span>
    <input
      type="range"
      min="0"
      max="1"
      step="0.05"
      value={project.leak}
      oninput={(e) => onpreview({ ...project, leak: Number(e.currentTarget.value) })}
      onchange={(e) => oncommit({ ...project, leak: Number(e.currentTarget.value) })}
    />
  </label>
  <p class="note">{t('watercolor.leakNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('watercolor.paper')}</legend>
  <div class="row" role="group" aria-label={t('watercolor.paper')}>
    {#each PAPERS as paper (paper)}
      <button type="button" aria-pressed={project.paper === paper} onclick={() => oncommit({ ...project, paper })}>{t(`watercolor.paper.${paper}`)}</button>
    {/each}
  </div>
  <div class="row"><button type="button" onclick={onreroll}>{t('watercolor.otherSheet')}</button></div>
  <p class="note">{t('watercolor.paperNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('watercolor.sheet')}</legend>
  <div class="row"><button type="button" disabled={!begun} onclick={onclear}>{t('watercolor.clear')}</button></div>
  <p class="note">{t('watercolor.clearNote')}</p>
</fieldset>

<style>
  select { font: inherit; width: 100%; padding: 0.35rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  select:disabled { border-color: var(--tone); color: var(--muted); opacity: 1; }
</style>
