// Undo for a painting. A setting is stored before and after; a stroke stores the whole painting (`kept`), which is
// heavy, so only the latest strokes are kept. The painting goes on flowing after a stroke, so what redo brings back is
// taken when undo is used.

export type Entry<S, K> = { kind: 'settings'; before: S; after: S } | { kind: 'stroke'; kept: K };

export interface Undo<S, K> {
  /** True when an older stroke had to go to make room. */
  push(entry: Entry<S, K>): boolean;
  /** The entry to take back. For a stroke, `now` gives the painting as it is; the caller restores `kept` and releases it. */
  undo(now: () => K): Entry<S, K> | null;
  redo(now: () => K): Entry<S, K> | null;
  /** Drops what redo would bring back. */
  dropRedo(): void;
  clear(): void;
  /** As clear, for strokes that no longer exist. */
  forget(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export const MOST_STROKES = 20;

/** How many strokes fit in a memory budget: at least one, at most 20. */
export const strokesWithin = (budget: number, bytes: number): number => Math.max(1, Math.min(MOST_STROKES, Math.floor(budget / bytes)));

export function createUndo<S, K>(strokes: number, release: (kept: K) => void): Undo<S, K> {
  let done: Entry<S, K>[] = [];
  let undone: Entry<S, K>[] = [];
  const free = (entries: Entry<S, K>[]) => entries.forEach((e) => e.kind === 'stroke' && release(e.kept));
  const move = (from: Entry<S, K>[], to: Entry<S, K>[], now: () => K) => {
    const entry = from.pop();
    if (!entry) return null;
    to.push(entry.kind === 'stroke' ? { kind: 'stroke', kept: now() } : entry);
    return entry;
  };
  return {
    push(entry) {
      this.dropRedo();
      done.push(entry);
      if (done.filter((e) => e.kind === 'stroke').length <= strokes) return false;
      const oldest = done.findIndex((e) => e.kind === 'stroke');
      free(done.splice(0, oldest + 1)); // the settings before it cannot be reached without it
      return true;
    },
    undo: (now) => move(done, undone, now),
    redo: (now) => move(undone, done, now),
    dropRedo() {
      free(undone);
      undone = [];
    },
    clear() {
      free([...done, ...undone]);
      done = [];
      undone = [];
    },
    forget() {
      done = [];
      undone = [];
    },
    get canUndo() {
      return done.length > 0;
    },
    get canRedo() {
      return undone.length > 0;
    },
  };
}
