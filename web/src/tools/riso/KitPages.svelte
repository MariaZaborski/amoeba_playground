<script module lang="ts">
  /** A page of the print: its file, that file's full size, and the small copy a kit is planned from. */
  export interface KitPage { file: File; size: { width: number; height: number }; small: ImageData }
</script>

<script lang="ts">
  // The pages of a print kit, in order: the open picture alone, or a zine's.
  import { t } from '../../core/i18n';
  import { MAX_PAGES } from './kit';

  interface Props {
    pages: KitPage[];
    /** The open picture's page, which stays. */
    own: KitPage;
    /** Reads files into pages; the ones that are not readable pictures are left out. */
    read: (files: File[]) => Promise<KitPage[]>;
    onchange: (pages: KitPage[]) => void;
  }
  let { pages, own, read, onchange }: Props = $props();

  let input: HTMLInputElement;
  let reading = $state(false);
  let note = $state('');

  async function add(files: File[]) {
    if (!files.length || reading) return;
    reading = true;
    note = '';
    const found = await read(files.slice(0, MAX_PAGES - pages.length));
    if (found.length < files.length) note = t('kit.riso.pagesLeftOut').replace('{n}', String(files.length - found.length)).replace('{max}', String(MAX_PAGES));
    if (found.length) onchange([...pages, ...found]);
    reading = false;
  }

  function move(from: number, by: number) {
    const next = [...pages];
    next.splice(from + by, 0, ...next.splice(from, 1));
    onchange(next);
  }

  const thumbnail = (canvas: HTMLCanvasElement, small: ImageData) => {
    Object.assign(canvas, { width: small.width, height: small.height });
    canvas.getContext('2d')!.putImageData(small, 0, 0);
  };
</script>

{#if pages.length > 1}
  <ol class="kit-pages">
    {#each pages as page, i (page)}
      <li>
        <span class="number">{i + 1}</span>
        <canvas use:thumbnail={page.small} aria-hidden="true"></canvas>
        <span class="file">{page.file.name}</span>
        <button type="button" disabled={i === 0} aria-label={t('kit.riso.pageUp').replace('{n}', String(i + 1))} onclick={() => move(i, -1)}>↑</button>
        <button type="button" disabled={i === pages.length - 1} aria-label={t('kit.riso.pageDown').replace('{n}', String(i + 1))} onclick={() => move(i, 1)}>↓</button>
        <button type="button" disabled={page === own} aria-label={t('kit.riso.pageRemove').replace('{n}', String(i + 1))} onclick={() => onchange(pages.filter((p) => p !== page))}>×</button>
      </li>
    {/each}
  </ol>
{/if}
<div class="row"><button type="button" disabled={reading || pages.length >= MAX_PAGES} onclick={() => input.click()}>{t(reading ? 'kit.riso.pagesReading' : 'kit.riso.pagesAdd')}</button></div>
{#if note}<p class="note" role="status">{note}</p>{/if}
<input
  bind:this={input}
  type="file"
  multiple
  accept="image/png,image/jpeg,image/webp"
  hidden
  onchange={() => {
    void add([...(input.files ?? [])]);
    input.value = '';
  }}
/>

<style>
  .kit-pages { margin: 0; padding: 0; list-style: none; border: 2px solid var(--ink); max-height: 17rem; overflow-y: auto; }
  li { display: grid; grid-template-columns: 1.6rem 2.6rem minmax(0, 1fr) repeat(3, 2rem); gap: 0.4rem; align-items: center; padding: 0.3rem 0.45rem; }
  li + li { border-top: 1px dashed var(--ink); }
  .number { font-weight: 700; font-variant-numeric: tabular-nums; text-align: right; }
  canvas { max-width: 2.6rem; max-height: 2.6rem; justify-self: center; border: 1px solid var(--muted); }
  .file { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9rem; }
  li button { padding: 0.15rem 0; line-height: 1.2; }
</style>
