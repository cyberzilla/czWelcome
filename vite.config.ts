import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/**
 * Cleans build artifacts in `dist/` while preserving user-provided gitignored
 * `dist/secret/` credentials across `npm run build` runs.
 */
function preserveSecretCleanDistPlugin(): Plugin {
  let isBuild = false;
  let outDir = resolve(rootDir, 'dist');
  return {
    name: 'czw-clean-dist-preserve-secret',
    configResolved(resolved) {
      isBuild = resolved.command === 'build';
      outDir = resolve(rootDir, resolved.build.outDir);
    },
    buildStart() {
      if (!isBuild || !existsSync(outDir)) return;
      for (const entry of readdirSync(outDir)) {
        if (entry === 'secret') continue;
        rmSync(resolve(outDir, entry), { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), preserveSecretCleanDistPlugin()],
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        main: resolve(rootDir, 'index.html'),
        popup: resolve(rootDir, 'popup.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './tests/setup.ts',
    globals: true,
  },
});
