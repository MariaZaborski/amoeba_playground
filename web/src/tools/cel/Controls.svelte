<script lang="ts">
  import { t } from '../../core/i18n';
  import { RANGES } from './link';
  import { MEDIUMS, SKIES, mediumOf, skyOf, type BackdropKind, type CelProject, type MediumId, type SkyId } from './project';

  interface Props {
    project: CelProject;
    /** Whether there is more than one drawing to hold. */
    several: boolean;
    hasImage: boolean;
    /** A change to show now; a slider drag sends many of these. */
    onpreview: (p: CelProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: CelProject) => void;
    onpickimage: () => void;
    onreroll: () => void;
  }
  let { project, several, hasImage, onpreview, oncommit, onpickimage, onreroll }: Props = $props();

  type KeysOf<T> = { [K in keyof CelProject]: CelProject[K] extends T ? K : never }[keyof CelProject];
  type NumberKey = Exclude<KeysOf<number>, 'hold' | 'seed'>;
  type ColorKey = 'color' | 'skyTop' | 'skyLow';

  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const pixels = (v: number) => `${v} px`;
  const plain = (v: number) => String(v);
  const seconds = (v: number) => t('cel.secondsValue').replace('{n}', String(v));

  const set = (patch: Partial<CelProject>) => oncommit({ ...project, ...patch });
  const medium = $derived(mediumOf(project));
  const sky = $derived(skyOf(project));

  function setBackdrop(backdrop: BackdropKind) {
    set({ backdrop });
    if (backdrop === 'image' && !hasImage) onpickimage();
  }
</script>

{#snippet slider(key: NumberKey, step: number, show: (v: number) => string, disabled = false)}
  {@const [min, max] = RANGES[key as keyof typeof RANGES] ?? [0, 1]}
  <label>
    <span class="name">{t(`cel.${key}`)} <span class="value">{show(project[key])}</span></span>
    <input
      type="range"
      {min}
      {max}
      {step}
      {disabled}
      value={project[key]}
      oninput={(e) => onpreview({ ...project, [key]: Number(e.currentTarget.value) })}
      onchange={(e) => oncommit({ ...project, [key]: Number(e.currentTarget.value) })}
    />
  </label>
{/snippet}

{#snippet color(key: ColorKey)}
  <label class="color">
    <input
      type="color"
      value={project[key]}
      oninput={(e) => onpreview({ ...project, [key]: e.currentTarget.value })}
      onchange={(e) => oncommit({ ...project, [key]: e.currentTarget.value })}
    />
    <span>{t(`cel.${key}`)}</span>
  </label>
{/snippet}

{#snippet choice(selected: boolean, label: string, choose: () => void, disabled = false)}
  <button type="button" class:selected aria-pressed={selected} {disabled} onclick={choose}>{label}</button>
{/snippet}

<fieldset class="group">
  <legend>{t('cel.medium')}</legend>
  <div class="row" role="group" aria-label={t('cel.medium')}>
    {#each Object.keys(MEDIUMS) as MediumId[] as id (id)}
      {@render choice(medium === id, t(`cel.medium.${id}`), () => set(MEDIUMS[id]))}
    {/each}
  </div>
  <p class="note">{t('cel.mediumNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('cel.background')}</legend>
  <div class="row" role="group" aria-label={t('cel.background')}>
    {#each ['painted', 'color', 'image'] as const as kind (kind)}
      {@render choice(project.backdrop === kind, t(`cel.backdrop.${kind}`), () => setBackdrop(kind))}
    {/each}
  </div>
  {#if project.backdrop === 'painted'}
    <div class="row" role="group" aria-label={t('cel.sky')}>
      {#each Object.keys(SKIES) as SkyId[] as id (id)}
        {@render choice(sky === id, t(`cel.sky.${id}`), () => set(SKIES[id]))}
      {/each}
    </div>
    <div class="row">{@render color('skyTop')}{@render color('skyLow')}</div>
    {@render slider('clouds', 0.01, percent)}
    {@render slider('brush', 0.01, percent)}
  {:else if project.backdrop === 'color'}
    {@render color('color')}
  {:else}
    <div class="row"><button type="button" onclick={onpickimage}>{t(hasImage ? 'cel.changeImage' : 'cel.chooseImage')}</button></div>
    {#if !hasImage}<p class="note">{t('cel.imageMissing')}</p>{/if}
  {/if}
</fieldset>

<fieldset class="group">
  <legend>{t('cel.framing')}</legend>
  <div class="row" role="group" aria-label={t('cel.framing')}>
    {#each ['drawing', '4:3', '16:9', '1:1'] as const as frame (frame)}
      {@render choice(project.frame === frame, frame === 'drawing' ? t('cel.frame.drawing') : frame, () => set({ frame }))}
    {/each}
  </div>
  {@render slider('size', 0.01, percent)}
  {@render slider('x', 0.01, percent)}
  {@render slider('y', 0.01, percent)}
  <p class="note">{t('cel.framingNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('cel.timing')}</legend>
  <span class="name">{t('cel.hold')}</span>
  <div class="row" role="group" aria-label={t('cel.hold')}>
    {#each [1, 2, 3, 4] as const as hold (hold)}
      {@render choice(project.hold === hold, t(`cel.hold.${hold}`), () => set({ hold }), !several)}
    {/each}
  </div>
  <p class="note">{t(several ? 'cel.holdNote' : 'cel.holdOne')}</p>
  {@render slider('seconds', 1, seconds)}
</fieldset>

<fieldset class="group">
  <legend>{t('cel.stand')}</legend>
  {@render slider('shadow', 0.5, pixels)}
  {@render slider('shadowDepth', 0.01, percent, project.shadow === 0)}
  <div class="row" role="group" aria-label={t('cel.lamps')}>
    {#each ['both', 'one'] as const as lamps (lamps)}
      {@render choice(project.lamps === lamps, t(`cel.lamps.${lamps}`), () => set({ lamps }), project.shadow === 0)}
    {/each}
  </div>
  <p class="note">{t('cel.shadowNote')}</p>
  {@render slider('trace', 0.01, percent)}
  {@render slider('celDust', 0.01, percent)}
  {@render slider('backgroundDust', 0.01, percent)}
  {@render slider('shift', 0.1, pixels, !several)}
  <p class="note">{t('cel.standNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('cel.filmGroup')}</legend>
  {@render slider('softness', 0.1, pixels)}
  {@render slider('halation', 0.01, percent)}
  {@render slider('film', 0.01, percent)}
  {@render slider('fade', 0.01, percent)}
  {@render slider('grain', 0.5, plain)}
  {@render slider('grainSize', 0.1, pixels, project.grain === 0)}
  {@render slider('weave', 0.1, pixels)}
  {@render slider('filmDirt', 0.01, percent)}
  <p class="note">{t('cel.filmNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('cel.chance')}</legend>
  <div class="row"><button type="button" onclick={onreroll}>{t('cel.reroll')}</button></div>
  <p class="note">{t('cel.rerollNote')}</p>
</fieldset>

<p class="note">{t('cel.tape')}</p>

<style>
  .color { display: inline-flex !important; align-items: center; gap: 0.45rem !important; font-size: 0.92rem; }
</style>
