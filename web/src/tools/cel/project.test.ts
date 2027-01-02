import { describe, expect, test } from 'vitest';
import { linkTool } from '../../core/link';
import { framesFor, hasGrain } from './export';
import { linkJson, projectFromLink } from './link';
import { MEDIUMS, SKIES, celRequest, defaultProject, mediumOf, outputSize, placement, skyOf, stillSize, type CelProject } from './project';

const base = defaultProject();

describe('project', () => {
  test('opens as TV on 16 mm with a noon sky', () => {
    expect(mediumOf(base)).toBe('tv16');
    expect(skyOf(base)).toBe('noon');
    expect(mediumOf({ ...base, grain: 5 })).toBeNull();
  });
  test('every medium and sky is told apart', () => {
    for (const [id, values] of Object.entries(MEDIUMS)) expect(mediumOf({ ...base, ...values })).toBe(id);
    for (const [id, values] of Object.entries(SKIES)) expect(skyOf({ ...base, ...values })).toBe(id);
  });
  test('asks for seconds as frames of film', () => {
    expect(celRequest({ ...base, seconds: 5 }, 8)).toMatchObject({ length: 120, drawings: 8, hold: 3, weave: 0.6 });
  });
});

describe('picture', () => {
  test('keeps the drawing\'s own size within 1080 to 1920, with even sides', () => {
    expect(outputSize('drawing', { width: 1200, height: 900 })).toEqual({ width: 1200, height: 900 });
    expect(outputSize('drawing', { width: 300, height: 540 })).toEqual({ width: 600, height: 1080 });
    expect(outputSize('drawing', { width: 4000, height: 2001 })).toEqual({ width: 1920, height: 960 });
    expect(outputSize('4:3', { width: 300, height: 540 })).toEqual({ width: 1440, height: 1080 });
  });
  test('a still has every pixel of the drawing, in the shape of the picture', () => {
    expect(stillSize('drawing', { width: 3001, height: 2400 })).toEqual({ width: 3001, height: 2400 });
    expect(stillSize('1:1', { width: 2400, height: 3000 })).toEqual({ width: 3000, height: 3000 });
    expect(stillSize('16:9', { width: 1600, height: 1620 })).toEqual({ width: 2880, height: 1620 });
  });
  test('a still of a small drawing is as large as the video', () => {
    expect(stillSize('drawing', { width: 300, height: 540 })).toEqual({ width: 600, height: 1080 });
    expect(stillSize('4:3', { width: 300, height: 540 })).toEqual({ width: 1440, height: 1080 });
  });
  test('shows the whole drawing in the middle at size 1, and moves it by fractions of the picture', () => {
    const [drawing, out] = [{ width: 500, height: 1000 }, { width: 1440, height: 1080 }];
    expect(placement({ size: 1, x: 0, y: 0 }, drawing, out)).toEqual({ x: 450, y: 0, width: 540, height: 1080 });
    expect(placement({ size: 0.5, x: 0.25, y: -0.5 }, drawing, out)).toEqual({ x: 945, y: -270, width: 270, height: 540 });
  });
});

describe('links', () => {
  test('carry every setting', () => {
    const p: CelProject = { ...base, ...MEDIUMS.exaggerated, ...SKIES.night, frame: '4:3', size: 1.4, x: -0.2, y: 0.1, backdrop: 'color', color: '#aabbcc', hold: 2, seconds: 6, light: true, lightKey: '#fff050', lightRange: 0.3, lightColor: '#5cb4ff', lightStrength: 1, lightGlow: 0, seed: 4294967295 };
    expect(projectFromLink(linkJson(p), base)).toEqual(p);
    expect(linkTool(linkJson(p))).toBe('cel');
  });
  test('keep the value in use for a bad field, and refuse what is not theirs', () => {
    const read = projectFromLink(JSON.stringify({ version: 1, tool: 'cel', weave: 99, color: 'red', hold: 2.5, seconds: 0, grain: 7, extra: 1 }), base);
    expect(read).toEqual({ ...base, grain: 7 });
    expect(projectFromLink('{"version":2,"tool":"cel"}', base)).toBeNull();
    expect(projectFromLink('{"version":1,"tool":"riso"}', base)).toBeNull();
    expect(projectFromLink('nonsense', base)).toBeNull();
  });
});

describe('export', () => {
  const loop = (drawings: number, hold: number, count: number) => ({
    duration: Math.round((count * 1e6) / 24),
    frames: Array.from({ length: count }, (_, i) => ({ timeUs: Math.round((i * 1e6) / 24), drawing: Math.floor(i / hold) % drawings })),
  });
  test('MP4 takes every frame', () => {
    expect(framesFor('mp4', loop(8, 3, 72), 3).frames).toHaveLength(72);
  });
  test('a GIF takes one frame per drawing, at its own time, and no grain', () => {
    const { frames, frameTimes, durationUs } = framesFor('gif', loop(8, 3, 72), 3);
    expect(frames).toHaveLength(24);
    expect(frameTimes[1]).toBe(125000);
    expect(durationUs).toBe(3_000_000);
    expect(hasGrain('gif')).toBe(false);
    expect(hasGrain('mp4')).toBe(true);
  });
  test('a held drawing\'s GIF runs at 12 frames a second', () => {
    expect(framesFor('gif', loop(1, 3, 72), 3).frames).toHaveLength(36);
  });
});
