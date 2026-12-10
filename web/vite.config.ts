import { svelte } from '@sveltejs/vite-plugin-svelte';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [svelte()],
  // So the golden test can read the wasm build as a data: URL (`?inline`); the app loads it with `?url`.
  assetsInclude: ['**/*.wasm'],
  server: {
    // The shared contract (presets, examples) lives one level up, in ../contract.
    fs: { allow: ['..'] },
  },
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        impact: resolve(import.meta.dirname, 'impact/index.html'),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
