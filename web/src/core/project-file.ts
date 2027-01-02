// Saved projects, one file for every tool: a ZIP of project.json and the tool's own parts, each stored as it is. The
// contract is in contract/README.md, "Project files".
import { crc32, zipStore } from './export/zip';

export const PROJECT_ENDING = '.amoeba';
const VERSION = 1;

export type Opened =
  | { ok: true; json: Record<string, unknown>; parts: Map<string, Blob> }
  | { ok: false; reason: 'broken' | 'newer' | 'otherTool'; tool?: string };

/** Whether a file looks like a project, by its name or type. */
export const isProject = (file: File): boolean => file.name.toLowerCase().endsWith(PROJECT_ENDING) || /zip/.test(file.type);

export function packProject(tool: string, json: object, parts: { name: string; data: Blob }[]): Promise<Blob> {
  const project = new Blob([JSON.stringify({ app: 'amoeba_playground', version: VERSION, tool, ...json })], { type: 'application/json' });
  return zipStore([{ name: 'project.json', data: project }, ...parts]);
}

/** Reads a project file back. Nothing in it is trusted: sizes, places and checksums are all checked. */
export async function openProject(file: Blob, tool: string): Promise<Opened> {
  try {
    const entries = await entriesOf(file);
    const json: unknown = JSON.parse(await entries.get('project.json')!.text());
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return { ok: false, reason: 'broken' };
    const o = json as Record<string, unknown>;
    if (o.app !== 'amoeba_playground' || typeof o.tool !== 'string' || !Number.isInteger(o.version)) return { ok: false, reason: 'broken' };
    if (o.tool !== tool) return { ok: false, reason: 'otherTool', tool: o.tool };
    if ((o.version as number) > VERSION) return { ok: false, reason: 'newer' };
    return { ok: true, json: o, parts: entries };
  } catch {
    return { ok: false, reason: 'broken' };
  }
}

/** A ZIP's stored entries by name. Throws on anything else. */
async function entriesOf(file: Blob): Promise<Map<string, Blob>> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const end = await view(file.size - 22, file.size); // our files have no comment after it
  if (end.getUint32(0, true) !== 0x06054b50) throw new Error('not a ZIP, or cut short');
  const [count, size, start] = [end.getUint16(10, true), end.getUint32(12, true), end.getUint32(16, true)];
  const central = await view(start, start + size);
  const entries = new Map<string, Blob>();
  for (let i = 0, at = 0; i < count; i++) {
    if (central.getUint32(at, true) !== 0x02014b50 || central.getUint16(at + 10, true) !== 0) throw new Error('not one of our ZIPs');
    const [crc, length, name, extra, comment, place] = [central.getUint32(at + 16, true), central.getUint32(at + 24, true), central.getUint16(at + 28, true), central.getUint16(at + 30, true), central.getUint16(at + 32, true), central.getUint32(at + 42, true)];
    const local = await view(place, place + 30);
    const from = place + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    const data = file.slice(from, from + length);
    if (data.size !== length || crc32(new Uint8Array(await data.arrayBuffer())) !== crc) throw new Error('a part is damaged');
    entries.set(new TextDecoder().decode(new Uint8Array(central.buffer, at + 46, name)), data);
    at += 46 + name + extra + comment;
  }
  return entries;
}

export const packed = (data: Blob): Promise<Blob> => new Response(data.stream().pipeThrough(new CompressionStream('gzip'))).blob();

/** Unpacks exactly `length` bytes; throws when there are more or fewer, so a small file cannot fill the memory. */
export async function unpacked(data: Blob, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(length);
  const reader = data.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let at = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    if (at + next.value.length > length) {
      await reader.cancel();
      throw new Error('longer than it should be');
    }
    bytes.set(next.value, at);
    at += next.value.length;
  }
  if (at !== length) throw new Error('shorter than it should be');
  return bytes;
}
