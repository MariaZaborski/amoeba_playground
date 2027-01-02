<script lang="ts">
  // What is not needed at every stroke: the brush's shape, the lineart, the paper and a fresh start.
  import type { WatercolorProject, WaterPaper } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { PAPERS } from './project';
  import { SHAPES, type Shape } from './sheet';

  interface Props {
    project: WatercolorProject;
    begun: boolean;
    shape: Shape | null;
    hasLine: boolean;
    /** Whether lines can be read: the module that does it may not have loaded. */
    canRead: boolean;
    /** A change that is no undo step, or a slider on its way. */
    onchange: (p: WatercolorProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: WatercolorProject) => void;
    onshape: (shape: Shape) => void;
    onopen: () => void;
    onremove: () => void;
    onreroll: () => void;
    onclear: () => void;
  }
  let { project, begun, shape, hasLine, canRead, onchange, oncommit, onshape, onopen, onremove, onreroll, onclear }: Props = $props();

  const paperName = (paper: WaterPaper) => t(`watercolor.paper.${paper}`);
</script>

<fieldset class="group">
  <legend>{t('watercolor.paper')}</legend>
  <div class="row" role="group" aria-label={t('watercolor.paper')}>
    {#each PAPERS as paper (paper)}
      <button type="button" aria-pressed={project.paper === paper} onclick={() => oncommit({ ...project, paper })}>{paperName(paper)}</button>
    {/each}
  </div>
  <div class="row" role="group" aria-label={t('watercolor.shape')}>
    {#each SHAPES as name (name)}
      <button type="button" aria-pressed={shape === name} disabled={begun || hasLine} onclick={() => onshape(name)}>{t(`watercolor.shape.${name}`)}</button>
    {/each}
  </div>
  {#if begun || hasLine}<p class="note">{t(begun ? 'watercolor.shapeBegun' : 'watercolor.shapeLine')}</p>{/if}
  <div class="row">
    <button type="button" onclick={onreroll}>{t('watercolor.otherSheet')}</button>
    <button type="button" disabled={!begun} onclick={onclear}>{t('watercolor.clear')}</button>
  </div>
</fieldset>

<fieldset class="group">
  <legend>{t('watercolor.lines')}</legend>
  <div class="row">
    <button type="button" disabled={!canRead} onclick={onopen}>{t(hasLine ? 'watercolor.openOther' : 'watercolor.openLine')}</button>
    {#if hasLine}<button type="button" onclick={onremove}>{t('watercolor.removeLine')}</button>{/if}
  </div>
  <p class="note">{t(canRead ? 'watercolor.linesNote' : 'watercolor.noCore')}</p>
  {#if hasLine}
    <label>
      <span class="name">{t('watercolor.leak')} <span class="value">{Math.round(project.leak * 100)}%</span></span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={project.leak}
        oninput={(e) => onchange({ ...project, leak: Number(e.currentTarget.value) })}
        onchange={(e) => oncommit({ ...project, leak: Number(e.currentTarget.value) })}
      />
    </label>
    <p class="note">{t('watercolor.leakNote')}</p>
  {/if}
</fieldset>

<fieldset class="group">
  <legend>{t('watercolor.brushShape')}</legend>
  <div class="shape">
    <div class="sliders">
      <label>
        <span class="name">{t('watercolor.lean')} <span class="value">{Math.round(100 * project.lean)}%</span></span>
        <input type="range" min="0" max="1" step="0.01" value={project.lean} oninput={(e) => onchange({ ...project, lean: Number(e.currentTarget.value) })} />
      </label>
      <label>
        <span class="name">{t('watercolor.turn')} <span class="value">{Math.round((180 * project.turn) / Math.PI)}°</span></span>
        <input type="range" min="0" max="3.14" step="0.01" value={project.turn} oninput={(e) => onchange({ ...project, turn: Number(e.currentTarget.value) })} />
      </label>
    </div>
    <svg viewBox="-20 -20 40 40" aria-hidden="true"><ellipse rx={10 * (1 + 0.7 * project.lean)} ry={10 * (1 - 0.6 * project.lean)} transform={`rotate(${(180 * project.turn) / Math.PI})`} /></svg>
  </div>
  <p class="note">{t('watercolor.penNote')}</p>
</fieldset>

<style>
  .shape { display: grid; grid-template-columns: minmax(0, 1fr) 4.5rem; gap: 0.75rem; align-items: center; }
  .sliders { display: grid; gap: 0.6rem; min-width: 0; }
  svg { width: 100%; }
  ellipse { fill: #a9c4e6; stroke: #2f5494; stroke-width: 1; }
</style>
