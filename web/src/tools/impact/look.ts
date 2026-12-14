// How one impact looks: where its light goes and what shape it takes. These are fixed per impact; what changes
// from frame to frame (which frames are light or shadow, how strong the lines and the smear are) comes from the
// timeline.

import type { LinesParams } from '../../core/contract';

export type Emission = 'all' | 'cone';
export type LineShape = 'spikes' | 'rays' | 'speed' | 'none';

export interface Look {
  /** all: light leaves the point in every direction; cone: only within `spread` degrees around `direction`. */
  emission: Emission;
  /** Degrees on screen: 0 points right, 90 down. Also the way speed lines run: they trail behind, opposite it. */
  direction: number;
  /** Full width of the cone in degrees. */
  spread: number;
  /** 0..1: how deep the light reaches into the subject from the edges that face it. */
  rim: number;
  /** 0..1: how far from the point the light travels. */
  reach: number;
  /** 0..1: size of the white burst at the point. */
  glow: number;
  /** 0..1: how far shadow reaches in from the subject's outline in shadow frames; 1 fills the subject. */
  shade: number;
  /** Background behind the subject goes dark in shadow frames. */
  castShadows: boolean;
  /** 0..1: pixels darker than this keep their line art in light and shadow frames; 0 drops all lines. */
  lineDetail: number;
  /** spikes: a burst at the point; rays: focus lines; speed: streaks trailing behind the subject. */
  lines: LineShape;
  /** 0..1: how far the lines reach from the point. */
  lineLength: number;
  /** 0..1: longest smear streak, as a share of the picture. */
  smear: number;
  /** The two tones of light and shadow frames, as #rrggbb. */
  dark: string;
  light: string;
}

export const DEFAULT_LOOK: Look = {
  emission: 'all',
  direction: 0,
  spread: 120,
  rim: 0.15,
  reach: 1,
  glow: 0.1,
  shade: 0.25,
  castShadows: false,
  lineDetail: 0.4,
  lines: 'spikes',
  lineLength: 0.15,
  smear: 0.15,
  dark: '#000000',
  light: '#ffffff',
};

/** Whether a frame draws any lines; the same test the shader makes before drawing them. */
export function drawsLines(lines: LinesParams, look: Look): boolean {
  return lines.kind !== 'none' && lines.amount > 0 && look.lines !== 'none';
}

export const LINE_SHAPE_CODE: Record<LineShape, number> = { none: 0, rays: 1, spikes: 2, speed: 3 };

/** #rrggbb to 0..1 channels; black for anything else. */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

/** The shader's units: everything in picture heights. */
export function lookUniforms(look: Look) {
  const rad = (look.direction * Math.PI) / 180;
  return {
    cone: look.emission === 'cone' ? 1 : 0,
    direction: [Math.cos(rad), Math.sin(rad)] as [number, number],
    halfSpreadCos: Math.cos(((Math.min(360, Math.max(1, look.spread)) / 2) * Math.PI) / 180),
    rim: 0.004 + look.rim * 0.1,
    reach: 0.08 + look.reach * 1.6,
    glow: look.glow * 0.14,
    shade: look.shade >= 1 ? 1 : 0.006 + look.shade * 0.1,
    castShadows: look.castShadows ? 1 : 0,
    lineDetail: look.lineDetail,
    lines: LINE_SHAPE_CODE[look.lines],
    lineLength: 0.05 + look.lineLength * 0.95,
    smear: look.smear * 0.6,
    dark: hexToRgb(look.dark),
    light: hexToRgb(look.light),
  };
}
