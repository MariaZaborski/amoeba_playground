<script lang="ts">
  // Switching reloads the page, so the tool shows this only before a file is open.
  import { currentLang, JAPANESE_CHECKED, switchLang, t, type Lang } from '.';

  const lang = currentLang();
</script>

<div class="lang">
  <div class="choice" role="group" aria-label={t('lang.label')}>
    {#each [['en', 'English'], ['ja', '日本語']] as [id, name] (id)}
      <button type="button" class:selected={lang === id} aria-pressed={lang === id} lang={id} onclick={() => lang !== id && switchLang(id as Lang)}>{name}</button>
    {/each}
  </div>
  {#if lang === 'ja' && !JAPANESE_CHECKED}<p class="draft">{t('lang.draft')}</p>{/if}
</div>

<style>
  .lang { display: flex; align-items: center; gap: 0.5rem 0.75rem; flex-wrap: wrap; font-size: 0.9rem; }
  .choice { display: flex; }
  .choice button { font: inherit; font-weight: 700; line-height: 1.2; padding: 0.35rem 0.7rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); cursor: pointer; }
  .choice button + button { border-left: 0; }
  .choice button.selected { background: var(--ink); color: var(--paper); }
  .draft { margin: 0; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
</style>
