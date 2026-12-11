// Every preset in contract/presets, sorted by file name, as the Haskell golden command reads them.
import type { Preset } from './contract';

const files = import.meta.glob('../../../contract/presets/*.json', { eager: true, import: 'default' });

export const PRESETS: Preset[] = Object.keys(files)
  .sort()
  .map((path) => files[path] as Preset);
