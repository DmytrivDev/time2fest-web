import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Блоки одного статусу сайту беруться як `require('@/…')` під умовою збірки (`lib/site/status.ts`): пакувальник відкидає
 * зайву гілку. У vitest `require` не знає аліасів, тож тут він стає звичайним імпортом.
 */
const conditionalRequire = {
  name: 't2f-conditional-require',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!/\.tsx?$/.test(id) || id.includes('node_modules') || !code.includes("require('@/")) return null;
    const mods = new Map<string, string>();
    const body = code.replace(/\brequire\('(@\/[^']+)'\)/g, (_m, mod: string) => {
      if (!mods.has(mod)) mods.set(mod, `__req${mods.size}`);
      return mods.get(mod)!;
    });
    return { code: `${[...mods].map(([mod, name]) => `import * as ${name} from '${mod}';`).join('')}${body}`, map: null };
  },
};

export default defineConfig({
  plugins: [conditionalRequire, react()],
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
