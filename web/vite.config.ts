import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { precacheUrls, serviceWorkerSource } from './src/pwa/precache.ts';

/** Writes /sw.js (service-worker/sw.js) listing every file the build wrote, versioned by their contents. */
function serviceWorker(): Plugin {
  return {
    name: 'amoeba-service-worker',
    apply: 'build',
    // After every file is on disk, HTML pages included (they are written after the bundle hooks of other plugins).
    writeBundle(options) {
      const outDir = options.dir!;
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
      const names = walk(outDir)
        .map((path) => relative(outDir, path).split(sep).join('/'))
        .filter((name) => name !== 'sw.js')
        .sort();
      const hash = createHash('sha256');
      for (const name of names) hash.update(name).update(readFileSync(join(outDir, name)));
      const template = readFileSync(resolve(import.meta.dirname, 'service-worker/sw.js'), 'utf8');
      writeFileSync(join(outDir, 'sw.js'), serviceWorkerSource(template, precacheUrls(names), hash.digest('hex').slice(0, 16)));
    },
  };
}

export default defineConfig({
  plugins: [svelte(), serviceWorker()],
  // So the golden test can read the wasm build as a data: URL (`?inline`); the app loads it with `?url`.
  assetsInclude: ['**/*.wasm'],
  server: {
    // The shared contract (presets, examples) lives one level up, in ../contract.
    fs: { allow: ['..'] },
  },
  worker: { format: 'es' },
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        impact: resolve(import.meta.dirname, 'impact/index.html'),
        riso: resolve(import.meta.dirname, 'riso/index.html'),
        acsta: resolve(import.meta.dirname, 'acsta/index.html'),
        tachie: resolve(import.meta.dirname, 'tachie/index.html'),
        cel: resolve(import.meta.dirname, 'cel/index.html'),
        watercolor: resolve(import.meta.dirname, 'watercolor/index.html'),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
