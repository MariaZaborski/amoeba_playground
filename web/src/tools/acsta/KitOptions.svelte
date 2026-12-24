<script lang="ts">
  // What an acrylic shop may want changed, for core/print/KitDialog.svelte.
  import { t } from '../../core/i18n';
  import { CUT_WIDTHS, DPI, LANGUAGES, PLAY, WHITE_SHRINK, type AcstaKit } from './kit';

  let { kit, standee, onchange }: { kit: AcstaKit; standee: boolean; onchange: (kit: AcstaKit) => void } = $props();

  type Toggle = { [K in keyof AcstaKit]: AcstaKit[K] extends boolean ? K : never }[keyof AcstaKit];
  const set = (patch: Partial<AcstaKit>) => onchange({ ...kit, ...patch });
</script>

{#snippet toggle(key: Toggle)}
  <label class="check">
    <input type="checkbox" checked={kit[key]} onchange={(e) => set({ [key]: e.currentTarget.checked })} />
    <span>{t(`kit.acsta.${key}`)}</span>
  </label>
{/snippet}

{#snippet slider(key: 'whiteShrink' | 'play', [min, max]: readonly [number, number])}
  <label>
    <span class="name">{t(`kit.acsta.${key}`)} <span class="value">{kit[key]} mm</span></span>
    <input type="range" {min} {max} step="0.05" value={kit[key]} oninput={(e) => set({ [key]: Number(e.currentTarget.value) })} />
  </label>
{/snippet}

<fieldset class="group">
  <legend>{t('kit.color')}</legend>
  <div class="row" role="group" aria-label={t('kit.color')}>
    {#each ['cmyk', 'rgb'] as const as inks (inks)}
      <button type="button" aria-pressed={kit.inks === inks} onclick={() => set({ inks })}>{inks.toUpperCase()}</button>
    {/each}
  </div>
  {#if kit.inks === 'cmyk' || kit.files.includes('pages')}
    <label>
      <span class="name">{t('kit.acsta.press')}</span>
      <select value={kit.press} onchange={(e) => set({ press: e.currentTarget.value as AcstaKit['press'] })}>
        {#each ['fogra39', 'gracol'] as const as id (id)}<option value={id}>{t(`kit.acsta.press.${id}`)}</option>{/each}
      </select>
    </label>
  {/if}
  {@render toggle('blackOnly')}
  <label>
    <span class="name">{t('kit.dpi')}</span>
    <select value={kit.dpi} onchange={(e) => set({ dpi: Number(e.currentTarget.value) })}>
      {#each DPI as dpi (dpi)}<option value={dpi}>{dpi} dpi</option>{/each}
    </select>
  </label>
</fieldset>

<fieldset class="group">
  <legend>{t('kit.acsta.whitePlate')}</legend>
  {@render slider('whiteShrink', WHITE_SHRINK)}
  {@render toggle('whiteShades')}
</fieldset>

<fieldset class="group">
  <legend>{t('kit.acsta.cutLine')}</legend>
  <div class="row" role="group" aria-label={t('kit.acsta.cutColor')}>
    <button type="button" aria-pressed={!kit.redCut} onclick={() => set({ redCut: false })}>{t('kit.acsta.magenta')}</button>
    <button type="button" aria-pressed={kit.redCut} onclick={() => set({ redCut: true })}>{t('kit.acsta.red')}</button>
  </div>
  <label>
    <span class="name">{t('kit.acsta.cutWidth')}</span>
    <select value={kit.cutWidth} onchange={(e) => set({ cutWidth: Number(e.currentTarget.value) })}>
      {#each CUT_WIDTHS as width (width)}<option value={width}>{width} mm</option>{/each}
    </select>
  </label>
  {@render toggle('joined')}
  {@render toggle('spots')}
  {#if standee}{@render slider('play', PLAY)}{/if}
</fieldset>

<fieldset class="group">
  <legend>{t('kit.layout')}</legend>
  {@render toggle('mirrored')}
  {#if standee}{@render toggle('baseApart')}{/if}
  {@render toggle('notes')}
  {@render toggle('inches')}
  <label>
    <span class="name">{t('kit.language')}</span>
    <select value={kit.language} onchange={(e) => set({ language: e.currentTarget.value as AcstaKit['language'] })}>
      {#each LANGUAGES as id (id)}<option value={id}>{t(`kit.language.${id}`)}</option>{/each}
    </select>
  </label>
</fieldset>
