// Turns the files an artist brings into expressions, and says in the artist's language what could not be used.
import { t } from '../../core/i18n';
import type { TachieClient } from '../../core/contract';
import { castPose, type Cast } from './export';
import { DrawingError, openBase, openVariant, type Expression, type VariantSlot } from './drawings';
import { labelsFor, readName, slotByPlace, sortFiles } from './names';

/** Above this share of changed pixels a drawing is another expression, not the same one with other eyes. */
const MOST_CHANGED = 0.12;

export interface Opened { expressions: Expression[]; notes: string[] }

export function problem(e: unknown, file: File, like: Expression | null): string {
  if (e instanceof DrawingError && e.reason === 'size' && e.found && like)
    return t('tachie.wrongSize')
      .replace('{name}', file.name)
      .replace('{found}', `${e.found.width} × ${e.found.height}`)
      .replace('{wanted}', `${like.natural.width} × ${like.natural.height}`);
  return t('tachie.unreadable').replace('{name}', file.name);
}

/** New expressions from files sorted by their names. `like` is the open character's first expression, or null for a new character. */
export async function openExpressions(client: TachieClient, files: File[], like: Expression | null, taken: string[]): Promise<Opened> {
  const { groups, left } = sortFiles(files);
  // One drawing alone is the base, whatever it is called.
  if (files.length === 1) groups.splice(0, groups.length, { base: files[0] });
  if (!groups[0].base) return { expressions: [], notes: [t('tachie.noBase')] };
  const names = labelsFor([...taken.slice(0, 1), ...groups.map((g) => g.base!.name)], t('tachie.usual')).slice(taken.length ? 1 : 0);
  const expressions: Expression[] = [];
  const notes = left.map((f) => t('tachie.leftOver').replace('{name}', f.name));
  for (const [i, { base, ...variants }] of groups.entries()) {
    const shape = like ?? expressions[0] ?? null;
    let expression: Expression;
    try {
      expression = await openBase(base!, names[i], shape);
    } catch (e) {
      notes.push(problem(e, base!, shape));
      continue;
    }
    for (const [slot, file] of Object.entries(variants) as [VariantSlot, File][]) {
      try {
        expression.variants[slot] = await openVariant(client, expression, file);
      } catch (e) {
        notes.push(problem(e, file, expression));
      }
    }
    expressions.push(expression);
  }
  return { expressions, notes };
}

/**
 * Where a single file dropped on an open character belongs: a slot when its name says so or when it changes only the
 * eyes or the mouth, `expression` when it is the same canvas with more changes, `character` when it is another drawing.
 */
export async function placeOf(client: TachieClient, cast: Cast, current: Expression, file: File): Promise<VariantSlot | 'expression' | 'character'> {
  const { slot } = readName(file.name);
  try {
    const { changed, parts } = await openVariant(client, current, file);
    if (slot && slot !== 'base') return slot;
    if (changed > MOST_CHANGED) return 'expression';
    return slotByPlace(parts, current.bounds.y0, castPose(cast).pose.shoulders) ?? 'expression';
  } catch (e) {
    return e instanceof DrawingError && e.reason === 'size' && !slot ? 'character' : (slot as VariantSlot | null) ?? 'character';
  }
}
