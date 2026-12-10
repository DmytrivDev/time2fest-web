import { describe, expect, it } from 'vitest';
import { fullSiteMessages } from '@/lib/i18n/messages';

const uk = {
  a: { only: 'тільки uk', both: 'uk обидва', all: 'uk всі' },
  prelaunch: { title: 'Передстарт', overrides: { a: { all: 'правка uk' } } },
};
const en = {
  a: { both: 'en both', all: 'en all' },
  prelaunch: { title: 'Prelaunch', overrides: { a: { all: 'en override' } } },
};
const es = { a: { all: 'es todos', both: '' }, prelaunch: { overrides: { a: { all: 'es override' } } } };

describe('SPEC-25 fullSiteMessages (AC-23, NFR-1)', () => {
  it('uk returns the uk.json object unchanged', () => {
    expect(fullSiteMessages('uk', { uk, en, es })).toBe(uk);
  });

  it('es: own value, else en, else uk; an empty string never overrides', () => {
    const m = fullSiteMessages('es', { uk, en, es }) as typeof uk;
    expect(m.a).toEqual({ only: 'тільки uk', both: 'en both', all: 'es todos' });
  });

  it('a locale without its file falls back to en, then uk', () => {
    const m = fullSiteMessages('fr', { uk, en }) as typeof uk;
    expect(m.a).toEqual({ only: 'тільки uk', both: 'en both', all: 'en all' });
  });

  it('prelaunch.overrides is absent from en/es/fr sets; other prelaunch keys stay', () => {
    for (const l of ['en', 'es', 'fr'] as const) {
      const m = fullSiteMessages(l, { uk, en, es }) as { prelaunch: Record<string, unknown> };
      expect(m.prelaunch).not.toHaveProperty('overrides');
      expect(m.prelaunch.title).toBe('Prelaunch');
    }
    expect(uk.prelaunch).toHaveProperty('overrides');
  });
});
