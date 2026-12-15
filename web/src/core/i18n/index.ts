import en from './en.json';
import ja from './ja.json';

export type Lang = 'en' | 'ja';

/**
 * Japanese is offered to users only once a fluent reader has checked ja.json (docs/decisions.md, 2026-12-03). Until
 * then it opens only with `?lang=ja` in the address, for the reader, and says it is a draft.
 */
export const JAPANESE_CHECKED = false;

const STORAGE_KEY = 'amoeba-lang';
const catalogs: Record<Lang, Record<string, string>> = { en, ja };

/**
 * The language to show: `?lang=` first, then a choice saved on this device, then, once Japanese is checked, the
 * browser's preferred languages; English otherwise. Unchecked Japanese needs `?lang=ja`.
 */
export function chooseLang(search: string, saved: string | null, preferred: readonly string[], checked: boolean): Lang {
  const asked = new URLSearchParams(search).get('lang');
  if (asked === 'en' || asked === 'ja') return asked;
  if (!checked) return 'en';
  if (saved === 'en' || saved === 'ja') return saved;
  return preferred.find((l) => /^(en|ja)\b/i.test(l))?.slice(0, 2).toLowerCase() === 'ja' ? 'ja' : 'en';
}

function startLang(): Lang {
  if (typeof window === 'undefined') return 'en';
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage blocked: the browser's languages decide
  }
  const lang = chooseLang(location.search, saved, navigator.languages ?? [], JAPANESE_CHECKED);
  document.documentElement.lang = lang;
  return lang;
}

const lang = startLang();

/** The language the page shows. */
export function currentLang(): Lang {
  return lang;
}

/** Whether to show the language switch: when Japanese is checked, or for the reader looking at the draft. */
export function offerLanguages(): boolean {
  return JAPANESE_CHECKED || lang === 'ja';
}

/** Saves the choice on this device and reloads the page in that language. */
export function switchLang(next: Lang): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // not saved; the address still carries it
  }
  const url = new URL(location.href);
  url.searchParams.set('lang', next);
  location.assign(url.href);
}

/**
 * Looks up interface text by key, in the page's language. A key missing there falls back to English; an unknown key
 * comes back unchanged, so a missing string is visible instead of blank.
 */
export function t(key: string): string {
  return catalogs[lang][key] ?? en[key as keyof typeof en] ?? key;
}
