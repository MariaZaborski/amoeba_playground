<script lang="ts">
  // The drawings of one expression: the base and, for the eyes and the mouth, what the artist drew of them. Tabs
  // switch between expressions.
  import { t } from '../../core/i18n';
  import { VARIANT_SLOTS, type Expression, type VariantSlot } from './drawings';
  import type { Slot } from './names';

  interface Props {
    expressions: Expression[];
    current: number;
    oncurrent: (index: number) => void;
    onname: (name: string) => void;
    onpick: (slot: Slot | 'expression') => void;
    onremove: (slot: VariantSlot | 'expression') => void;
    onlimit: (slot: VariantSlot) => void;
  }
  let { expressions, current, oncurrent, onname, onpick, onremove, onlimit }: Props = $props();

  const shown = $derived(expressions[current]);
  const SLOTS: Slot[] = ['base', ...VARIANT_SLOTS];

  /** Draws a small copy of a drawing: the whole figure, or the part a variant changes. */
  function thumbnail(canvas: HTMLCanvasElement, of: { picture: ImageBitmap; box: { x: number; y: number; width: number; height: number } }) {
    const draw = ({ picture, box }: typeof of) => {
      const g = canvas.getContext('2d')!;
      g.clearRect(0, 0, canvas.width, canvas.height);
      const k = Math.min(canvas.width / box.width, canvas.height / box.height);
      const [w, h] = [box.width * k, box.height * k];
      g.imageSmoothingQuality = 'high';
      g.drawImage(picture, box.x, box.y, box.width, box.height, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    };
    draw(of);
    return { update: draw };
  }

  function boxOf(e: Expression, slot: Slot) {
    const { x0, y0, x1, y1 } = e.bounds;
    const whole = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    const parts = slot === 'base' ? [] : (e.variants[slot]?.parts ?? []);
    if (!parts.length) return whole;
    const left = Math.min(...parts.map((p) => p.box[0]));
    const right = Math.max(...parts.map((p) => p.box[0] + p.box[2]));
    const top = Math.min(...parts.map((p) => p.box[1]));
    const bottom = Math.max(...parts.map((p) => p.box[1] + p.box[3]));
    const side = Math.max(right - left, bottom - top) * 1.3;
    return { x: (left + right - side) / 2, y: (top + bottom - side) / 2, width: side, height: side };
  }
</script>

<fieldset class="group drawings">
  <legend>{t('tachie.drawings')}</legend>
  <div class="tabs" role="group" aria-label={t('tachie.expressions')}>
    {#each expressions as e, i (e.id)}
      <button type="button" aria-pressed={i === current} onclick={() => oncurrent(i)}>{e.name || '…'}</button>
    {/each}
    <button type="button" onclick={() => onpick('expression')}>{t('tachie.addExpression')}</button>
  </div>
  <label>
    <span class="name">{t('tachie.label')}</span>
    <input type="text" maxlength="30" value={shown.name} onchange={(e) => onname(e.currentTarget.value)} />
  </label>

  <ul>
    {#each SLOTS as slot (slot)}
      {@const variant = slot === 'base' ? null : shown.variants[slot]}
      {@const picture = slot === 'base' ? shown.base : variant?.picture}
      <li>
        <button type="button" class="slot" class:empty={!picture} onclick={() => onpick(slot)} title={t(picture ? 'tachie.replace' : 'tachie.add')}>
          {#if picture}<canvas width="96" height="96" use:thumbnail={{ picture, box: boxOf(shown, slot) }}></canvas>{:else}<span aria-hidden="true">+</span>{/if}
          <span class="what">
            <strong>{t(`tachie.slot.${slot}`)}</strong>
            <span class="state">
              {#if variant && variant.parts.length === 0}{t('tachie.slot.same')}
              {:else if variant && variant.changed > 0.12}{t('tachie.slot.much').replace('{percent}', String(Math.round(variant.changed * 100)))}
              {:else if picture}{(slot === 'base' ? shown.file : variant!.file).name}
              {:else}{t(`tachie.slot.${slot}.why`)}{/if}
            </span>
          </span>
        </button>
        {#if variant}
          <div class="small">
            <button type="button" onclick={() => onlimit(slot as VariantSlot)}>{t('tachie.limit')}</button>
            <button type="button" onclick={() => onremove(slot as VariantSlot)}>{t('tachie.remove')}</button>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  <p class="note">{t('tachie.namesHint')}</p>
  {#if expressions.length > 1}
    <div class="row"><button type="button" onclick={() => onremove('expression')}>{t('tachie.removeExpression').replace('{name}', shown.name)}</button></div>
  {/if}
</fieldset>

<style>
  .tabs { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  input[type='text'] { font: inherit; width: 100%; padding: 0.3rem 0.4rem; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
  .slot { display: grid; grid-template-columns: 3rem minmax(0, 1fr); gap: 0.6rem; align-items: center; width: 100%; padding: 0.35rem !important; text-align: left; }
  .slot.empty { border-style: dashed !important; }
  .slot canvas, .slot > span:first-child { width: 3rem; height: 3rem; }
  .slot canvas { background: #dfe4e2; }
  .slot > span:first-child { display: grid; place-items: center; font-size: 1.6rem; }
  .what { display: grid; min-width: 0; }
  .state { font-weight: 400; font-size: 0.82rem; overflow: hidden; text-overflow: ellipsis; }
  .slot:not(.empty) .state { white-space: nowrap; }
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.3rem; }
  .small { display: grid; gap: 0.3rem; align-content: space-between; }
  .small button { font-size: 0.82rem; padding: 0.2rem 0.5rem !important; }
</style>
