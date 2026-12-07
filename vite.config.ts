import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { type Plugin, defineConfig } from 'vite';

/** Every file under `dir`, as paths relative to it with forward slashes. */
function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * Writes the list of the build's files and a content hash into dist/sw.js,
 * so the service worker caches the whole game on the first visit (offline
 * play) and a new deploy is picked up as a new version.
 */
function precacheServiceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'magnus-precache-sw',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const swPath = join(outDir, 'sw.js');
      const files = listFiles(outDir).filter((f) => f !== 'sw.js' && !f.endsWith('.map'));
      const template = readFileSync(swPath, 'utf8');
      const hash = createHash('sha256').update(template);
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      const sw = template
        .replace("const VERSION = 'dev';", `const VERSION = '${version}';`)
        .replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(files.map((f) => `./${f}`))};`);
      writeFileSync(swPath, sw);
    },
  };
}

// `vite build --mode release` builds the player version: the debug overlay is
// compiled out. Every other build (dev, and the internal milestone builds that
// are deployed for phone testing) includes it.
export default defineConfig(({ mode }) => ({
  base: './',
  define: {
    __DEBUG__: JSON.stringify(mode !== 'release'),
  },
  plugins: [precacheServiceWorker()],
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
