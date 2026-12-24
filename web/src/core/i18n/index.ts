import en from './en.json';
import ja from './ja.json';

export type Lang = 'en' | 'ja';

/**
 * Whether a fluent reader has checked ja.json (docs/decisions.md, 2026-12-24). Until then Japanese is there for
 * anyone who picks it and says it is a draft, but the browser's language alone does not turn it on.
 */
export const JAPANESE_CHECKED = false;

const STORAGE_KEY = 'amoeba-lang';
const catalogs: Record<Lang, Record<string, string>> = { en, ja };

/**
 * The language to show: `?lang=` first, then a choice saved on this device, then, once Japanese is checked, the
 * browser's preferred languages; English otherwise.
 */
export function chooseLang(search: string, saved: string | null, preferred: readonly string[], checked: boolean): Lang {
  const asked = new URLSearchParams(search).get('lang');
  if (asked === 'en' || asked === 'ja') return asked;
  if (saved === 'en' || saved === 'ja') return saved;
  if (!checked) return 'en';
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
