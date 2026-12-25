<script lang="ts">
  // What a riso studio may want changed, for core/print/KitDialog.svelte.
  import { t } from '../../core/i18n';
  import type { Snippet } from 'svelte';
  import { BLEEDS, BORDERS, DPI, GAINS, LANGUAGES, LPI, SHEETS, SIDE, SOLID_LIMITS, TRIMS, trimOf, type RisoKit, type TrimId } from './kit';

  interface Props {
    kit: RisoKit;
    /** How many pages the print has. */
    count: number;
    /** The list of pages. */
    pages: Snippet;
    onchange: (kit: RisoKit) => void;
  }
  let { kit, count, pages, onchange }: Props = $props();

  type Toggle = { [K in keyof RisoKit]: RisoKit[K] extends boolean ? K : never }[keyof RisoKit];
  type Choice = Exclude<keyof RisoKit, Toggle | 'files' | 'trimWidth' | 'trimHeight'>;
  const set = (patch: Partial<RisoKit>) => onchange({ ...kit, ...patch });

  let own = $state(false); // the finished size is typed in, also when it is one of the list
  const trim = $derived(own ? null : trimOf(kit));

  function setTrim(id: string) {
    own = id === 'own';
    const size = TRIMS[id as TrimId];
    if (size) set({ trimWidth: size.width, trimHeight: size.height });
  }

  function setSide(key: 'trimWidth' | 'trimHeight', input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (value >= SIDE[0] && value <= SIDE[1]) set({ [key]: value });
    else input.value = String(kit[key]);
  }

  const millimetres = (v: number) => `${v} mm`;
  const share = (v: number) => (v === 1 ? t('kit.riso.noLimit') : `${Math.round(v * 100)}%`);
</script>

{#snippet toggle(key: Toggle)}
  <label class="check">
    <input type="checkbox" checked={kit[key]} onchange={(e) => set({ [key]: e.currentTarget.checked })} />
    <span>{t(`kit.riso.${key}`)}</span>
  </label>
{/snippet}

{#snippet choice(key: Choice, label: string, values: readonly (string | number)[], show: (v: never) => string)}
  <label>
    <span class="name">{label}</span>
    <select value={kit[key]} onchange={(e) => set({ [key]: values[e.currentTarget.selectedIndex] })}>
      {#each values as value (value)}<option {value}>{show(value as never)}</option>{/each}
    </select>
  </label>
{/snippet}

<fieldset class="group">
  <legend>{t('kit.riso.print')}</legend>
  <label>
    <span class="name">{t('kit.riso.trim')}</span>
    <select value={trim ?? 'own'} onchange={(e) => setTrim(e.currentTarget.value)}>
      {#each Object.entries(TRIMS) as [id, size] (id)}<option value={id}>{t(`kit.riso.trim.${id}`)}, {size.width} × {size.height} mm</option>{/each}
      <option value="own">{t('kit.riso.trim.own')}</option>
    </select>
  </label>
  {#if trim === null}
    <div class="pair">
      {#each ['trimWidth', 'trimHeight'] as const as key (key)}
        <label>
          <span class="name">{t(`kit.riso.${key}`)}</span>
          <input type="number" min={SIDE[0]} max={SIDE[1]} step="0.1" value={kit[key]} onchange={(e) => setSide(key, e.currentTarget)} />
        </label>
      {/each}
    </div>
  {/if}
  {@render toggle('fill')}
  {#if kit.fill}{@render choice('bleed', t('kit.riso.bleed'), BLEEDS, millimetres)}{/if}
</fieldset>

<fieldset class="group">
  <legend>{t('kit.riso.pages')}</legend>
  {@render pages()}
  {#if count > 1}
    <div class="row" role="group" aria-label={t('kit.riso.layout')}>
      {#each ['booklet', 'sides'] as const as layout (layout)}
        <button type="button" aria-pressed={kit.layout === layout} onclick={() => set({ layout })}>{t(`kit.riso.layout.${layout}`)}</button>
      {/each}
    </div>
    {#if kit.layout === 'booklet'}{@render toggle('rightToLeft')}{/if}
    <p class="note">{t(`kit.riso.layoutNote.${kit.layout}`)}</p>
  {:else}
    <p class="note">{t('kit.riso.pagesNote')}</p>
  {/if}
</fieldset>

<fieldset class="group">
  <legend>{t('kit.riso.paper')}</legend>
  <div class="pair">
    {@render choice('sheet', t('kit.riso.sheet'), Object.keys(SHEETS), (id: string) => t(`kit.riso.sheet.${id}`))}
    {@render choice('border', t('kit.riso.border'), BORDERS, millimetres)}
  </div>
  {@render choice('page', t('kit.riso.page'), ['sheet', 'printable', 'bleed'], (id: string) => t(`kit.riso.page.${id}`))}
  {#if kit.page !== 'bleed'}{@render choice('marks', t('kit.riso.marks'), ['none', 'crop', 'registration'], (id: string) => t(`kit.riso.marks.${id}`))}{/if}
</fieldset>

<fieldset class="group">
  <legend>{t('kit.riso.plates')}</legend>
  <div class="pair">
    {@render choice('dpi', t('kit.dpi'), DPI, (v: number) => `${v} dpi`)}
    {@render choice('solidLimit', t('kit.riso.solidLimit'), SOLID_LIMITS, share)}
  </div>
  <p class="note">{t('kit.riso.solidNote')}</p>
  {@render choice('gain', t('kit.riso.gain'), GAINS, (v: number) => (v === 0 ? t('kit.riso.gain.none') : `${Math.round(50 + v * 100)}%`))}
  <p class="note">{t('kit.riso.gainNote')}</p>
  {@render toggle('dots')}
  {#if kit.dots}{@render choice('lpi', t('kit.riso.lpi'), LPI, (v: number) => `${v} lpi`)}{/if}
  <p class="note">{t('kit.riso.dotsNote')}</p>
  {@render toggle('listed')}
  {@render toggle('codes')}
  {@render choice('language', t('kit.riso.language'), LANGUAGES, (id: string) => t(`kit.language.${id}`))}
</fieldset>
