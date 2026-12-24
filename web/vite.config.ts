import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Ships PDF.js's character maps, standard fonts and decoders at /pdfjs/… so any PDF renders offline. */
function pdfjsAssets(): Plugin {
  const root = join(process.cwd(), 'node_modules/pdfjs-dist');
  const dirs = ['cmaps', 'standard_fonts', 'wasm'];
  return {
    name: 'pdfjs-assets',
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const file = join(root, decodeURIComponent((req.url ?? '').split('?')[0]));
        if (!file.startsWith(root) || !existsSync(file)) return next();
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const d of dirs) {
        for (const f of readdirSync(join(root, d))) {
          this.emitFile({ type: 'asset', fileName: `pdfjs/${d}/${f}`, source: readFileSync(join(root, d, f)) });
        }
      }
    },
  };
}

// `--mode single` produces one self-contained HTML file (used for shareable previews).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [pdfjsAssets()])],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096 },
  test: {
    environment: 'jsdom', setupFiles: ['./src/test-setup.ts'], globals: true,
    // Rules tests need the Firestore emulator: `npm run test:rules` (CI).
    exclude: ['**/node_modules/**', ...(process.env.FIRESTORE_EMULATOR_HOST ? [] : ['src/__rules__/**'])],
  },
}));
