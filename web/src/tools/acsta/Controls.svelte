<script lang="ts">
  import { t } from '../../core/i18n';
  import { RANGES } from './link';
  import type { AcstaProject } from './project';

  interface Props {
    project: AcstaProject;
    /** Frozen, while an export draws. */
    disabled: boolean;
    /** A change to show now; a slider drag sends many of these. */
    onpreview: (p: AcstaProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: AcstaProject) => void;
  }

  let { project, disabled, onpreview, oncommit }: Props = $props();

  type Slider = Exclude<keyof typeof RANGES, 'pitch'>;
  type Choice = 'piece' | 'base' | 'background' | 'frame';

  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const millimetres = (v: number) => `${v} mm`;
  const SIDES = ['behind', 'behindRight', 'right', 'frontRight', 'front', 'frontLeft', 'left', 'behindLeft'];
  const lightFrom = (degrees: number) => t(`acsta.from.${SIDES[Math.round((degrees + 360) / 45) % 8]}`);
  const tableLight = (v: number) => (v === 0 ? t('acsta.tableLight.none') : v === 1 ? t('acsta.tableLight.real') : `${v}×`);
</script>

{#snippet slider(key: Slider, step: number, show: (v: number) => string)}
  <label>
    <span class="name">{t(`acsta.${key}`)} <span class="value">{show(project[key])}</span></span>
    <input
      type="range"
      min={RANGES[key][0]}
      max={RANGES[key][1]}
      {step}
      value={project[key]}
      oninput={(e) => onpreview({ ...project, [key]: Number(e.currentTarget.value) })}
      onchange={(e) => oncommit({ ...project, [key]: Number(e.currentTarget.value) })}
    />
  </label>
{/snippet}

{#snippet choice<K extends Choice>(key: K, options: AcstaProject[K][])}
  <div class="row" role="group" aria-label={t(`acsta.${key}`)}>
    {#each options as option (option)}
      <button type="button" aria-pressed={project[key] === option} onclick={() => oncommit({ ...project, [key]: option })}>{t(`acsta.${key}.${option}`)}</button>
    {/each}
  </div>
{/snippet}

<fieldset class="frozen" {disabled}>
  <fieldset class="group">
    <legend>{t('acsta.piece')}</legend>
    {@render choice('piece', ['standee', 'keychain'])}
    {@render slider('size', 1, millimetres)}
    {@render slider('thickness', 0.5, millimetres)}
    {@render slider('margin', 0.1, millimetres)}
    <p class="note">{t('acsta.sizeNote')}</p>
  </fieldset>

  {#if project.piece === 'standee'}
    <fieldset class="group">
      <legend>{t('acsta.base')}</legend>
      {@render choice('base', ['oval', 'rectangle', 'rounded'])}
    </fieldset>
  {:else}
    <fieldset class="group">
      <legend>{t('acsta.hole')}</legend>
      {@render slider('holeAt', 0.005, percent)}
      {@render slider('holeDiameter', 0.5, millimetres)}
      <p class="note">{t('acsta.holeNote')}</p>
    </fieldset>
  {/if}

  <fieldset class="group">
    <legend>{t('acsta.print')}</legend>
    {@render slider('white', 0.05, percent)}
    <p class="note">{t('acsta.whiteNote')}</p>
  </fieldset>

  <fieldset class="group">
    <legend>{t('acsta.light')}</legend>
    {@render slider('lightTurn', 1, lightFrom)}
    {@render slider('lightStrength', 0.05, percent)}
    {@render slider('tableLight', 1, tableLight)}
  </fieldset>

  <fieldset class="group">
    <legend>{t('acsta.background')}</legend>
    {@render choice('background', ['mat', 'color', 'transparent'])}
    {#if project.background === 'color'}
      <label class="color">
        <input
          type="color"
          value={project.backgroundColor}
          oninput={(e) => onpreview({ ...project, backgroundColor: e.currentTarget.value })}
          onchange={(e) => oncommit({ ...project, backgroundColor: e.currentTarget.value })}
        />
        <span class="name">{t('acsta.backgroundColor')}</span>
      </label>
    {/if}
  </fieldset>

  <fieldset class="group">
    <legend>{t('acsta.frame')}</legend>
    {@render choice('frame', ['square', '4:5', '9:16'])}
  </fieldset>
</fieldset>
