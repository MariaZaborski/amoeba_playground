// Undo and redo for the Impact Frames editor. Two kinds of step: the project (small, stored whole, before and
// after) and a brush stroke (only the rectangle of the paint layer it changed, before and after).

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Step<S> =
  | { kind: 'project'; before: S; after: S }
  | { kind: 'paint'; rect: Rect; before: Uint8Array; after: Uint8Array };

export interface History<S> {
  push(step: Step<S>): void;
  /** The step to take back, or null when there is none. */
  undo(): Step<S> | null;
  /** The step to apply again, or null when there is none. */
  redo(): Step<S> | null;
  clear(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export function createHistory<S>(limit = 100): History<S> {
  const done: Step<S>[] = [];
  const undone: Step<S>[] = [];
  return {
    push(step) {
      done.push(step);
      if (done.length > limit) done.shift();
      undone.length = 0;
    },
    undo() {
      const step = done.pop() ?? null;
      if (step) undone.push(step);
      return step;
    },
    redo() {
      const step = undone.pop() ?? null;
      if (step) done.push(step);
      return step;
    },
    clear() {
      done.length = 0;
      undone.length = 0;
    },
    get canUndo() {
      return done.length > 0;
    },
    get canRedo() {
      return undone.length > 0;
    },
  };
}

/** The smallest rectangle of RGBA pixels that differ between a and b (same size), or null if none do. */
export function changedRect(a: Uint8Array, b: Uint8Array, width: number, height: number): Rect | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2] || a[i + 3] !== b[i + 3]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/** Copies a rectangle out of an RGBA layer `width` pixels wide. */
export function readRect(rgba: Uint8Array, width: number, r: Rect): Uint8Array {
  const out = new Uint8Array(r.width * r.height * 4);
  for (let y = 0; y < r.height; y++) {
    const from = ((r.y + y) * width + r.x) * 4;
    out.set(rgba.subarray(from, from + r.width * 4), y * r.width * 4);
  }
  return out;
}

/** Writes a rectangle read by readRect back into the layer. */
export function writeRect(rgba: Uint8Array, width: number, r: Rect, data: Uint8Array): void {
  for (let y = 0; y < r.height; y++) {
    rgba.set(data.subarray(y * r.width * 4, (y + 1) * r.width * 4), ((r.y + y) * width + r.x) * 4);
  }
}

/** True when the key event should undo or redo rather than reach a text field. */
export function undoKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'target'>): 'undo' | 'redo' | null {
  if (!(e.ctrlKey || e.metaKey)) return null;
  const target = e.target as { tagName?: string; type?: string; isContentEditable?: boolean } | null;
  const tag = target?.tagName?.toLowerCase();
  if (target?.isContentEditable || tag === 'textarea') return null;
  if (tag === 'input' && ['text', 'number', 'search', 'email', 'url', 'password'].includes(target?.type ?? 'text')) return null;
  const key = e.key.toLowerCase();
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !e.shiftKey) return 'redo';
  return null;
}
