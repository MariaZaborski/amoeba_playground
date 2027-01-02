// Preset links in the URL hash (#p=...): JSON text deflated and base64url-encoded, shared by every tool. Each tool
// decides what its JSON holds; this file only packs and unpacks it.

export const LINK_PREFIX = '#p=';
/** Larger links are refused before they are read: a project of 64 impacts is far below this. */
export const MAX_LINK_BYTES = 64 * 1024;

/** Deflated and base64url-encoded, ready to follow LINK_PREFIX. */
export async function encodeLink(json: string): Promise<string> {
  const bytes = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'), Infinity);
  return toBase64Url(bytes!);
}

/** The link's JSON text from a URL hash, or null when the hash holds no link or one that cannot be read. */
export async function decodeLink(hash: string): Promise<string | null> {
  if (!hash.startsWith(LINK_PREFIX)) return null;
  const packed = fromBase64Url(hash.slice(LINK_PREFIX.length));
  if (!packed || packed.length > MAX_LINK_BYTES) return null;
  try {
    const bytes = await pipe(packed, new DecompressionStream('deflate-raw'), MAX_LINK_BYTES);
    return bytes ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : null;
  } catch {
    return null;
  }
}

/** The tool a link's JSON was made by, so a page can send another tool's link there; null when it is no tool's link. */
export function linkTool(json: string): 'impact' | 'riso' | 'acsta' | 'tachie' | 'cel' | 'watercolor' | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (o.tool === 'riso' || o.tool === 'acsta' || o.tool === 'tachie' || o.tool === 'cel' || o.tool === 'watercolor') return o.tool;
  return o.tool === undefined && Array.isArray(o.impacts) ? 'impact' : null; // Impact links predate the field
}

/** Runs bytes through a stream; null if the output grows past `limit`. */
async function pipe(input: Uint8Array, stream: ByteStream, limit: number): Promise<Uint8Array | null> {
  const writer = stream.writable.getWriter();
  writer.write(input as Uint8Array<ArrayBuffer>).catch(() => {});
  writer.close().catch(() => {});
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = stream.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

type ByteStream = { writable: WritableStream<BufferSource>; readable: ReadableStream<Uint8Array> };

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}
