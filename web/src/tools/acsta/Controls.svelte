<script lang="ts">
  import type { Stand } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { RANGES, TABS } from './link';
  import type { AcstaProject } from './project';

  interface Props {
    project: AcstaProject;
    /** The stand of the piece on screen, which a base of one's own size starts from. */
    stand: Stand | null;
    /** What the back shows; `project.back` may still name a picture that is gone. */
    back: AcstaProject['back'];
    hasDrawing: boolean;
    /** The names of the pictures on the back and on the base, if they have one. */
    backFile: string | null;
    baseFile: string | null;
    /** The brush has taken white away. */
    painted: boolean;
    /** Frozen, while an export draws. */
    disabled: boolean;
    /** A change to show now; a slider drag sends many of these. */
    onpreview: (p: AcstaProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: AcstaProject) => void;
    /** Asks for a picture for the back or the base. */
    onpicture: (which: 'back' | 'base') => void;
    onbrush: () => void;
    onbareBase: () => void;
  }

  let { project, stand, back, hasDrawing, backFile, baseFile, painted, disabled, onpreview, oncommit, onpicture, onbrush, onbareBase }: Props = $props();

  type Slider = Exclude<keyof typeof RANGES, 'pitch'>;
  type Choice = 'piece' | 'base' | 'background' | 'frame';

  const ownBase = (own: boolean) => {
    const size = stand?.base ?? { width: 60, depth: 36 };
    const within = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v)));
    oncommit({ ...project, baseWidth: own ? within(size.width, RANGES.baseWidth) : 0, baseDepth: own ? within(size.depth, RANGES.baseDepth) : 0 });
  };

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
      <label class="check">
        <input type="checkbox" checked={project.baseWidth > 0} onchange={(e) => ownBase(e.currentTarget.checked)} />
        <span>{t('acsta.ownBase')}</span>
      </label>
      {#if project.baseWidth > 0}
        {@render slider('baseWidth', 1, millimetres)}
        {@render slider('baseDepth', 1, millimetres)}
      {/if}
      <label>
        <span class="name">{t('acsta.tab')}</span>
        <select value={project.tab} onchange={(e) => oncommit({ ...project, tab: Number(e.currentTarget.value) })}>
          {#each TABS as width (width)}<option value={width}>{width === 0 ? t('acsta.tab.auto') : millimetres(width)}</option>{/each}
        </select>
      </label>
      <p class="note">{t('acsta.tabNote')}</p>
      <div class="row">
        <button type="button" disabled={!hasDrawing} onclick={() => onpicture('base')}>{t(baseFile ? 'acsta.baseArtChange' : 'acsta.baseArt')}</button>
        {#if baseFile}<button type="button" onclick={onbareBase}>{t('acsta.baseArtRemove')}</button>{/if}
      </div>
      {#if baseFile}<p class="note">{t('acsta.baseArtNote').replace('{file}', baseFile)}</p>{/if}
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
    <div class="row"><button type="button" disabled={!hasDrawing || project.white === 0} onclick={onbrush}>{t('acsta.whiteBrush')}</button></div>
    {#if painted}<p class="note">{t('acsta.whiteBrushOn')}</p>{/if}
    <span class="name">{t('acsta.back')}</span>
    <div class="row" role="group" aria-label={t('acsta.back')}>
      {#each ['same', 'white'] as const as option (option)}
        <button type="button" aria-pressed={back === option} onclick={() => oncommit({ ...project, back: option })}>{t(`acsta.back.${option}`)}</button>
      {/each}
      <button type="button" aria-pressed={back === 'own'} disabled={!hasDrawing} onclick={() => (backFile && back !== 'own' ? oncommit({ ...project, back: 'own' }) : onpicture('back'))}>{t('acsta.back.own')}</button>
    </div>
    <p class="note">{t(`acsta.backNote.${back}`).replace('{file}', backFile ?? '')}</p>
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
