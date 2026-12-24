// Print kit settings, remembered on this device: what a shop asks for stays the same from one drawing to the next.

type Checks<T> = { [K in keyof T]: (v: unknown) => boolean };

/** The saved settings under `key`, field by field: one that is missing or fails its check keeps its default. */
export function readSettings<T extends object>(saved: string | null, defaults: T, checks: Checks<T>): T {
  let found: unknown;
  try {
    found = JSON.parse(saved ?? '');
  } catch {
    return defaults;
  }
  if (found === null || typeof found !== 'object') return defaults;
  const settings = { ...defaults };
  for (const key of Object.keys(checks) as (keyof T)[]) {
    const value = (found as T)[key];
    if (checks[key](value)) settings[key] = value;
  }
  return settings;
}

export function loadSettings<T extends object>(key: string, defaults: T, checks: Checks<T>): T {
  try {
    return readSettings(localStorage.getItem(key), defaults, checks);
  } catch {
    return defaults; // storage blocked
  }
}

export function saveSettings(key: string, settings: object): void {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    // not remembered; the kit works all the same
  }
}

export const isBoolean = (v: unknown) => typeof v === 'boolean';
export const oneOf = (values: readonly unknown[]) => (v: unknown) => values.includes(v);
export const numberIn = (lo: number, hi: number) => (v: unknown) => typeof v === 'number' && v >= lo && v <= hi;
export const someOf = (values: readonly unknown[]) => (v: unknown) => Array.isArray(v) && v.every((x) => values.includes(x));

/** Whether `settings` has every value of a profile. Lists compare as sets. */
export function matches<T extends object>(settings: T, profile: Partial<T>): boolean {
  const plain = (v: unknown) => JSON.stringify(Array.isArray(v) ? [...v].sort() : v);
  return (Object.keys(profile) as (keyof T)[]).every((key) => plain(settings[key]) === plain(profile[key]));
}

/** A file's name without its ending. */
export const nameOf = (file: File) => file.name.replace(/\.[^.]+$/, '');
