<script lang="ts">
  // The drawings in the order they play. One is held; several turn into an animation.
  import { t } from '../../core/i18n';
  import type { Drawing } from './drawings';
  import { MAX_DRAWINGS } from './project';

  interface Props {
    drawings: Drawing[];
    /** The one on screen. */
    current: number;
    onadd: () => void;
    onremove: (index: number) => void;
    /** Moves a drawing one place earlier. */
    onearlier: (index: number) => void;
  }
  let { drawings, current, onadd, onremove, onearlier }: Props = $props();

  function thumbnail(canvas: HTMLCanvasElement, image: ImageBitmap) {
    const k = Math.min(canvas.width / image.width, canvas.height / image.height);
    const [w, h] = [image.width * k, image.height * k];
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  }
</script>

<fieldset class="group">
  <legend>{t('cel.drawings')}</legend>
  <ol>
    {#each drawings as d, i (d.id)}
      <li class:current={drawings.length > 1 && i === current}>
        <canvas width="96" height="96" use:thumbnail={d.image}></canvas>
        <span class="file" title={d.name}>{d.name}</span>
        {#if drawings.length > 1}
          <button type="button" class="small" disabled={i === 0} aria-label={t('cel.earlier').replace('{name}', d.name)} title={t('cel.earlier').replace('{name}', d.name)} onclick={() => onearlier(i)}>↑</button>
          <button type="button" class="small" aria-label={t('cel.remove').replace('{name}', d.name)} title={t('cel.remove').replace('{name}', d.name)} onclick={() => onremove(i)}>×</button>
        {/if}
      </li>
    {/each}
  </ol>
  <div class="row"><button type="button" onclick={onadd} disabled={drawings.length >= MAX_DRAWINGS}>{t('cel.add')}</button></div>
  <p class="note">{t(drawings.length > 1 ? 'cel.drawingsNote' : 'cel.oneDrawingNote').replace('{n}', String(MAX_DRAWINGS))}</p>
  {#if drawings.some((d) => !d.clear)}<p class="note strong">{t('cel.opaque')}</p>{/if}
</fieldset>

<style>
  ol { list-style: none; margin: 0; padding: 0; display: grid; max-height: 15rem; overflow-y: auto; border: 2px solid var(--ink); }
  li { display: grid; grid-template-columns: 2.6rem minmax(0, 1fr) auto auto; gap: 0.4rem; align-items: center; padding: 0.2rem 0.3rem; }
  li + li { border-top: 1px dashed var(--ink); }
  li.current { background: #f4e3b2; }
  canvas { width: 2.6rem; height: 2.6rem; background: #dfe4e2; }
  .file { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.88rem; }
  .small { padding: 0.1rem 0.5rem !important; }
  .strong { color: var(--ink) !important; font-weight: 700; }
</style>
