<script lang="ts">
  // The suite's front page: a link to each tool. Opened by a share (`/?shared`), it shows the shared file and lets
  // the person pick the tool; the tool then takes the file out of the share cache.
  import { onMount } from 'svelte';
  import { t } from '../core/i18n';
  import LanguageSwitch from '../core/i18n/LanguageSwitch.svelte';
  import { acceptStill } from '../core/still';
  import { dropSharedFile, peekSharedFile } from '../pwa/shared';

  const shared = typeof location !== 'undefined' && new URLSearchParams(location.search).has('shared');

  let looked = $state(false);
  let file = $state.raw<File | null>(null);
  let preview = $state<string | null>(null);
  const still = $derived(file !== null && acceptStill(file.type));

  onMount(() => {
    if (!shared) {
      dropSharedFile(); // a file shared earlier that no tool took does not stay on the device
      return;
    }
    let url: string | null = null;
    peekSharedFile().then((f) => {
      file = f;
      if (f && acceptStill(f.type)) preview = url = URL.createObjectURL(f);
      looked = true;
    });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  });
</script>

<main>
  <h1>{t('home.title')}</h1>
  <p class="tagline">{t('home.tagline')}</p>

  {#if shared && looked}
    <section class="shared" aria-labelledby="shared-title">
      {#if file}
        {#if preview}<img src={preview} alt={t('home.shared.preview')} />{:else}<p class="file-name">{file.name}</p>{/if}
        <h2 id="shared-title">{t('home.shared.title')}</h2>
        <div class="choices">
          <a class="button" href="/impact/?shared">{t('home.impactLink')}</a>
          {#if still}
            <a class="button" href="/riso/?shared">{t('home.risoLink')}</a>
            <a class="button" href="/acsta/?shared">{t('home.acstaLink')}</a>
            <a class="button" href="/tachie/?shared">{t('home.tachieLink')}</a>
            <a class="button" href="/cel/?shared">{t('home.celLink')}</a>
            <a class="button" href="/watercolor/?shared">{t('home.watercolorLink')}</a>
          {/if}
        </div>
        {#if !still}<p class="note">{t('home.shared.clipNote')}</p>{/if}
      {:else}
        <p id="shared-title" class="note">{t('home.shared.missing')}</p>
      {/if}
    </section>
  {/if}

  <ul class="tools">
    <li>
      <a href="/impact/">{t('home.impactLink')}</a>
      <p>{t('home.impactAbout')}</p>
    </li>
    <li>
      <a href="/riso/">{t('home.risoLink')}</a>
      <p>{t('home.risoAbout')}</p>
    </li>
    <li>
      <a href="/acsta/">{t('home.acstaLink')}</a>
      <p>{t('home.acstaAbout')}</p>
    </li>
    <li>
      <a href="/tachie/">{t('home.tachieLink')}</a>
      <p>{t('home.tachieAbout')}</p>
    </li>
    <li>
      <a href="/cel/">{t('home.celLink')}</a>
      <p>{t('home.celAbout')}</p>
    </li>
    <li>
      <a href="/watercolor/">{t('home.watercolorLink')}</a>
      <p>{t('home.watercolorAbout')}</p>
    </li>
  </ul>
  <LanguageSwitch />
</main>

<style>
  main { max-width: 40rem; padding: 3rem 1.5rem; display: grid; gap: 1.5rem; }
  h1 { font-size: 2.25rem; margin: 0; }
  .tagline { margin: -1rem 0 0; }

  .tools { list-style: none; margin: 0; padding: 0; display: grid; gap: 1rem; }
  .tools li { border-left: 4px solid var(--ink); padding-left: 0.9rem; }
  .tools a { font-size: 1.3rem; font-weight: 900; }
  .tools p { margin: 0.2rem 0 0; color: var(--muted); }

  .shared { border: 3px solid var(--ink); padding: 1rem; display: grid; gap: 0.75rem; justify-items: start; }
  .shared img { max-width: 100%; max-height: 16rem; border: 2px solid var(--ink); }
  h2 { margin: 0; font-size: 1.1rem; }
  .choices { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .button {
    font-weight: 700;
    padding: 0.55rem 1rem;
    border: 2px solid var(--ink);
    background: var(--ink);
    color: var(--paper);
    text-decoration: none;
  }
  .button:hover { background: var(--paper); color: var(--ink); }
  .note, .file-name { margin: 0; color: var(--muted); }
</style>
