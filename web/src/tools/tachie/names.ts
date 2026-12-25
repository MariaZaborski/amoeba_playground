// Which drawing a file is, from its name: artists name 差分 by what changes in them. A name says at most one drawing;
// what is left of it, without the words for eyes and mouths, says which expression the drawing belongs to.

/** The drawings an expression is made of. */
export type Slot = 'base' | 'closed' | 'halfClosed' | 'open' | 'halfOpen';

const WORDS: [Slot, RegExp][] = [
  ['halfClosed', /半目|半眼|薄目|目半(開き?|閉じ?)|half[ _-]?(closed|eyes?|blink)|eyes?[ _-]?half/i],
  ['halfOpen', /口半(開き?|開)?|半開き?口|口[小中]|half[ _-]?(open|mouth)|mouth[ _-]?half/i],
  ['closed', /目[をパぱ]?(閉じ?|とじ|瞑り?|つぶり|つむり|パチ|ぱち)|閉[じ]?目|閉眼|瞑目|まばたき|瞬き|eyes?[ _-]?closed?|closed?[ _-]?eyes?|blink/i],
  ['open', /口[をパぱ]?(開け|開き|開|あけ|パク|ぱく|大)|開口|喋り?|しゃべり?|発言|mouth[ _-]?open|open[ _-]?mouth|talk(ing)?/i],
];
/** Words that only say the drawing is the usual one. */
const PLAIN = /通常|普通|基本|デフォルト|目開け?|口閉じ?|default|normal|base|neutral/gi;
const LAST_RESORT: [Slot, RegExp][] = [['closed', /閉じ|閉|closed?/i], ['open', /開け|開|open/i]];

export interface Named { slot: Slot | null; rest: string }

/** `slot` is null when nothing in the name says it. */
export function readName(fileName: string): Named {
  const name = fileName.normalize('NFKC').replace(/\.[^.]*$/, '').replace(PLAIN, '');
  const tidy = (s: string) => s.replace(/[ _\-.()[\]【】]+/g, ' ').trim().toLowerCase();
  for (const [slot, words] of [...WORDS, ...LAST_RESORT]) if (words.test(name)) return { slot, rest: tidy(name.replace(words, ' ')) };
  return { slot: null, rest: tidy(name) };
}

/**
 * Sorts files opened together into expressions: the files that say no drawing are bases, and every other file goes
 * with the base whose name shares the most with its own. Files that find no place are left over: a second drawing for
 * the same slot, or a variant that came without any base.
 */
export function sortFiles<F extends { name: string }>(files: F[]): { groups: Partial<Record<Slot, F>>[]; left: F[] } {
  const named = files.map((file) => ({ file, ...readName(file.name) }));
  // The usual face comes first, when a name says which it is.
  const plain = (n: { file: F }) => (n.file.name.normalize('NFKC').match(PLAIN) ? 0 : 1);
  const bases = named.filter((n) => n.slot === null).sort((a, b) => plain(a) - plain(b));
  const groups: Partial<Record<Slot, F>>[] = bases.map(({ file }) => ({ base: file }));
  if (!groups.length) groups.push({});
  const left: F[] = [];
  for (const { file, slot, rest } of named) {
    if (slot === null) continue;
    const shared = bases.map((b) => (b.rest === rest ? 1000 : common(b.rest, rest)));
    const at = shared.length ? shared.indexOf(Math.max(...shared)) : 0;
    if (groups[at][slot]) left.push(file);
    else groups[at][slot] = file;
  }
  return { groups, left };
}

/** How many characters two names share from their start. */
function common(a: string, b: string): number {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n;
}

/**
 * What a drawing without a telling name changes, by where it differs from the base: only the eyes, only the mouth, or
 * null for both or neither. `chin` is a guess of the row where the head ends.
 */
export function slotByPlace(parts: { box: [number, number, number, number] }[], top: number, chin: number): 'closed' | 'open' | null {
  const low = parts.filter(({ box: [, y, , h] }) => (y + h / 2 - top) / (chin - top) > 0.76);
  if (!parts.length || (low.length && low.length < parts.length)) return null;
  return low.length ? 'open' : 'closed';
}

/**
 * The labels of expressions, from the names of their bases: the first is the usual one, the others keep the words that
 * the first does not have.
 */
export function labelsFor(fileNames: string[], usual: string): string[] {
  const words = (name: string) => name.normalize('NFKC').replace(/\.[^.]*$/, '').split(/[ _\-.()[\]【】]+/).filter(Boolean);
  const first = new Set(words(fileNames[0] ?? ''));
  return fileNames.map((name, i) => (i === 0 ? usual : words(name).filter((w) => !first.has(w)).join('') || words(name).join('')));
}
