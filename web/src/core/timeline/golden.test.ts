import { expect, test } from 'vitest';
import { evaluateStandin } from './standin';
import { exampleNames, load, loadResult, punch } from './test-support';

/** Strings and integers must match exactly; other numbers within 1e-9 (so -0 equals 0). */
function expectSame(actual: unknown, expected: unknown, path = ''): void {
  if (typeof expected === 'number' && typeof actual === 'number') {
    if (Number.isInteger(expected) && Number.isInteger(actual)) expect(`${actual}`, path).toBe(`${expected}`); // template strings print -0 as 0
    else expect(Math.abs(actual - expected), path).toBeLessThanOrEqual(1e-9);
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, `${path}.length`).toBe(expected.length);
    expected.forEach((e, i) => expectSame((actual as unknown[])[i], e, `${path}[${i}]`));
    return;
  }
  if (expected !== null && typeof expected === 'object') {
    const a = actual as Record<string, unknown>;
    const e = expected as Record<string, unknown>;
    // Error results are compared by code and path only.
    if (e.ok === false) {
      const ae = a.error as Record<string, unknown>;
      const ee = e.error as Record<string, unknown>;
      expect([a.ok, ae?.code, ae?.path], path).toEqual([false, ee.code, ee.path]);
      return;
    }
    expect(Object.keys(a).sort(), path).toEqual(Object.keys(e).sort());
    for (const k of Object.keys(e)) expectSame(a[k], e[k], `${path}.${k}`);
    return;
  }
  expect(actual, path).toEqual(expected);
}

for (const name of exampleNames()) {
  const golden = loadResult(name);
  if (golden === undefined) test.todo(`${name}: stand-in matches the Haskell golden result (waiting for ${name}.result.json)`);
  else test(`${name}: stand-in matches the Haskell golden result`, () => expectSame(evaluateStandin([punch], load(name)), golden));
}
