import { expect, test } from 'vitest';
import { linkTool } from '../../core/link';
import { linkJson, projectFromLink } from './link';
import { defaultProject } from './project';

test('a link gives back the project it was made from', () => {
  const project = { ...defaultProject(), shoulders: 0.31, breath: 0.8, wave: 0, blinks: false, length: 8.5, seed: 4294967295, target: 'pro' as const, wholeCanvas: true };
  expect(projectFromLink(linkJson(project), defaultProject())).toEqual(project);
  expect(linkTool(linkJson(project))).toBe('tachie');
});

test('a field that is missing, wrong or out of range keeps the value in use', () => {
  const base = { ...defaultProject(), breath: 0.2 };
  const read = projectFromLink(JSON.stringify({ version: 1, tool: 'tachie', breath: 7, lean: '1', length: 60, seed: 1.5, target: 'huge', shoulders: null, extra: 1 }), base);
  expect(read).toEqual(base);
});

test('text that is no version 1 link of this tool is refused', () => {
  for (const text of ['', 'null', '[]', '{"version":2,"tool":"tachie"}', '{"version":1,"tool":"riso"}']) expect(projectFromLink(text, defaultProject())).toBeNull();
});
