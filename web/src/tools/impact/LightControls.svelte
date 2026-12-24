<script lang="ts">
  import { t } from '../../core/i18n';
  import type { Look } from './look';

  let { look = $bindable(), disabled = false, onchange, onapplyall }: {
    look: Look;
    disabled?: boolean;
    onchange: () => void;
    onapplyall?: () => void;
  } = $props();
</script>

<fieldset class="group" {disabled}>
  <legend>{t('impact.section.light')}</legend>

  <div class="choice" role="radiogroup" aria-label={t('impact.emission')}>
    <span class="label">{t('impact.emission')}</span>
    <label class="inline"><input type="radio" value="all" bind:group={look.emission} onchange={onchange} /> {t('impact.emission.all')}</label>
    <label class="inline"><input type="radio" value="cone" bind:group={look.emission} onchange={onchange} /> {t('impact.emission.cone')}</label>
  </div>

  {#if look.emission === 'cone' || look.lines === 'speed'}
    <label>
      <span>{t('impact.direction')} <span class="value">{Math.round(look.direction)}°</span></span>
      <input type="range" min="0" max="359" step="1" bind:value={look.direction} oninput={onchange} />
    </label>
  {/if}
  {#if look.emission === 'cone'}
    <label>
      <span>{t('impact.spread')} <span class="value">{Math.round(look.spread)}°</span></span>
      <input type="range" min="10" max="360" step="1" bind:value={look.spread} oninput={onchange} />
    </label>
  {/if}

  <label>
    <span>{t('impact.rim')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.rim} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.reach')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.reach} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.shade')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.shade} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.glow')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.glow} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.smear')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.smear} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.lineDetail')}</span>
    <input type="range" min="0" max="1" step="0.01" bind:value={look.lineDetail} oninput={onchange} />
  </label>
  <label>
    <span>{t('impact.lines')}</span>
    <select bind:value={look.lines} onchange={onchange}>
      <option value="spikes">{t('impact.lines.spikes')}</option>
      <option value="rays">{t('impact.lines.rays')}</option>
      <option value="speed">{t('impact.lines.speed')}</option>
      <option value="none">{t('impact.lines.none')}</option>
    </select>
  </label>
  {#if look.lines !== 'none'}
    <label>
      <span>{t('impact.lineLength')}</span>
      <input type="range" min="0" max="1" step="0.01" bind:value={look.lineLength} oninput={onchange} />
    </label>
  {/if}
  <label class="inline">
    <input type="checkbox" bind:checked={look.castShadows} onchange={onchange} />
    {t('impact.castShadows')}
  </label>
  <div class="tones">
    <span class="label">{t('impact.tones')}</span>
    <label class="inline"><input type="color" bind:value={look.dark} oninput={onchange} /> {t('impact.toneDark')}</label>
    <label class="inline"><input type="color" bind:value={look.light} oninput={onchange} /> {t('impact.toneLight')}</label>
  </div>
  {#if onapplyall}
    <button type="button" class="small" onclick={onapplyall}>{t('impact.lookToAll')}</button>
  {/if}
</fieldset>
