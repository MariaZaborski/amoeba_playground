<script lang="ts">
  import { t } from '../core/i18n';
  import LanguageSwitch from '../core/i18n/LanguageSwitch.svelte';
</script>

<main>
  <h1>{t('home.title')}</h1>
  <p>{t('home.tagline')}</p>
  <p><a href="/impact/">{t('home.impactLink')}</a></p>
  <LanguageSwitch />
</main>

<style>
  main { max-width: 40rem; padding: 3rem 1.5rem; }
  h1 { font-size: 2.25rem; margin: 0 0 0.5rem; }
</style>
