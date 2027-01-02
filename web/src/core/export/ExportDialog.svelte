<script lang="ts">
  // The export dialog: pick a format, see roughly how big the file will be, and change the details under
  // Advanced, which starts closed with the defaults the app has always used.
  import type { Snippet } from 'svelte';
  import { t } from '../i18n';
  import { larger } from '../still';
  import { scaledSize } from './animated';
  import { formatBytes, SCALES, type ExportFormat, type ExportSettings } from './estimate';
  import { MP4_QUALITIES, type Mp4Quality, type VideoCodecChoice } from './mp4';

  let {
    open = $bindable(),
    settings = $bindable(),
    codecs,
    hasSound,
    width,
    height,
    still: ownStill,
    clipSize = null,
    frameNumber,
    linesHere,
    estimate,
    onexport,
    likeOriginal = false,
    mp4Size,
    formats = ['mp4', 'mov', 'gif', 'apng', 'zip', 'frame', 'lines'],
    notes = {},
    options,
  }: {
    open: boolean;
    settings: ExportSettings;
    codecs: VideoCodecChoice[];
    hasSound: boolean;
    width: number;
    height: number;
    /** The size of a single-frame PNG, and whether the picture is larger than can be drawn; the other formats' size by default. */
    still?: { width: number; height: number; reduced: boolean };
    /** The size the open clip came in, if there is one. */
    clipSize?: { width: number; height: number } | null;
    /** The frame on screen, 1-based, for the single-frame PNGs; null when the tool does not count frames. */
    frameNumber: number | null;
    /** Whether the frame on screen draws any lines. */
    linesHere: boolean;
    estimate: { busy: boolean; bytes: number | null };
    onexport: () => void;
    /** Whether there is a clip whose own bitrate the MP4 can follow. */
    likeOriginal?: boolean;
    /** The most an MP4 of this quality is likely to take, in bytes, shown beside each quality. */
    mp4Size?: (quality: Mp4Quality) => number;
    /** The formats this tool offers, in the order shown. */
    formats?: ExportFormat[];
    /** What this tool does differently in a format, shown while it is chosen. */
    notes?: Partial<Record<ExportFormat, string>>;
    /** The tool's own settings for the chosen format, shown above Advanced. */
    options?: Snippet<[ExportFormat]>;
  } = $props();

  let dialog: HTMLDialogElement;
  const noLines = $derived(settings.format === 'lines' && !linesHere);
  const qualities = $derived<Mp4Quality[]>(likeOriginal ? ['source', ...MP4_QUALITIES] : MP4_QUALITIES);
  const codecChoices = $derived<VideoCodecChoice[]>(codecs.length ? codecs : ['avc']);

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });

  // A codec the browser cannot encode is never kept selected.
  $effect(() => {
    if (codecs.length > 0 && !codecs.includes(settings.mp4.codec)) settings.mp4.codec = codecs[0];
  });

  const qualityLabel = (quality: Mp4Quality) => {
    const name = t(`impact.exportQuality.${quality}`);
    return mp4Size ? t('impact.exportQualitySize').replace('{quality}', name).replace('{size}', formatBytes(mp4Size(quality))) : name;
  };

  type Size = { width: number; height: number };
  const sized = (key: string, { width: w, height: h }: Size) => t(key).replace('{w}', String(w)).replace('{h}', String(h));
  const sizeLabel = (scale: number) => sized(`impact.exportScale.${scale}`, scaledSize(width, height, scale));
  const still = $derived(ownStill ?? { width, height, reduced: false });
  const isStill = $derived(settings.format === 'frame' || settings.format === 'lines');
  /** Whenever the file is smaller than what was opened, the artist is told. */
  const sizeNote = $derived.by(() => {
    const beside = (key: string, s: Size) => sized(key, { width, height }).replace('{sw}', String(s.width)).replace('{sh}', String(s.height));
    if (clipSize && larger(clipSize, { width, height })) return beside('impact.exportClipReduced', clipSize);
    if (isStill) return still.reduced ? sized('impact.exportStillReduced', still) : '';
    return larger(still, { width, height }) ? beside('impact.exportStillLarger', still) : '';
  });
</script>

<dialog bind:this={dialog} class="export-dialog" aria-labelledby="export-title" onclose={() => (open = false)}>
  <form method="dialog" onsubmit={(e) => { e.preventDefault(); onexport(); }}>
    <h2 id="export-title">{t('impact.exportTitle')}</h2>

    <fieldset class="formats">
      <legend>{t('impact.exportFormat')}</legend>
      {#each formats as f (f)}
        <label class="format" class:selected={settings.format === f}>
          <input type="radio" name="format" value={f} bind:group={settings.format} />
          <span class="name">{t(`impact.exportFormat.${f}`)}</span>
          <span class="use">{t(`impact.exportUse.${f}`)}</span>
        </label>
      {/each}
    </fieldset>

    <p class="estimate" aria-live="polite">
      {#if estimate.busy && estimate.bytes === null}
        {t('impact.estimating')}
      {:else if estimate.bytes === null}
        {t('impact.estimateUnknown')}
      {:else}
        {t(settings.format === 'mp4' ? 'impact.estimateUpTo' : 'impact.estimate').replace('{size}', formatBytes(estimate.bytes))}{#if estimate.busy}<span class="muted"> {t('impact.estimateUpdating')}</span>{/if}
      {/if}
    </p>
    {#if sizeNote}<p class="size-note">{sizeNote}</p>{/if}
    {#if notes[settings.format]}<p class="muted">{notes[settings.format]}</p>{/if}
    {#if noLines}
      <p class="warning" aria-live="polite">{t('impact.exportNoLines').replace('{n}', String(frameNumber))}</p>
    {/if}

    {@render options?.(settings.format)}

    <details class="advanced" hidden={settings.format === 'picture' || settings.format === 'layer'}>
      <summary>{t('impact.advanced')}</summary>
      <div class="options">
        {#if settings.format === 'mp4'}
          {#if hasSound}
            <label class="inline"><input type="checkbox" bind:checked={settings.mp4.sound} /> {t('impact.exportSound')}</label>
          {/if}
          <label>
            <span>{t('impact.exportCodec')}</span>
            <select bind:value={settings.mp4.codec} disabled={codecs.length === 0}>
              {#each codecChoices as c (c)}
                <option value={c}>{t(`impact.exportCodec.${c}`)}</option>
              {/each}
            </select>
          </label>
          <label>
            <span>{t('impact.exportQuality')}</span>
            <select bind:value={settings.mp4.quality}>
              {#each qualities as q (q)}
                <option value={q}>{qualityLabel(q)}</option>
              {/each}
            </select>
          </label>
          <p class="muted">{t('impact.exportQualityNote')}</p>
        {:else if settings.format === 'mov'}
          {#if hasSound}
            <label class="inline"><input type="checkbox" bind:checked={settings.mov.sound} /> {t('impact.exportSound')}</label>
          {/if}
          <p class="muted">{sized('impact.exportMovNote', { width, height })}</p>
        {:else if settings.format === 'gif'}
          <label>
            <span>{t('impact.exportColors')} <span class="value">{settings.gif.colors}</span></span>
            <input type="range" min="2" max="256" step="1" bind:value={settings.gif.colors} />
          </label>
          <label class="inline"><input type="checkbox" bind:checked={settings.gif.dither} /> {t('impact.exportDither')}</label>
          <label>
            <span>{t('impact.exportSize')}</span>
            <select bind:value={settings.gif.scale}>
              {#each SCALES as sc (sc)}<option value={sc}>{sizeLabel(sc)}</option>{/each}
            </select>
          </label>
        {:else if settings.format === 'apng'}
          <label class="inline"><input type="checkbox" bind:checked={settings.apng.lossless} /> {t('impact.exportLossless')}</label>
          {#if !settings.apng.lossless}
            <label>
              <span>{t('impact.exportColors')} <span class="value">{settings.apng.colors}</span></span>
              <input type="range" min="2" max="256" step="1" bind:value={settings.apng.colors} />
            </label>
            <label class="inline"><input type="checkbox" bind:checked={settings.apng.dither} /> {t('impact.exportDither')}</label>
          {/if}
          <label>
            <span>{t('impact.exportSize')}</span>
            <select bind:value={settings.apng.scale}>
              {#each SCALES as sc (sc)}<option value={sc}>{sizeLabel(sc)}</option>{/each}
            </select>
          </label>
          {#if settings.apng.lossless && settings.apng.scale < 1}
            <p class="muted">{t('impact.exportApngScaled')}</p>
          {/if}
        {:else if settings.format === 'webp'}
          <label>
            <span>{t('impact.exportQuality')} <span class="value">{Math.round(settings.webp.quality * 100)}%</span></span>
            <input type="range" min="0.3" max="1" step="0.05" bind:value={settings.webp.quality} />
          </label>
          <label>
            <span>{t('impact.exportSize')}</span>
            <select bind:value={settings.webp.scale}>
              {#each SCALES as sc (sc)}<option value={sc}>{sizeLabel(sc)}</option>{/each}
            </select>
          </label>
        {:else if settings.format === 'frame'}
          <p class="muted">{frameNumber === null ? t('impact.exportStillNote') : sized('impact.exportFrameNote', still).replace('{n}', String(frameNumber))}</p>
        {:else if settings.format === 'lines'}
          <p class="muted">{sized('impact.exportLinesNote', still).replace('{n}', String(frameNumber))}</p>
        {:else}
          <p class="muted">{sized('impact.exportZipNote', { width, height })}</p>
        {/if}
      </div>
    </details>

    <div class="actions">
      <button type="button" onclick={() => (open = false)}>{t('impact.cancel')}</button>
      <button type="submit" class="primary" disabled={noLines}>{t(`impact.exportAs.${settings.format}`)}</button>
    </div>
  </form>
</dialog>

<style>
  .export-dialog {
    width: min(34rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    border: 3px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
  }
  .export-dialog::backdrop { background: color-mix(in srgb, var(--ink) 45%, transparent); }

  form { display: grid; gap: 0.9rem; padding: 1rem 1.1rem 1.1rem; }
  h2 { margin: 0; font-size: 1.3rem; font-weight: 900; }

  fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
  legend { font-weight: 900; margin-bottom: 0.4rem; padding: 0; }

  /* Formats as a column of choices, each a ruled row like a panel strip; the chosen one is inked. */
  .formats { display: grid; gap: 0; border: 2px solid var(--ink); }
  .formats legend { float: left; width: 100%; padding: 0.35rem 0.6rem; margin: 0; border-bottom: 2px solid var(--ink); }
  .format {
    display: grid;
    grid-template-columns: auto 1fr;
    column-gap: 0.55rem;
    align-items: baseline;
    padding: 0.5rem 0.6rem;
    cursor: pointer;
  }
  .format + .format { border-top: 1px dashed var(--ink); }
  .format input { grid-row: span 2; accent-color: var(--ink); }
  .format .name { font-weight: 700; }
  .format .use { grid-column: 2; color: var(--muted); font-size: 0.88rem; }
  .format.selected { background: var(--ink); color: var(--paper); }
  .format.selected .use { color: var(--paper); }
  .format.selected input { accent-color: var(--paper); }

  .estimate { margin: 0; font-weight: 700; font-variant-numeric: tabular-nums; }
  .muted { color: var(--muted); font-weight: 400; }
  p.muted { margin: 0; font-size: 0.9rem; }
  .size-note { margin: 0; font-size: 0.9rem; }
  .warning { margin: 0; font-size: 0.9rem; font-weight: 700; border-left: 4px solid var(--ink); padding-left: 0.5rem; }

  .advanced { border-top: 2px solid var(--ink); padding-top: 0.6rem; }
  .advanced summary { font-weight: 700; cursor: pointer; width: fit-content; }
  .options { display: grid; gap: 0.75rem; padding-top: 0.75rem; }
  .options label { display: grid; gap: 0.3rem; font-weight: 700; font-size: 0.92rem; }
  .options label.inline { display: flex; gap: 0.45rem; align-items: baseline; font-weight: 400; }
  .options .value { font-weight: 400; color: var(--muted); font-variant-numeric: tabular-nums; }
  .options select { font: inherit; width: 100%; padding: 0.3rem; border: 2px solid var(--ink); background: var(--paper); }

  .actions { display: flex; justify-content: flex-end; gap: 0.6rem; flex-wrap: wrap; }
</style>
