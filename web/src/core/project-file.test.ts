import { expect, test } from 'vitest';
import { isProject, openProject, packProject, packed, unpacked } from './project-file';

const parts = [{ name: 'a.bin', data: new Blob([Uint8Array.from({ length: 1000 }, (_, i) => i)]) }, { name: 'folder/b.txt', data: new Blob(['水']) }];
const file = (json: object = { size: 3 }, tool = 'watercolor') => packProject(tool, json, parts);
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

test('what goes into a project file comes out again', async () => {
  const opened = await openProject(await file(), 'watercolor');
  if (!opened.ok) throw new Error(opened.reason);
  expect(opened.json).toMatchObject({ tool: 'watercolor', size: 3 });
  expect([...opened.parts.keys()]).toEqual(['project.json', 'a.bin', 'folder/b.txt']);
  expect(await bytes(opened.parts.get('a.bin')!)).toEqual(await bytes(parts[0].data));
  expect(await opened.parts.get('folder/b.txt')!.text()).toBe('水');
});

test('damaged, newer and other tools\' files are told apart', async () => {
  const whole = await file();
  const damaged = await bytes(whole);
  damaged[damaged.indexOf(200, 300)] ^= 1; // inside a.bin
  const reason = async (b: Blob) => {
    const opened = await openProject(b, 'watercolor');
    return opened.ok ? 'fine' : opened.reason;
  };
  expect(await reason(new Blob([damaged]))).toBe('broken');
  for (const length of [0, 10, 100, whole.size - 1]) expect(await reason(whole.slice(0, length))).toBe('broken');
  expect(await reason(new Blob(['just text, longer than the end of a ZIP']))).toBe('broken');
  expect(await reason(await file({ version: 2 }))).toBe('newer');
  expect(await reason(await file({ app: 'something else' }))).toBe('broken');
  expect(await openProject(await file({}, 'cel'), 'watercolor')).toEqual({ ok: false, reason: 'otherTool', tool: 'cel' });
});

test('packed bytes must come out at the length they should have', async () => {
  const data = new Uint8Array(5000).fill(7);
  const small = await packed(new Blob([data]));
  expect(small.size).toBeLessThan(200);
  expect(await unpacked(small, 5000)).toEqual(data);
  await expect(unpacked(small, 4999)).rejects.toThrow();
  await expect(unpacked(small, 5001)).rejects.toThrow();
  await expect(unpacked(new Blob(['not packed']), 10)).rejects.toThrow();
});

test('a project is known by its name, also where the system gives no type', () => {
  expect(isProject(new File([], 'Forest.AMOEBA'))).toBe(true);
  expect(isProject(new File([], 'forest.zip', { type: 'application/x-zip-compressed' }))).toBe(true);
  expect(isProject(new File([], 'forest.png', { type: 'image/png' }))).toBe(false);
});
