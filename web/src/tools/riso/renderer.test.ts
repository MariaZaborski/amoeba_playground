import { expect, test } from 'vitest';
import { cornerTear, coverageSize, createRenderer, outputSize, plateSampling } from './renderer';

test('a page on the table gets a margin of 5% of its long side', () => {
  expect(outputSize({ width: 1200, height: 900 }, 'table')).toEqual({ width: 1320, height: 1020, pad: 60 });
});

test('a cropped page has no margin', () => {
  expect(outputSize({ width: 1200, height: 900 }, 'crop')).toEqual({ width: 1200, height: 900, pad: 0 });
});

test('the output keeps even sides', () => {
  const { width, height } = outputSize({ width: 2, height: 2 }, 'grey');
  expect([width % 2, height % 2]).toEqual([0, 0]);
});

test('the coverage texture fits within 1024 on the long side', () => {
  expect(coverageSize(1920, 1080)).toEqual({ width: 1024, height: 576 });
});

test('the coverage texture of a thin picture is at least 1 texel wide', () => {
  const { width, height } = coverageSize(2, 8000);
  expect(width).toBeGreaterThanOrEqual(1);
  expect(height).toBe(1024);
});

test('a small picture keeps its size in the coverage texture', () => {
  expect(coverageSize(1, 1)).toEqual({ width: 1, height: 1 });
});

test('there is no renderer without WebGL2', () => {
  const canvas = { getContext: () => null, addEventListener: () => {} } as unknown as HTMLCanvasElement;
  expect(createRenderer(canvas)).toBeNull();
});

// A stand-in WebGL2 context whose shaders compile only while `state.compiles` is true.
function fakeCanvas(state: { compiles: boolean }) {
  const listeners: Record<string, (e: Event) => void> = {};
  const gl = new Proxy({}, {
    get: (_, name) =>
      name === 'getShaderParameter' || name === 'getProgramParameter' ? () => state.compiles : () => ({}),
  });
  const canvas = {
    getContext: () => gl,
    addEventListener: (type: string, cb: (e: Event) => void) => (listeners[type] = cb),
  } as unknown as HTMLCanvasElement;
  return { canvas, fire: (type: string) => listeners[type]({ preventDefault: () => {} } as Event) };
}

test('there is no renderer when its shaders do not compile', () => {
  const { canvas } = fakeCanvas({ compiles: false });
  expect(createRenderer(canvas)).toBeNull();
});

test('a restore whose shaders do not compile leaves the renderer lost', () => {
  const state = { compiles: true };
  const { canvas, fire } = fakeCanvas(state);
  const renderer = createRenderer(canvas)!;
  let restored = false;
  renderer.onRestored(() => (restored = true));
  fire('webglcontextlost');
  state.compiles = false;
  expect(() => fire('webglcontextrestored')).not.toThrow();
  expect(restored).toBe(false);
});

// plateSampling gives, for a point of the page (canvas pixels, y-up), the point of the plate drawn there. The tests
// say where a plate point lands, in the contract's terms: page pixels, y-down, about the page centre.
const PAGE = { width: 1200, height: 800 };
const CENTRE: [number, number] = [600, 400];
const yUp = ([x, y]: [number, number]): [number, number] => [x, PAGE.height - y];
const sampled = (m: number[], [x, y]: [number, number]): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** The plate point (y-down) drawn at a page point (y-down). */
const drawnAt = (plate: { offset: [number, number]; rotation: number; stretch: number }, scale: number, at: [number, number]) =>
  yUp(sampled(plateSampling({ ...plate, grainSeed: 0 }, scale, PAGE), yUp(at)));
const near = (a: number[], b: number[]) => a.forEach((v, k) => expect(v).toBeCloseTo(b[k], 9));

test('a plate with no drift is drawn where it is', () => {
  near(drawnAt({ offset: [0, 0], rotation: 0, stretch: 1 }, 1, [100, 50]), [100, 50]);
});

test('an offset moves the ink right and down by reference pixels times the scale', () => {
  near(drawnAt({ offset: [10, 5], rotation: 0, stretch: 1 }, 2, [120, 60]), [100, 50]);
});

test('a positive rotation turns the plate clockwise on the page, about its centre', () => {
  // A point right of the centre moves down: clockwise as seen, with y down.
  const a = 0.1;
  near(drawnAt({ offset: [0, 0], rotation: a, stretch: 1 }, 1, [600 + 100 * Math.cos(a), 400 + 100 * Math.sin(a)]), [700, 400]);
});

test('a stretch above 1 makes the plate larger, about the page centre', () => {
  near(drawnAt({ offset: [0, 0], rotation: 0, stretch: 1.5 }, 1, [600 + 150, 400 - 30]), [700, 380]);
  near(drawnAt({ offset: [0, 0], rotation: 0, stretch: 1.5 }, 1, CENTRE), CENTRE);
});

test('the offset is added after the turn and the stretch', () => {
  const a = Math.PI / 2;
  // [700, 400] turns to [600, 500], stretches to [600, 550], then moves by [10, 0].
  near(drawnAt({ offset: [10, 0], rotation: a, stretch: 1.5 }, 1, [610, 550]), [700, 400]);
});

// The shader cuts the page where |q - point|₁ - size + noise (0..4) is below the distance to the straight edge, and
// draws a tear rim where size - |q - point|₁ + 4 is above 0. Page points are canvas pixels, y-up.
const pagePoints = (w: number, h: number) => [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2], [3, 2]] as [number, number][];

test('a page with no torn corner is cut nowhere by the corner, and has no tear rim there', () => {
  const [w, h] = [800, 600];
  const { point, size } = cornerTear(null, w, h);
  for (const [x, y] of pagePoints(w, h)) {
    const d = Math.abs(x - point[0]) + Math.abs(y - point[1]);
    const edge = Math.min(x, w - x, y, h - y);
    expect(d - size).toBeGreaterThan(edge + 4);
    expect(size - d + 4).toBeLessThanOrEqual(0);
  }
});

test('a torn corner is cut at its corner, sized from the short side', () => {
  expect(cornerTear({ corner: 3, size: 0.1 }, 800, 600)).toEqual({ point: [0, 0], size: 60 });
  expect(cornerTear({ corner: 0, size: 0.1 }, 800, 600)).toEqual({ point: [0, 600], size: 60 });
});
