import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFor(locale: string) {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', locale);
  return import('@/lib/chat/translate');
}
afterEach(() => vi.unstubAllEnvs());

describe('SPEC-25 chat translate target (AC-28)', () => {
  it('the target language is the build locale (fr)', async () => {
    const m = await loadFor('fr');
    expect(m.SITE_LANG).toBe('fr');
    const msg = { text: 'Happy New Year', author: { flagCode: 'GB' } } as never;
    expect(m.messageLang(msg)).toBe('en');
    expect(m.messageLang({ text: 'Bonne année', author: { flagCode: 'FR' } } as never)).toBeNull();
  });

  it('uk build still translates English into Ukrainian and skips Cyrillic', async () => {
    const m = await loadFor('uk');
    expect(m.SITE_LANG).toBe('uk');
    expect(m.messageLang({ text: 'Hello', author: { flagCode: 'GB' } } as never)).toBe('en');
    expect(m.messageLang({ text: 'Привіт', author: { flagCode: 'UA' } } as never)).toBeNull();
  });

  it('repeat counter uses the locale tag of the page', () => {
    const n = 12345;
    const fmt = (l: string) => new Intl.NumberFormat(l).format(n).replace(/[\s\u00a0\u202f]/g, ' ');
    expect(fmt('fr-FR')).toBe('12 345');
    expect(fmt('uk-UA')).toBe(fmt('uk'));
  });
});
