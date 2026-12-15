import { expect, test } from 'vitest';
import { precacheUrls, serviceWorkerSource } from './precache';

test('pages become the addresses they are served at; headers, maps and the worker itself are left out', () => {
  expect(precacheUrls(['impact/index.html', 'index.html', 'assets/a-1.js', 'assets/a-1.js.map', '_headers', 'sw.js', 'icons/icon-192.png', 'assets/a-1.js'])).toEqual([
    '/',
    '/assets/a-1.js',
    '/icons/icon-192.png',
    '/impact/',
  ]);
});

test('the template gets its list and version', () => {
  const source = serviceWorkerSource('const P = self.__PRECACHE__; const C = `amoeba-${self.__VERSION__}`;', ['/', '/impact/'], 'abc');
  expect(source).toBe('const P = ["/","/impact/"]; const C = `amoeba-${"abc"}`;');
});
