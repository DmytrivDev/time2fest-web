import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      // Підвал і значки меню повного сайту: у збірці — `next/dynamic`, у тестах — синхронно (`tests/unit/fullSiteLazy.sync.ts`).
      { find: /^(?:\.\/|@\/components\/shell\/)FullSiteLazy$/, replacement: fileURLToPath(new URL('./tests/unit/fullSiteLazy.sync.ts', import.meta.url)) },
      { find: '@', replacement: fileURLToPath(new URL('./', import.meta.url)) },
    ],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/unit/setup.ts'],
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    globals: false,
  },
});
