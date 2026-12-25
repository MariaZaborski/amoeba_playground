import { expect, test } from 'vitest';
import { crc32, zipStore } from './zip';

test('crc32 of "123456789" is 0xCBF43926', () => {
  expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
});

test('crc32 of nothing is 0', () => expect(crc32(new Uint8Array())).toBe(0));

test('zipStore lays out two stored entries correctly', async () => {
  const bytes = new Uint8Array(await (await zipStore([
    { name: 'a.txt', data: new Blob(['hi']) },
    { name: 'b.txt', data: new Blob(['there']) },
  ])).arrayBuffer());
  const view = new DataView(bytes.buffer);
  expect(view.getUint32(0, true)).toBe(0x04034b50); // first local header
  expect(view.getUint16(6, true)).toBe(0x0800); // names are UTF-8
  expect(view.getUint16(8, true)).toBe(0); // stored
  expect(view.getUint32(14, true)).toBe(crc32(new TextEncoder().encode('hi')));
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50); // end of central directory
  expect(view.getUint16(end + 10, true)).toBe(2); // entry count
});

test('zipStore gives identical bytes for identical input', async () => {
  const make = () => zipStore([{ name: 'a.txt', data: new Blob(['hi']) }]).then((b) => b.arrayBuffer());
  expect(new Uint8Array(await make())).toEqual(new Uint8Array(await make()));
});

test('zipStore refuses more than 65535 entries', async () => {
  const entries = Array.from({ length: 65536 }, (_, i) => ({ name: `${i}`, data: new Blob([]) }));
  await expect(zipStore(entries)).rejects.toThrow();
});
