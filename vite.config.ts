import { defineConfig } from 'vite';

// `vite build --mode release` builds the player version: the debug overlay is
// compiled out. Every other build (dev, and the internal milestone builds that
// are deployed for phone testing) includes it.
export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __DEBUG__: JSON.stringify(mode !== 'release'),
  },
  build: {
    target: 'es2022',
    sourcemap: mode !== 'release',
    // Three.js is most of the bundle; about 150 kB gzipped in total.
    chunkSizeWarningLimit: 800,
  },
  test: {
    include: ['tests/**/*.test.ts'],
  },
}));
