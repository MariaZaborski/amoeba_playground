// Riso inks and papers offered by the tool. Ink colours approximate common riso inks on screen; printed ink looks
// different, and the names are shown through riso.ink.<id> and riso.paper.<id>.

export type InkId =
  | 'fluorescent-pink' | 'blue' | 'yellow' | 'black' | 'teal' | 'bright-red' | 'orange' | 'green'
  | 'purple' | 'federal-blue' | 'aqua' | 'medium-blue' | 'fluorescent-orange' | 'burgundy' | 'sunflower' | 'light-gray';

export const INKS: { id: InkId; hex: string }[] = [
  { id: 'fluorescent-pink', hex: '#ff48b0' },
  { id: 'blue', hex: '#0078bf' },
  { id: 'yellow', hex: '#ffe800' },
  { id: 'black', hex: '#000000' },
  { id: 'teal', hex: '#00838a' },
  { id: 'bright-red', hex: '#f15060' },
  { id: 'orange', hex: '#ff6c2f' },
  { id: 'green', hex: '#00a95c' },
  { id: 'purple', hex: '#765ba7' },
  { id: 'federal-blue', hex: '#3d5588' },
  { id: 'aqua', hex: '#5ec8e5' },
  { id: 'medium-blue', hex: '#3255a4' },
  { id: 'fluorescent-orange', hex: '#ff7477' },
  { id: 'burgundy', hex: '#914e72' },
  { id: 'sunflower', hex: '#ffb511' },
  { id: 'light-gray', hex: '#88898a' },
];

export type PaperId = 'white' | 'natural' | 'recycled' | 'newsprint' | 'pink' | 'sky' | 'kraft';

export const PAPERS: { id: PaperId; hex: string }[] = [
  { id: 'white', hex: '#ffffff' },
  { id: 'natural', hex: '#f4efe1' },
  { id: 'recycled', hex: '#dedbd3' },
  { id: 'newsprint', hex: '#d9d6cc' },
  { id: 'pink', hex: '#f8cdd6' },
  { id: 'sky', hex: '#cfe3ee' },
  { id: 'kraft', hex: '#c9a57a' },
];

/** A hex colour as linear RGB, each 0..1. */
export function linearRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
}

export function inkHex(id: InkId): string {
  return INKS.find((i) => i.id === id)!.hex;
}

export function paperHex(id: PaperId): string {
  return PAPERS.find((p) => p.id === id)!.hex;
}
