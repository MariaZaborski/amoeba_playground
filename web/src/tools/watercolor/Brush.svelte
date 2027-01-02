<script lang="ts">
  // What the hand holds: brush, clear water, towel or dryer, and how large, wet and full the brush is.
  import type { WatercolorProject } from '../../core/contract';
  import { t } from '../../core/i18n';
  import { BRUSH_RANGE } from './project';
  import type { Tool } from './strokes';

  interface Props {
    project: WatercolorProject;
    tool: Tool;
    /** The sheet's shorter side in pixels. */
    shorter: number;
    drying: boolean;
    onchange: (p: WatercolorProject) => void;
    onchoose: (tool: Tool) => void;
    ondry: (on: boolean) => void;
  }
  let { project, tool, shorter, drying, onchange, onchoose, ondry }: Props = $props();

  const TOOLS: Tool[] = ['brush', 'water', 'towel'];
  /** The size slider moves evenly in feel: twice as far to the right, four times as wide. */
  const FEEL = BRUSH_RANGE.map((r) => Math.round(1000 * Math.sqrt(r)) / 1000) as [number, number];
  const percent = (v: number) => `${Math.round(100 * v)}%`;
  const isPress = (e: KeyboardEvent) => e.key === ' ' || e.key === 'Enter';
</script>

<div class="tools" role="group" aria-label={t('watercolor.tools')}>
  {#each TOOLS as name (name)}
    <button type="button" aria-pressed={tool === name} onclick={() => onchoose(name)}>{t(`watercolor.tool.${name}`)}</button>
  {/each}
  <button
    type="button"
    aria-pressed={drying}
    title={t('watercolor.dryerHint')}
    onpointerdown={() => ondry(true)}
    onpointerup={() => ondry(false)}
    onpointerleave={() => ondry(false)}
    onpointercancel={() => ondry(false)}
    onkeydown={(e) => isPress(e) && ondry(true)}
    onkeyup={(e) => isPress(e) && ondry(false)}
    onblur={() => ondry(false)}
    oncontextmenu={(e) => e.preventDefault()}>{t('watercolor.tool.dryer')}</button>
</div>

{#snippet slider(name: string, value: string, min: number, max: number, at: number, set: (v: number) => void, off = false)}
  <label>
    <span class="name">{name} <span class="value">{value}</span></span>
    <input type="range" {min} {max} step="0.001" value={at} disabled={off} oninput={(e) => set(Number(e.currentTarget.value))} />
  </label>
{/snippet}

<div class="sliders">
  {@render slider(t('watercolor.brush'), `${Math.round(2 * project.brush * shorter)} px`, FEEL[0], FEEL[1], Math.sqrt(project.brush), (v) => onchange({ ...project, brush: Math.min(BRUSH_RANGE[1], Math.max(BRUSH_RANGE[0], Math.round(v * v * 1e4) / 1e4)) }))}
  {@render slider(t('watercolor.wetness'), percent(project.water), 0, 1, project.water, (water) => onchange({ ...project, water }), tool === 'towel')}
  {@render slider(t('watercolor.load'), percent(project.pigment), 0, 1, project.pigment, (pigment) => onchange({ ...project, pigment }), tool !== 'brush')}
</div>

<style>
  .tools { display: grid; grid-template-columns: repeat(4, 1fr); grid-column: 1 / -1; }
  .tools button { min-height: 2.75rem; padding: 0.3rem 0.2rem; font-size: 0.9rem; word-break: keep-all; touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  .tools button + button { border-left: 0; }
  .sliders { display: grid; align-content: space-between; gap: 0.45rem; min-width: 0; }
  label { display: grid; gap: 0.15rem; min-width: 0; }
  .name { font-size: 0.85rem; line-height: 1.2; }
</style>
