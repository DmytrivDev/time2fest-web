/**
 * `prelaunch.prefest` і `prelaunch.overrides` - правки, а не простори для сторінок: збірка вливає їх у звичайні простори, а збірка
 * до свята самих гілок не лишає. Компонент, що читав `prelaunch.prefest.what`, показував назву ключа (запрошення стримера, 2026-12-24).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prelaunchMessages } from '@/lib/prelaunch/messages';

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe('простори текстів', () => {
  it('жоден компонент не читає гілок-правок напряму', () => {
    const bad = ['app', 'components', 'lib'].flatMap(files).filter((f) => /Translations\([^)]*['"]prelaunch\.(?:prefest|overrides)\b/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });

  it.each(['uk', 'en', 'es', 'fr'] as const)('до свята є підписи ролика: %s', (locale) => {
    const m = prelaunchMessages(locale) as unknown as { prefest: { what: Record<string, string> } };
    expect(m.prefest.what.coverShort).toBeTruthy();
    expect(m.prefest.what.coverLong).toBeTruthy();
  });
});
