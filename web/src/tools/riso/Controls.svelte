<script lang="ts">
  import { t } from '../../core/i18n';
  import { INKS, PAPERS, inkHex, type InkId } from './inks';
  import { LOOKS, WEARS, applyManga, lookOf, wearOf, type LookId, type RisoProject, type WearId } from './project';

  interface Props {
    project: RisoProject;
    /** A change to show now; a slider drag sends many of these. */
    onpreview: (p: RisoProject) => void;
    /** A finished change, one undo step. */
    oncommit: (p: RisoProject) => void;
    onreroll: () => void;
    onrewear: () => void;
  }

  let { project, onpreview, oncommit, onreroll, onrewear }: Props = $props();

  type NumberKey = {
    [K in keyof RisoProject]: RisoProject[K] extends number ? K : never;
  }[keyof RisoProject];

  const percent = (v: number) => `${Math.round(v * 100)}%`;
  const pixels = (v: number) => `${v} px`;

  const set = (patch: Partial<RisoProject>) => oncommit({ ...project, ...patch });

  function setInk(slot: number, value: string) {
    const inks = [...project.inks] as RisoProject['inks'];
    inks[slot] = value === '' ? null : (value as InkId);
    // A line plate on a slot left empty falls back to the darkest ink.
    const linePlate = typeof project.linePlate === 'number' && inks[project.linePlate] === null ? 'darkest' : project.linePlate;
    set({ inks, linePlate });
  }

  function density(slot: number, value: number): RisoProject {
    const d = [...project.density] as RisoProject['density'];
    d[slot] = value;
    return { ...project, density: d };
  }

  function setLinePlate(value: string) {
    set({ linePlate: value === 'darkest' || value === 'none' ? value : (Number(value) as 0 | 1 | 2) });
  }

  const looks = Object.keys(LOOKS) as LookId[];
  const wears = Object.keys(WEARS) as WearId[];
  const look = $derived(lookOf(project));
  const wear = $derived(wearOf(project));
</script>

{#snippet slider(key: NumberKey, label: string, min: number, max: number, step: number, show: (v: number) => string)}
  <label>
    <span class="name">{label} <span class="value">{show(project[key])}</span></span>
    <input
      type="range"
      {min}
      {max}
      {step}
      value={project[key]}
      oninput={(e) => onpreview({ ...project, [key]: Number(e.currentTarget.value) })}
      onchange={(e) => oncommit({ ...project, [key]: Number(e.currentTarget.value) })}
    />
  </label>
{/snippet}

{#snippet inkRow(ink: InkId | null, slot: number, label: string, needed: boolean, onink: (value: string) => void)}
  <div class="ink">
    <span class="chip" class:empty={ink === null} style:background={ink ? inkHex(ink) : 'transparent'}></span>
    <select aria-label={label} value={ink ?? ''} onchange={(e) => onink(e.currentTarget.value)}>
      {#if !needed}<option value="">{t('riso.inkNone')}</option>{/if}
      {#each INKS as option (option.id)}
        <option value={option.id}>{t(`riso.ink.${option.id}`)}</option>
      {/each}
    </select>
    <input
      type="range"
      min="0"
      max="1.3"
      step="0.01"
      disabled={ink === null}
      aria-label={t('riso.density').replace('{ink}', label)}
      value={project.density[slot]}
      oninput={(e) => onpreview(density(slot, Number(e.currentTarget.value)))}
      onchange={(e) => oncommit(density(slot, Number(e.currentTarget.value)))}
    />
  </div>
{/snippet}

<fieldset class="group">
  <legend>{t('riso.inks')}</legend>
  {#each project.inks as ink, slot (slot)}
    {@render inkRow(ink, slot, t('riso.inkSlot').replace('{n}', String(slot + 1)), slot === 0, (value) => setInk(slot, value))}
  {/each}
  <span class="name">{t('riso.lineInk')}</span>
  {@render inkRow(project.lineInk, 3, t('riso.lineInk'), false, (value) => set({ lineInk: value === '' ? null : (value as InkId) }))}
  <p class="note">{t('riso.lineInkNote')}</p>
  {#if project.lineInk === null}
    <label>
      <span class="name">{t('riso.linePlate')}</span>
      <select value={String(project.linePlate)} onchange={(e) => setLinePlate(e.currentTarget.value)}>
        <option value="darkest">{t('riso.linePlate.darkest')}</option>
        <option value="none">{t('riso.linePlate.none')}</option>
        {#each project.inks as ink, slot (slot)}
          {#if ink}<option value={String(slot)}>{t(`riso.ink.${ink}`)}</option>{/if}
        {/each}
      </select>
    </label>
  {/if}
  {@render slider('lineTexture', t('riso.lineTexture'), 0, 1, 0.01, percent)}
  <p class="note">{t('riso.inksNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('riso.screen')}</legend>
  <div class="row" role="group" aria-label={t('riso.screenType')}>
    {#each ['grain', 'dots'] as const as screen (screen)}
      <button type="button" class:selected={project.screen === screen} aria-pressed={project.screen === screen} onclick={() => set({ screen })}>
        {t(`riso.screen.${screen}`)}
      </button>
    {/each}
  </div>
  {@render slider('screenSize', t('riso.screenSize'), 1.5, 14, 0.5, pixels)}
  {@render slider('coverage', t('riso.coverage'), 0.5, 1.2, 0.01, percent)}
</fieldset>

<fieldset class="group">
  <legend>{t('riso.flaws')}</legend>
  <div class="row" role="group" aria-label={t('riso.lookLabel')}>
    {#each looks as id (id)}
      <button type="button" class:selected={look === id} aria-pressed={look === id} onclick={() => set(LOOKS[id])}>{t(`riso.look.${id}`)}</button>
    {/each}
  </div>
  {@render slider('misregistration', t('riso.misregistration'), 0, 16, 0.5, pixels)}
  {@render slider('grain', t('riso.grain'), 0, 1, 0.01, percent)}
  {@render slider('uneven', t('riso.uneven'), 0, 1, 0.01, percent)}
  {@render slider('fibre', t('riso.fibre'), 0, 1, 0.01, percent)}
  {@render slider('machine', t('riso.machine'), 0, 1, 0.01, percent)}
  <p class="note">{t('riso.machineNote')}</p>
  <button type="button" onclick={onreroll}>{t('riso.printAgain')}</button>
</fieldset>

<fieldset class="group">
  <legend>{t('riso.paper')}</legend>
  <div class="papers">
    {#each PAPERS as paper (paper.id)}
      <button
        type="button"
        class="swatch"
        class:selected={project.paper === paper.id}
        aria-pressed={project.paper === paper.id}
        aria-label={t(`riso.paper.${paper.id}`)}
        title={t(`riso.paper.${paper.id}`)}
        style:background={paper.hex}
        onclick={() => set({ paper: paper.id })}
      ></button>
    {/each}
  </div>
</fieldset>

<fieldset class="group">
  <legend>{t('riso.wear')}</legend>
  <div class="row" role="group" aria-label={t('riso.wearLabel')}>
    {#each wears as id (id)}
      <button type="button" class:selected={wear === id} aria-pressed={wear === id} onclick={() => set(WEARS[id])}>{t(`riso.wear.${id}`)}</button>
    {/each}
  </div>
  {@render slider('warp', t('riso.warp'), 0, 1, 0.01, percent)}
  {@render slider('folds', t('riso.folds'), 0, 1, 0.01, percent)}
  {@render slider('wrinkles', t('riso.wrinkles'), 0, 1, 0.01, percent)}
  {@render slider('yellowing', t('riso.yellowing'), 0, 1, 0.01, percent)}
  {@render slider('tears', t('riso.tears'), 0, 1, 0.01, percent)}
  {@render slider('fade', t('riso.fade'), 0, 1, 0.01, percent)}
  <label>
    <span class="name">{t('riso.binding')}</span>
    <select value={project.binding} onchange={(e) => set({ binding: e.currentTarget.value as RisoProject['binding'] })}>
      {#each ['none', 'left', 'right'] as const as id (id)}
        <option value={id}>{t(`riso.binding.${id}`)}</option>
      {/each}
    </select>
  </label>
  <label>
    <span class="name">{t('riso.background')}</span>
    <select value={project.background} onchange={(e) => set({ background: e.currentTarget.value as RisoProject['background'] })}>
      {#each ['crop', 'table', 'grey', 'transparent'] as const as id (id)}
        <option value={id}>{t(`riso.background.${id}`)}</option>
      {/each}
    </select>
  </label>
  <button type="button" onclick={onrewear}>{t('riso.wearAgain')}</button>
</fieldset>

<fieldset class="group">
  <legend>{t('riso.boil')}</legend>
  <button type="button" class:selected={project.boil} aria-pressed={project.boil} onclick={() => set({ boil: !project.boil })}>
    {project.boil ? t('riso.boilOn') : t('riso.boilOff')}
  </button>
  {@render slider('fps', t('riso.fps'), 2, 12, 1, String)}
  <p class="note">{t('riso.boilNote')}</p>
</fieldset>

<fieldset class="group">
  <legend>{t('riso.presets')}</legend>
  <div class="row">
    <button type="button" onclick={() => oncommit(applyManga(project))}>{t('riso.manga')}</button>
  </div>
  <p class="note">{t('riso.mangaHint')}</p>
</fieldset>
