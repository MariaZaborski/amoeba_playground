<script lang="ts">
  // Switching reloads the page, so the tool shows this only before a file is open.
  import { currentLang, JAPANESE_CHECKED, offerLanguages, switchLang, t, type Lang } from '.';

  const lang = currentLang();
</script>

{#if offerLanguages()}
  <div class="lang">
    <label>
      <span>{t('lang.label')}</span>
      <select value={lang} onchange={(e) => switchLang(e.currentTarget.value as Lang)}>
        <option value="en" lang="en">English</option>
        <option value="ja" lang="ja">日本語</option>
      </select>
    </label>
    {#if lang === 'ja' && !JAPANESE_CHECKED}<p class="draft">{t('lang.draft')}</p>{/if}
  </div>
{/if}

<style>
  .lang { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; font-size: 0.9rem; }
  label { display: flex; align-items: center; gap: 0.4rem; }
  select { font: inherit; }
  .draft { margin: 0; border-left: 4px solid var(--ink); padding-left: 0.5rem; }
</style>
