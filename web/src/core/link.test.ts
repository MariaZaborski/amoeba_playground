import { expect, test } from 'vitest';
import { LINK_PREFIX, decodeLink, encodeLink, linkTool } from './link';

test('hashes that hold no readable link give null', async () => {
  expect(await decodeLink('')).toBeNull();
  expect(await decodeLink('#x=abc')).toBeNull();
  expect(await decodeLink(`${LINK_PREFIX}not base64!`)).toBeNull();
  expect(await decodeLink(`${LINK_PREFIX}AAAA`)).toBeNull();
});

test('a link that inflates past the size limit is refused', async () => {
  const huge = await encodeLink(' '.repeat(200 * 1024));
  expect(huge.length).toBeLessThan(2000);
  expect(await decodeLink(LINK_PREFIX + huge)).toBeNull();
});

test('text goes through a link and comes back the same', async () => {
  const json = JSON.stringify({ version: 1, tool: 'x', note: 'ü ✓' });
  expect(await decodeLink(LINK_PREFIX + (await encodeLink(json)))).toBe(json);
});

test('a link says which tool made it', () => {
  expect(linkTool(JSON.stringify({ version: 1, tool: 'riso', seed: 1 }))).toBe('riso');
  expect(linkTool(JSON.stringify({ version: 1, tool: 'acsta', piece: 'standee' }))).toBe('acsta');
  expect(linkTool(JSON.stringify({ version: 1, intense: false, impacts: [], holds: [] }))).toBe('impact'); // Impact links have no tool field
});

test('text that is no tool link names no tool', () => {
  for (const text of ['not json', '[]', 'null', '{"version":1}', '{"tool":3}']) expect(linkTool(text)).toBeNull();
});
