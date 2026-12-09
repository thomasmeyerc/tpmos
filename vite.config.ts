import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Writes the offline worker after the build, with the exact list of files to keep on the device.
 * The list changes whenever the app changes, which is what tells installed copies to update.
 */
function offlineWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'work-os-offline-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) walk(full);
          else files.push(relative(outDir, full).split('\\').join('/'));
        }
      };
      walk(outDir);
      const assets = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map')).sort();
      const version = createHash('sha256').update(assets.join('|')).digest('hex').slice(0, 12);
      const template = readFileSync('src/sw.template.js', 'utf8');
      writeFileSync(
        join(outDir, 'sw.js'),
        template.replace('__VERSION__', version).replace('__ASSETS__', JSON.stringify(assets)),
      );
    },
  };
}

export default defineConfig({
  // Relative paths, so the app works from any address or sub-folder it is hosted at.
  base: './',
  plugins: [react(), offlineWorker()],
  define: {
    __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // The pure logic is where the rules live; views are covered by the end-to-end tests.
      include: ['src/lib/**/*.ts'],
      exclude: ['src/lib/**/*.test.ts'],
      reporter: ['text-summary', 'text', 'html'],
      // A floor, not a target: raise it when coverage goes up, never lower it.
      thresholds: { statements: 79, branches: 75, functions: 76, lines: 81 },
    },
  },
});
