import { expect, test } from 'vitest';
import { changedRect, createHistory, readRect, undoKey, writeRect, type Step } from './history';

const step = (before: number, after: number): Step<number> => ({ kind: 'project', before, after });

test('undo and redo walk the steps in order', () => {
  const h = createHistory<number>();
  expect(h.canUndo).toBe(false);
  h.push(step(0, 1));
  h.push(step(1, 2));
  expect(h.undo()).toEqual(step(1, 2));
  expect(h.undo()).toEqual(step(0, 1));
  expect(h.undo()).toBeNull();
  expect(h.canRedo).toBe(true);
  expect(h.redo()).toEqual(step(0, 1));
  expect(h.redo()).toEqual(step(1, 2));
  expect(h.redo()).toBeNull();
});

test('a new step after an undo drops what could be redone', () => {
  const h = createHistory<number>();
  h.push(step(0, 1));
  h.undo();
  h.push(step(0, 5));
  expect(h.canRedo).toBe(false);
  expect(h.undo()).toEqual(step(0, 5));
});

test('past the limit the oldest step goes', () => {
  const h = createHistory<number>(2);
  h.push(step(0, 1));
  h.push(step(1, 2));
  h.push(step(2, 3));
  expect(h.undo()).toEqual(step(2, 3));
  expect(h.undo()).toEqual(step(1, 2));
  expect(h.undo()).toBeNull();
});

test('clear forgets everything', () => {
  const h = createHistory<number>();
  h.push(step(0, 1));
  h.undo();
  h.clear();
  expect(h.canUndo || h.canRedo).toBe(false);
});

test('changedRect finds the changed pixels, and read/write restore them', () => {
  const w = 4;
  const a = new Uint8Array(w * 3 * 4);
  const b = a.slice();
  b[(1 * w + 1) * 4] = 255; // (1, 1)
  b[(2 * w + 2) * 4 + 2] = 255; // (2, 2)
  const r = changedRect(a, b, w, 3)!;
  expect(r).toEqual({ x: 1, y: 1, width: 2, height: 2 });
  expect(changedRect(a, a, w, 3)).toBeNull();
  const before = readRect(a, w, r);
  writeRect(b, w, r, before);
  expect(b).toEqual(a);
});

test('Ctrl+Z undoes, Ctrl+Shift+Z and Ctrl+Y redo, text fields keep their own undo', () => {
  const k = (key: string, mods: Partial<KeyboardEvent> = {}, target: object | null = null) =>
    undoKey({ key, ctrlKey: true, metaKey: false, shiftKey: false, target: target as EventTarget | null, ...mods });
  expect(k('z')).toBe('undo');
  expect(k('Z', { shiftKey: true })).toBe('redo');
  expect(k('y')).toBe('redo');
  expect(k('z', { ctrlKey: false, metaKey: true })).toBe('undo');
  expect(k('z', { ctrlKey: false })).toBeNull();
  expect(k('z', {}, { tagName: 'INPUT', type: 'text' })).toBeNull();
  expect(k('z', {}, { tagName: 'TEXTAREA' })).toBeNull();
  expect(k('z', {}, { tagName: 'INPUT', type: 'range' })).toBe('undo');
});
