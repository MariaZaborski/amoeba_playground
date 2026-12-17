import { expect, test } from 'vitest';
import { coverageSize, createRenderer, outputSize } from './renderer';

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
