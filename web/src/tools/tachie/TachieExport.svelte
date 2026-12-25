<script lang="ts">
  // The export dialog: where the portrait goes, how it is written, what the files will be, and the way they are used.
  import { untrack } from 'svelte';
  import ProgressBar from '../../core/ProgressBar.svelte';
  import { formatBytes } from '../../core/export/estimate';
  import { encodesWebp } from '../../core/export/webp';
  import { zipStore } from '../../core/export/zip';
  import { t } from '../../core/i18n';
  import { createCosts, fileNames, makeFiles, openStages, planFiles, wantedFiles, type Cast, type Costs, type Made, type Motions, type Plan, type Stage } from './export';
  import { LIMITS, type Format, type Rung } from './fit';
  import type { Target } from './project';
  import type { TachieRenderer } from './renderer';

  interface Props {
    open: boolean;
    cast: Cast;
    weights: Parameters<TachieRenderer['setWeights']>[0];
    motions: Motions;
    ontarget: (target: Target) => void;
    /** Files are being written, so the page keeps its settings. */
    onbusy: (busy: boolean) => void;
  }
  let { open = $bindable(), cast, weights, motions, ontarget, onbusy }: Props = $props();

  const TARGETS: Target[] = ['free', 'pro', 'any'];
  let dialog: HTMLDialogElement;
  let format = $state<Format>('apng');
  let webp = $state(false);
  let plan = $state.raw<Plan | null>(null);
  let planning = $state(false);
  let progress = $state.raw<{ done: number; total: number } | null>(null);
  let made = $state.raw<Made | null>(null);
  let failed = $state(false);
  let abort: AbortController | null = null;

  let stages: Stage[] = [];
  let costs: Costs | null = null;
  let turn: Promise<unknown> = Promise.resolve(); // plans and files draw on the same stages, one after the other
  let latest = 0;

  const wanted = $derived(wantedFiles(cast));
  const names = $derived(fileNames(wanted, format === 'webp' ? 'webp' : 'png'));
  const single = $derived(wanted.length === 1);

  $effect(() => {
    if (open && !dialog.open) untrack(start);
    if (!open && dialog.open) dialog.close();
  });

  function start() {
    dialog.showModal();
    void encodesWebp().then((can) => (webp = can));
    stages = openStages(Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1), wantedFiles(cast).length), weights);
    costs = stages.length ? createCosts(stages[0], motions) : null;
    failed = !costs;
    made = null;
    plan = null;
  }

  function close() {
    abort?.abort();
    latest++;
    open = false;
    const [old, last] = [stages, turn];
    stages = [];
    costs = null;
    void last.finally(() => old.forEach(({ renderer }) => renderer.dispose()));
  }

  const inTurn = <T,>(f: () => Promise<T>): Promise<T> => {
    const run = turn.then(f);
    turn = run.catch(() => {});
    return run;
  };

  // What the files will be, a moment after the choices stop changing.
  $effect(() => {
    if (!open) return;
    const [wantedCast, wantedFormat] = [cast, format];
    const id = ++latest;
    made = null;
    planning = true;
    const timer = setTimeout(() => {
      const c = costs;
      if (!c) return;
      inTurn(() => planFiles(wantedCast, motions, c, wantedFormat, () => id !== latest))
        .then((answer) => id === latest && ((plan = answer), (planning = false)))
        .catch((e) => {
          console.warn('The portrait could not be measured.', e);
          if (id === latest) (plan = null), (planning = false);
        });
    }, 200);
    return () => clearTimeout(timer);
  });

  async function make() {
    const c = costs;
    if (progress || !c) return;
    const [order, wantedFormat] = [cast, format];
    latest++; // a plan still being made stops
    planning = false;
    failed = false;
    made = null;
    progress = { done: 0, total: 0 };
    onbusy(true);
    const stop = (abort = new AbortController());
    try {
      const result = await inTurn(() => makeFiles(stages, order, motions, c, wantedFormat, (done, total) => (progress = { done, total }), stop.signal));
      if (result && !stop.signal.aborted) {
        made = result;
        const [first] = result.files;
        if (result.files.length === 1) save(first.data, first.name);
        else save(await zipStore([...result.files, { name: t('tachie.howto.file'), data: new Blob([howTo(result.files.map((f) => f.name))], { type: 'text/plain' }) }]), 'living-tachie.zip');
      }
    } catch (e) {
      console.warn('The portrait could not be written.', e);
      failed = true;
    }
    progress = null;
    abort = null;
    onbusy(false);
  }

  const labelOf = (fileName: string) => `@${fileName.replace(/\.[^.]*$/, '')}`;
  const howTo = (files: string[]) => `${t('tachie.howto.text').replace('{list}', files.map((f) => `${f}  →  ${labelOf(f)}`).join('\n'))}\n`;

  function save(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: fileName }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const sizeText = (rung: Rung, width: number, bytes: number) =>
    t('tachie.export.size').replace('{w}', String(width)).replace('{h}', String(rung.height)).replace('{size}', formatBytes(bytes));

  /** What the limit cost, in words; empty when it cost nothing that shows. */
  function given(rung: Rung): string {
    const parts = [];
    if (rung.colors && rung.colors < 128) parts.push(t('tachie.export.colors').replace('{n}', String(rung.colors)));
    if (rung.hold >= 0.009) parts.push(t('tachie.export.poses'));
    if (rung.size < 1) parts.push(t('tachie.export.smaller'));
    return parts.length ? t('tachie.export.given').replace('{list}', parts.join(t('tachie.export.and'))) : '';
  }
</script>

<dialog bind:this={dialog} class="tachie-export" aria-labelledby="tachie-export-title" onclose={close}>
  <form method="dialog" onsubmit={(e) => { e.preventDefault(); void make(); }}>
    <h2 id="tachie-export-title">{t('tachie.export.title')}</h2>

    <fieldset class="choice" disabled={progress !== null}>
      <legend>{t('tachie.export.where')}</legend>
      {#each TARGETS as target (target)}
        <label class:selected={cast.project.target === target}>
          <input type="radio" name="tachie-target" checked={cast.project.target === target} onchange={() => ontarget(target)} />
          <span class="title">{t(`tachie.target.${target}`)}</span>
          <span class="use">{t(`tachie.target.${target}.use`)}</span>
        </label>
      {/each}
    </fieldset>

    {#if webp}
      <fieldset class="choice" disabled={progress !== null}>
        <legend>{t('tachie.export.format')}</legend>
        {#each ['apng', 'webp'] as const as f (f)}
          <label class:selected={format === f}>
            <input type="radio" name="tachie-format" value={f} bind:group={format} />
            <span class="title">{t(`tachie.format.${f}`)}</span>
            <span class="use">{t(`tachie.format.${f}.use`)}</span>
          </label>
        {/each}
      </fieldset>
    {/if}

    <section class="files">
      <h3>{t('tachie.export.files')}</h3>
      <ul>
        {#each names as name (name)}
          <li><strong>{name}</strong> <span>{t('tachie.export.label').replace('{label}', labelOf(name))}</span></li>
        {/each}
      </ul>
      <p aria-live="polite">
        {#if made}
          {sizeText(made.rung, made.width, made.largest)} {given(made.rung)}
        {:else if plan}
          {sizeText(plan.rung, plan.width, plan.bytes)} {given(plan.rung)}{#if planning}&nbsp;…{/if}
        {:else if planning}
          {t('tachie.export.planning')}
        {/if}
      </p>
      {#if made && !made.fits}<p class="warning">{t('tachie.export.over').replace('{limit}', formatBytes(LIMITS[cast.project.target].bytes))}</p>{/if}
      <p class="muted">{t('tachie.export.how')}</p>
    </section>

    <div class="actions">
      {#if progress}
        <ProgressBar {...progress} label={t('tachie.export.making')} onstop={() => abort?.abort()} />
      {:else}
        {#if failed}<p class="state warning" role="status">{t('impact.exportFailed')}</p>{:else if made}<p class="state" role="status">{t('tachie.export.saved')}</p>{/if}
        <button type="button" onclick={() => (open = false)}>{t('kit.close')}</button>
        <button type="submit" class="primary">{single ? t('tachie.export.one') : t('tachie.export.many').replace('{n}', String(names.length))}</button>
      {/if}
    </div>
  </form>
</dialog>

<style>
  .tachie-export { width: min(36rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); padding: 0; border: 3px solid var(--ink); background: var(--paper); color: var(--ink); }
  .tachie-export::backdrop { background: color-mix(in srgb, var(--ink) 45%, transparent); }
  form { display: grid; gap: 1rem; padding: 1rem 1.1rem; }
  h2 { margin: 0; font-size: 1.3rem; font-weight: 900; }
  h3 { margin: 0 0 0.3rem; font-size: 1rem; font-weight: 900; }

  .choice { margin: 0; padding: 0; border: 2px solid var(--ink); min-width: 0; }
  legend { font-weight: 900; padding: 0 0.35rem; margin-left: 0.4rem; }
  .choice label { display: grid; grid-template-columns: auto 1fr; gap: 0 0.55rem; align-items: baseline; padding: 0.45rem 0.6rem; cursor: pointer; }
  .choice label + label { border-top: 1px dashed var(--ink); }
  .choice input { grid-row: span 2; accent-color: var(--ink); }
  .title { font-weight: 700; }
  .use { grid-column: 2; color: var(--muted); font-size: 0.86rem; }
  .selected { background: var(--ink); color: var(--paper); }
  .selected .use { color: var(--paper); }
  .selected input { accent-color: var(--paper); }

  .files { border-left: 4px solid var(--ink); padding-left: 0.7rem; font-size: 0.92rem; }
  .files p { margin: 0.4rem 0 0; }
  .files ul { margin: 0; padding: 0; list-style: none; }
  .files li span, .muted { color: var(--muted); }
  .warning { font-weight: 700; }
  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 0.6rem; border-top: 3px solid var(--ink); padding-top: 0.9rem; min-height: 4rem; }
  .state { margin: 0 auto 0 0; font-weight: 700; }
</style>
