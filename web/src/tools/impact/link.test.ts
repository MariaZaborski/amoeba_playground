import { expect, test } from 'vitest';
import { PRESETS } from '../../core/presets';
import { readLinkStandin } from '../../core/timeline/standin';
import { DEFAULT_LOOK } from './look';
import { LINK_PREFIX, decodeLink, encodeLink, linkImpactCount, linkJson, projectFromLink, readWebPart } from './link';
import { newImpact, newProject, type Project } from './project';

const clip = { frameTimes: [0, 40000, 80000, 120000], duration: 160000, loops: false };

function sample(): Project {
  const p = newProject([newImpact(0, [0.2, 0.3]), newImpact(80000, [0.7, 0.6])]);
  p.impacts[1].preset = 'flare';
  p.impacts[1].look = { ...DEFAULT_LOOK, lines: 'speed', direction: 200, dark: '#102030' };
  p.impacts[1].shake = { strength: 1.5, length: 0.4, axis: 'y', rate: 3 };
  p.mask = { ...p.mask, source: 'luma', luma: 0.3 };
  p.background = { ...p.background, kind: 'gradient', shape: 'vertical' };
  p.holds = [{ at: 40000, durationUs: 300000 }];
  return p;
}

async function throughUrl(project: Project, timing = clip) {
  const text = await decodeLink(LINK_PREFIX + (await encodeLink(linkJson(project))));
  expect(text).not.toBeNull();
  const fit = readLinkStandin(PRESETS, timing, text!);
  if (!fit.ok) throw new Error(fit.error.message);
  return { fit, project: projectFromLink(fit, readWebPart(text!, linkImpactCount(text!))) };
}

test('a project goes through a link and comes back the same', async () => {
  const project = sample();
  expect((await throughUrl(project)).project).toEqual(project);
});

test('a link never turns intense mode on by itself, but says it asked', async () => {
  const project = { ...sample(), intense: true };
  const { fit, project: back } = await throughUrl(project);
  expect(fit.intense).toBe(true);
  expect(back.intense).toBe(false);
});

test('a background image stays on this device: the link says no background', async () => {
  const project = sample();
  project.background.kind = 'image';
  expect((await throughUrl(project)).project.background.kind).toBe('none');
});

test('on a shorter clip, looks follow the impacts that were kept', async () => {
  const project = sample();
  project.impacts.reverse(); // the flare impact at 80000 first
  const { fit, project: back } = await throughUrl(project, { frameTimes: [0, 40000], duration: 80000, loops: false });
  expect(fit.keptImpacts).toEqual([1]);
  expect(back.impacts.map((i) => i.look)).toEqual([DEFAULT_LOOK]);
});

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

test('web fields that are missing or invalid keep their defaults', () => {
  const web = readWebPart(JSON.stringify({ web: { looks: [{ rim: 7, lines: 'rays', dark: 'red' }], mask: 'no', background: { kind: 'image', color: '#ABCDEF' } } }), 2);
  expect(web.looks).toEqual([{ ...DEFAULT_LOOK, lines: 'rays' }, DEFAULT_LOOK]);
  expect(web.mask).toEqual(newProject().mask);
  expect(web.background).toEqual({ ...newProject().background, color: '#ABCDEF' });
  expect(readWebPart('nope', 1).looks).toEqual([DEFAULT_LOOK]);
});
