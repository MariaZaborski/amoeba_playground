import en from './en.json';

const catalog: Record<string, string> = en;

/** Looks up interface text by key. Unknown keys come back unchanged, so a missing string is visible instead of blank. */
export function t(key: string): string {
  return catalog[key] ?? key;
}
