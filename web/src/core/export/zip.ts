// TODO(hs-port): replaced by the Haskell ZIP writer built for milestone 2.
// A minimal ZIP writer: entries are stored uncompressed (PNG is already compressed), per the PKWARE APPNOTE.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (IEEE), as an unsigned integer. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The flag that says names are UTF-8, so that Japanese ones survive on Windows. */
const UTF8_NAMES = 0x0800;
const DOS_DATE_1980_01_01 = (0 << 9) | (1 << 5) | 1; // fixed date, so the same frames give the same file
const MAX_ENTRIES = 0xffff;
const MAX_OFFSET = 0xffffffff;

function header(size: number, fill: (v: DataView) => void): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  fill(new DataView(bytes.buffer));
  return bytes;
}

/**
 * Builds a ZIP with every entry stored. The result is assembled from the entries' own Blobs plus small headers,
 * never copied into one large array, so the browser can keep big exports off the JavaScript heap.
 */
export async function zipStore(entries: { name: string; data: Blob }[]): Promise<Blob> {
  if (entries.length > MAX_ENTRIES) throw new Error(`a ZIP without ZIP64 holds at most ${MAX_ENTRIES} entries`);
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(new Uint8Array(await entry.data.arrayBuffer())); // one entry in memory at a time
    const size = entry.data.size;
    if (offset + 30 + name.length + size > MAX_OFFSET) throw new Error('ZIP would exceed 4 GiB');

    const local = header(30 + name.length, (v) => {
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 10, true); // version needed
      v.setUint16(6, UTF8_NAMES, true);
      v.setUint16(8, 0, true); // stored
      v.setUint16(10, 0, true); // time
      v.setUint16(12, DOS_DATE_1980_01_01, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, size, true);
      v.setUint32(22, size, true);
      v.setUint16(26, name.length, true);
      v.setUint16(28, 0, true);
    });
    local.set(name, 30);

    central.push(
      (() => {
        const h = header(46 + name.length, (v) => {
          v.setUint32(0, 0x02014b50, true);
          v.setUint16(4, 20, true); // version made by
          v.setUint16(6, 10, true); // version needed
          v.setUint16(8, UTF8_NAMES, true);
          v.setUint16(10, 0, true);
          v.setUint16(12, 0, true);
          v.setUint16(14, DOS_DATE_1980_01_01, true);
          v.setUint32(16, crc, true);
          v.setUint32(20, size, true);
          v.setUint32(24, size, true);
          v.setUint16(28, name.length, true);
          v.setUint32(42, offset, true); // local header offset; extra, comment, disk and attributes stay 0
        });
        h.set(name, 46);
        return h;
      })(),
    );

    parts.push(local, entry.data);
    offset += local.length + size;
  }

  const centralSize = central.reduce((s, h) => s + h.length, 0);
  const end = header(22, (v) => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, entries.length, true);
    v.setUint16(10, entries.length, true);
    v.setUint32(12, centralSize, true);
    v.setUint32(16, offset, true);
  });
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
