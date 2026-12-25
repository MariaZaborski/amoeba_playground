<script lang="ts">
  // How the portrait moves. Sliders preview while they move and make one undo step when let go.
  import { t } from '../../core/i18n';
  import type { TachieProject } from './project';

  interface Props {
    project: TachieProject;
    /** The shoulder line in use, also when the project leaves it to the drawing. */
    shoulders: number;
    painted: boolean;
    onpreview: (p: TachieProject) => void;
    oncommit: (p: TachieProject) => void;
    onpaint: () => void;
    onreroll: () => void;
    /** The shoulder line is being set, so the preview shows it. */
    online: (shown: boolean) => void;
  }
  let { project, shoulders, painted, onpreview, oncommit, onpaint, onreroll, online }: Props = $props();

  type Amount = 'breath' | 'lean' | 'wave' | 'length' | 'shoulders';
  const set = (key: Amount, e: Event) => ({ ...project, [key]: Number((e.currentTarget as HTMLInputElement).value) });
</script>

{#snippet slider(key: Amount, value: number, min: number, max: number, step: number, shown: string, disabled = false)}
  <label>
    <span class="name">{t(`tachie.${key}`)}<span class="value">{shown}</span></span>
    <input
      type="range"
      {min}
      {max}
      {step}
      {value}
      {disabled}
      oninput={(e) => onpreview(set(key, e))}
      onchange={(e) => oncommit(set(key, e))}
      onfocus={() => key === 'shoulders' && online(true)}
      onblur={() => key === 'shoulders' && online(false)}
      onpointerdown={() => key === 'shoulders' && online(true)}
      onpointerup={() => key === 'shoulders' && online(false)}
    />
  </label>
{/snippet}

<fieldset class="group">
  <legend>{t('tachie.motion')}</legend>
  {@render slider('breath', project.breath, 0, 1, 0.05, `${Math.round(project.breath * 100)}%`)}
  {@render slider('lean', project.lean, 0, 1, 0.05, `${Math.round(project.lean * 100)}%`)}
  {@render slider('shoulders', shoulders, 0.05, 0.9, 0.005, project.shoulders === null ? t('tachie.shoulders.auto') : `${Math.round(shoulders * 100)}%`)}
  <p class="note">{t('tachie.shoulders.note')}</p>
  {#if project.shoulders !== null}
    <div class="row"><button type="button" onclick={() => oncommit({ ...project, shoulders: null })}>{t('tachie.shoulders.reset')}</button></div>
  {/if}
</fieldset>

<fieldset class="group">
  <legend>{t('tachie.sway')}</legend>
  <div class="row"><button type="button" onclick={onpaint}>{t(painted ? 'tachie.sway.change' : 'tachie.sway.paint')}</button></div>
  {#if painted}{@render slider('wave', project.wave, 0, 1, 0.05, `${Math.round(project.wave * 100)}%`)}{:else}<p class="note">{t('tachie.sway.note')}</p>{/if}
</fieldset>

<fieldset class="group">
  <legend>{t('tachie.rhythm')}</legend>
  <label class="check"><input type="checkbox" checked={project.blinks} onchange={(e) => oncommit({ ...project, blinks: e.currentTarget.checked })} /><span>{t('tachie.blinks')}</span></label>
  {@render slider('length', project.length, 3, 12, 0.5, t('tachie.seconds').replace('{n}', String(project.length)))}
  <div class="row"><button type="button" onclick={onreroll}>{t('tachie.reroll')}</button></div>
  <p class="note">{t('tachie.rerollNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('tachie.framing')}</legend>
  <label class="check"><input type="checkbox" checked={project.wholeCanvas} onchange={(e) => oncommit({ ...project, wholeCanvas: e.currentTarget.checked })} /><span>{t('tachie.wholeCanvas')}</span></label>
  <p class="note">{t('tachie.wholeCanvas.note')}</p>
</fieldset>

<style>
  .group label.check { display: flex; gap: 0.5rem; align-items: baseline; font-weight: 700; }
  .check input { accent-color: var(--ink); }
</style>
