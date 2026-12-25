<script lang="ts">
  // The print kit dialog: pick what the shop asks for, tick what differs, see which files that makes and what to look
  // at first, and save them as one ZIP. The options themselves come from the tool.
  import type { Snippet } from 'svelte';
  import type { KitCheck, KitPlan, PrintJob } from '../contract';
  import { t } from '../i18n';
  import ProgressBar from '../ProgressBar.svelte';
  import { createKitMaker, type KitSource, type Progress } from './maker';
  import { loadPace, paceAfter, savePace, shareDone } from './pace';

  let {
    open = $bindable(),
    name = $bindable(),
    profiles,
    profile,
    onprofile,
    fileTypes,
    chosen,
    onfiles,
    job,
    smalls,
    sources,
    options,
  }: {
    open: boolean;
    /** The start of every file's name. */
    name: string;
    /** Starting points, whose texts are kit.<tool>.profile.<id> and kit.<tool>.use.<id>. */
    profiles: string[];
    /** The one the settings match, if any. */
    profile: string | null;
    onprofile: (id: string) => void;
    /** The files this tool can make, whose texts are kit.<tool>.file.<id>. */
    fileTypes: readonly string[];
    chosen: string[];
    onfiles: (ids: string[]) => void;
    job: PrintJob;
    /** The small copies of the pictures that a plan is made from. */
    smalls: Uint8Array[];
    sources: KitSource[];
    options: Snippet;
  } = $props();

  let dialog: HTMLDialogElement;
  const maker = createKitMaker();
  let plan = $state.raw<KitPlan | null>(null);
  let progress = $state.raw<Progress | null>(null);
  let share = $state(0); // of the work, for the bar
  let failed = $state<'plan' | 'make' | null>(null);

  const jobJson = $derived(JSON.stringify(job));
  const files = $derived(plan?.ok ? plan.files : []);
  const checks = $derived<KitCheck[]>(plan?.ok ? plan.checks : []);

  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    if (!open) maker.stop();
  });

  // The plan follows the settings, a moment after they stop changing.
  $effect(() => {
    if (!open || progress) return;
    const wanted = { job: JSON.parse(jobJson) as PrintJob, smalls };
    const timer = setTimeout(async () => {
      try {
        const answer = await maker.plan(wanted);
        if (!answer) return;
        plan = answer;
        failed = answer.ok ? null : 'plan';
      } catch (e) {
        console.warn('The print kit could not be planned.', e);
        failed = 'plan';
      }
    }, 150);
    return () => clearTimeout(timer);
  });

  async function make() {
    if (progress || !files.length) return;
    failed = null;
    progress = { done: 0, total: files.length };
    // The kit is what it was when it was asked for; the bar moves on by the clock between its files.
    const [names, tool] = [files, job.tool];
    const began = performance.now();
    let pace = loadPace(tool);
    let last = began;
    share = 0;
    const clock = setInterval(() => (share = Math.max(share, shareDone(names, progress?.done ?? 0, performance.now() - last, pace))), 200);
    const onProgress = (p: Progress) => {
      last = performance.now();
      pace = paceAfter(names, p.done, last - began, pace);
      progress = p;
    };
    try {
      const zip = await maker.make({ job: JSON.parse(jobJson) as PrintJob, smalls }, sources, files.length, onProgress);
      if (zip) {
        savePace(tool, pace);
        save(zip, `${files[0].split('_')[0]}_kit.zip`);
      }
    } catch (e) {
      console.warn('The print kit could not be made.', e);
      failed = 'make';
    }
    clearInterval(clock);
    progress = null;
  }

  function save(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement('a'), { href: url, download: fileName }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const toggle = (id: string) => onfiles(fileTypes.filter((f) => (f === id ? !chosen.includes(f) : chosen.includes(f))));
  const checkText = ({ code, value, ink }: KitCheck) =>
    t(`kit.check.${code}`).replace('{value}', String(value < 10 ? Math.round(value * 10) / 10 : Math.round(value))).replace('{ink}', ink ?? '');
</script>

<dialog bind:this={dialog} class="kit" aria-labelledby="kit-title" onclose={() => (open = false)}>
  <form method="dialog" onsubmit={(e) => { e.preventDefault(); void make(); }}>
    <header>
      <h2 id="kit-title">{t(`kit.${job.tool}.title`)}</h2>
      <p>{t(`kit.${job.tool}.intro`)}</p>
    </header>

    <fieldset class="settings" disabled={progress !== null}>
      <div class="columns">
        <div class="column">
          <fieldset class="group">
            <legend>{t('kit.profiles')}</legend>
            <div class="profiles">
              {#each profiles as id (id)}
                <label class:selected={profile === id}>
                  <input type="radio" name="kit-profile" checked={profile === id} onchange={() => onprofile(id)} />
                  <span class="profile">{t(`kit.${job.tool}.profile.${id}`)}</span>
                  <span class="use">{t(`kit.${job.tool}.use.${id}`)}</span>
                </label>
              {/each}
            </div>
            {#if profile === null}<p class="note">{t('kit.own')}</p>{/if}
          </fieldset>
          {@render options()}
        </div>

        <div class="column">
          <fieldset class="group">
            <legend>{t('kit.files')}</legend>
            <label>
              <span class="name">{t('kit.name')}</span>
              <input type="text" maxlength="60" bind:value={name} />
            </label>
            {#each fileTypes as id (id)}
              <label class="check">
                <input type="checkbox" checked={chosen.includes(id)} onchange={() => toggle(id)} />
                <span>{t(`kit.${job.tool}.file.${id}`)}</span>
              </label>
            {/each}
          </fieldset>

          <section class="checks" aria-live="polite">
            <h3>{t('kit.checks')}</h3>
            {#if checks.length}
              <ul>{#each checks as c (c.code + c.ink)}<li>{checkText(c)}</li>{/each}</ul>
            {:else if plan?.ok}
              <p>{t('kit.noChecks')}</p>
            {:else if !failed}
              <p>{t('kit.planning')}</p>
            {/if}
          </section>
          <p class="note">{t(`kit.${job.tool}.shopNote`)}</p>
        </div>
      </div>
    </fieldset>

    <div class="actions">
      {#if progress}
        <ProgressBar
          done={Math.min(0.99, share)}
          total={1}
          label={t('kit.making').replace('{done}', String(Math.min(progress.done + 1, progress.total))).replace('{total}', String(progress.total))}
        />
      {/if}
      <p class="state" role="status" hidden={progress !== null}>
        {#if failed}
          {t(`kit.failed.${failed}`)}
        {:else if plan?.ok && files.length === 0}
          {t('kit.nothing')}
        {/if}
      </p>
      <button type="button" onclick={() => (progress ? maker.stop() : (open = false))}>{t(progress ? 'kit.stop' : 'kit.close')}</button>
      {#if !progress}<button type="submit" class="primary make" disabled={files.length === 0}>{t('kit.make').replace('{n}', String(files.length))}</button>{/if}
    </div>
  </form>
</dialog>

<style>
  .kit {
    width: min(62rem, calc(100vw - 2rem));
    max-height: calc(100dvh - 2rem);
    padding: 0;
    border: 3px solid var(--ink);
    background: var(--paper);
    color: var(--ink);
  }
  .kit[open] { display: flex; }
  .kit::backdrop { background: color-mix(in srgb, var(--ink) 45%, transparent); }

  /* The header and the buttons stay put; the settings scroll between them. */
  form { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; width: 100%; min-height: 0; }
  header { padding: 1rem 1.1rem 0.75rem; border-bottom: 3px solid var(--ink); }
  h2 { margin: 0; font-size: 1.3rem; font-weight: 900; }
  header p { margin: 0.25rem 0 0; color: var(--muted); font-size: 0.92rem; max-width: 60ch; }

  .settings { margin: 0; padding: 1rem 1.1rem; border: 0; min-width: 0; overflow-y: auto; }
  .columns { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; gap: 1rem; align-items: start; }
  .column { display: grid; gap: 1rem; min-width: 0; }

  /* Profiles as the export dialog's formats: ruled rows, the chosen one inked. */
  .profiles { border: 2px solid var(--ink); }
  .kit .profiles label { display: grid; grid-template-columns: auto 1fr; gap: 0 0.55rem; align-items: baseline; padding: 0.45rem 0.6rem; cursor: pointer; }
  .profiles label + label { border-top: 1px dashed var(--ink); }
  .profiles input { grid-row: span 2; accent-color: var(--ink); }
  .profile { font-weight: 700; }
  .use { grid-column: 2; color: var(--muted); font-size: 0.86rem; }
  .profiles .selected { background: var(--ink); color: var(--paper); }
  .profiles .selected .use { color: var(--paper); }
  .profiles .selected input { accent-color: var(--paper); }

  .kit :global(.check) { display: grid; grid-template-columns: auto 1fr; gap: 0.5rem; align-items: baseline; font-size: 0.92rem; }
  .kit :global(input[type='checkbox']) { accent-color: var(--ink); }
  .kit :global(input[type='text']), .kit :global(input[type='number']) { font: inherit; width: 100%; padding: 0.3rem 0.4rem; border: 2px solid var(--ink); background: var(--paper); }
  .kit :global(.pair) { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: 0.8rem; }

  .checks { border-left: 4px solid var(--ink); padding-left: 0.7rem; font-size: 0.92rem; }
  .checks h3 { margin: 0 0 0.3rem; font-size: 1rem; font-weight: 900; }
  .checks p { margin: 0; color: var(--muted); }
  .checks ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 0.5rem; }

  .actions { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 0.6rem; padding: 0.75rem 1.1rem; border-top: 3px solid var(--ink); }
  .state { margin: 0 auto 0 0; font-weight: 700; }
  .actions .make { font-size: 1.05rem; padding: 0.55rem 1.3rem; }

  @media (max-width: 52rem) {
    .columns { grid-template-columns: minmax(0, 1fr); }
  }
</style>
