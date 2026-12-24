<script lang="ts">
  import { t } from '../../core/i18n';
  import type { MaskSettings } from './mask';
  import type { Brush } from './paint';

  let {
    mask = $bindable(),
    tool = $bindable(),
    brushSize = $bindable(),
    showMask = $bindable(),
    disabled = false,
    onmaskchange,
    onclearpaint,
    onshowchange,
  }: {
    mask: MaskSettings;
    tool: 'point' | Brush;
    brushSize: number;
    showMask: boolean;
    disabled?: boolean;
    onmaskchange: () => void;
    onclearpaint: () => void;
    onshowchange: () => void;
  } = $props();

  const tools: ('point' | Brush)[] = ['point', 'add', 'remove', 'protect', 'erase'];
</script>

<fieldset class="group" {disabled}>
  <legend>{t('impact.section.mask')}</legend>

  <label>
    <span>{t('impact.maskSource')}</span>
    <select bind:value={mask.source} onchange={onmaskchange}>
      <option value="auto">{t('impact.mask.auto')}</option>
      <option value="background">{t('impact.mask.background')}</option>
      <option value="luma">{t('impact.mask.luma')}</option>
      <option value="alpha">{t('impact.mask.alpha')}</option>
      <option value="all">{t('impact.mask.all')}</option>
    </select>
  </label>

  {#if mask.source === 'background' || mask.source === 'auto'}
    <label>
      <span>{t('impact.tolerance')}</span>
      <input type="range" min="0" max="0.6" step="0.01" bind:value={mask.tolerance} onchange={onmaskchange} />
    </label>
    <label>
      <span>{t('impact.closeGaps')} <span class="value">{mask.closeGaps}</span></span>
      <input type="range" min="0" max="8" step="1" bind:value={mask.closeGaps} onchange={onmaskchange} />
    </label>
  {:else if mask.source === 'luma'}
    <label>
      <span>{t('impact.lumaThreshold')}</span>
      <input type="range" min="0" max="1" step="0.01" bind:value={mask.luma} onchange={onmaskchange} />
    </label>
    <label class="inline">
      <input type="checkbox" bind:checked={mask.lumaInvert} onchange={onmaskchange} />
      {t('impact.lumaInvert')}
    </label>
  {/if}

  <div class="choice" role="radiogroup" aria-label={t('impact.tool')}>
    <span class="label">{t('impact.tool')}</span>
    {#each tools as id (id)}
      <label class="inline"><input type="radio" value={id} bind:group={tool} /> {t(`impact.tool.${id}`)}</label>
    {/each}
  </div>

  {#if tool !== 'point'}
    <label>
      <span>{t('impact.brushSize')}</span>
      <input type="range" min="0.005" max="0.15" step="0.005" bind:value={brushSize} />
    </label>
  {/if}

  <div class="row">
    <label class="inline">
      <input type="checkbox" bind:checked={showMask} onchange={onshowchange} />
      {t('impact.showMask')}
    </label>
    <button type="button" class="small" onclick={onclearpaint}>{t('impact.clearPaint')}</button>
  </div>
</fieldset>
