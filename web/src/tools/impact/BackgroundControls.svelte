<script lang="ts">
  // What goes behind a transparent character: nothing, a colour, a gradient or an image of the user's. Shown only for
  // stills with transparency; the lines then pass behind the character.
  import { t } from '../../core/i18n';
  import type { BackgroundKind, BackgroundSettings, GradientShape } from './background';

  let { background = $bindable(), imageName, disabled = false, onpickimage }: {
    background: BackgroundSettings;
    /** The loaded background image's file name, or null before one is chosen. */
    imageName: string | null;
    disabled?: boolean;
    onpickimage: (file: File) => void;
  } = $props();

  const kinds: BackgroundKind[] = ['none', 'color', 'gradient', 'image'];
  const shapes: GradientShape[] = ['radial', 'vertical', 'horizontal'];
  let picker: HTMLInputElement;
</script>

<fieldset class="group" {disabled}>
  <legend>{t('impact.section.background')}</legend>

  <div class="choice" role="radiogroup" aria-label={t('impact.section.background')}>
    {#each kinds as k (k)}
      <label class="inline"><input type="radio" value={k} bind:group={background.kind} /> {t(`impact.background.${k}`)}</label>
    {/each}
  </div>

  {#if background.kind === 'color'}
    <label class="inline"><input type="color" bind:value={background.color} /> {t('impact.backgroundColor')}</label>
  {:else if background.kind === 'gradient'}
    <div class="row">
      <label class="inline"><input type="color" bind:value={background.from} /> {t('impact.gradientFrom')}</label>
      <label class="inline"><input type="color" bind:value={background.to} /> {t('impact.gradientTo')}</label>
    </div>
    <label>
      <span>{t('impact.gradientShape')}</span>
      <select bind:value={background.shape}>
        {#each shapes as sh (sh)}<option value={sh}>{t(`impact.gradientShape.${sh}`)}</option>{/each}
      </select>
    </label>
  {:else if background.kind === 'image'}
    <div class="row">
      <button type="button" class="small" onclick={() => picker.click()}>{t(imageName ? 'impact.backgroundReplace' : 'impact.backgroundPick')}</button>
      {#if imageName}<span class="hint">{imageName}</span>{/if}
    </div>
  {/if}

  {#if background.kind !== 'none'}
    <p class="hint">{t('impact.backgroundHint')}</p>
  {/if}

  <input
    bind:this={picker}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    hidden
    onchange={(e) => {
      const file = (e.currentTarget as HTMLInputElement).files?.[0];
      if (file) onpickimage(file);
      (e.currentTarget as HTMLInputElement).value = '';
    }}
  />
</fieldset>
