import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode single` produces one self-contained HTML file (used for shareable previews).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096 },
  test: {
    environment: 'jsdom', setupFiles: ['./src/test-setup.ts'], globals: true,
    // Rules tests need the Firestore emulator: `npm run test:rules` (CI).
    exclude: ['**/node_modules/**', ...(process.env.FIRESTORE_EMULATOR_HOST ? [] : ['src/__rules__/**'])],
  },
}));
