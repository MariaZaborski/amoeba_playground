<script lang="ts">
  // Shown over the preview while a tool still has its demo open: what this is, and the way to one's own picture.
  import { t } from './i18n';

  let { open, formats, button = t('demo.open'), disabled = false }: { open: () => void; formats: string; button?: string; disabled?: boolean } = $props();
</script>

<div class="demo-strip">
  <button type="button" class="primary" {disabled} onclick={open}>{button}</button>
  <p><strong>{t('demo.title')}</strong> {t('demo.drop')} <span>{formats}</span></p>
</div>

<style>
  .demo-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    padding: 0.7rem clamp(0.75rem, 2vw, 1.5rem);
    border-bottom: 3px solid var(--ink);
    background: #ffe14d;
    color: var(--ink);
  }
  .demo-strip button.primary { font: inherit; font-size: 1.1rem; font-weight: 900; padding: 0.65rem 1.3rem; border: 2px solid var(--ink); background: var(--ink); color: #fff; cursor: pointer; }
  .demo-strip button.primary:hover:not(:disabled) { background: #fff; color: var(--ink); }
  p { margin: 0; flex: 1 1 16rem; font-size: 0.92rem; }
</style>
