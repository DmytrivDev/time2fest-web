import { describe, expect, it } from 'vitest';
import { fullSiteMessages } from '@/lib/i18n/messages';

const uk = {
  a: { only: 'тільки uk', both: 'uk обидва', all: 'uk всі' },
  prefest: { hero: 'герой', faq: 'питання' },
  player: { scene: { caption: 'трансляції тут немає', midnightAt: 'за вашим часом' } },
  prelaunch: {
    title: 'Передстарт',
    prefest: { hero: 'герой домену' },
    overrides: { a: { all: 'правка uk' }, player: { scene: { caption: 'трансляції — з 31 грудня', midnightAt: 'за твоїм часом' } } },
  },
};
const en = {
  a: { both: 'en both', all: 'en all' },
  prelaunch: { title: 'Prelaunch', overrides: { a: { all: 'en override' } } },
};
const es = { a: { all: 'es todos', both: '' }, prelaunch: { overrides: { a: { all: 'es override' } } } };

describe('SPEC-25 fullSiteMessages (AC-23, NFR-1)', () => {
  it('SPEC-22b: uk gets the time2fest.com wording (prelaunch.prefest, prelaunch.overrides), except FULL_SITE_KEEP', () => {
    const m = fullSiteMessages('uk', { uk, en, es }) as typeof uk;
    expect(m.a.all).toBe('правка uk');
    expect(m.prefest).toEqual({ hero: 'герой домену', faq: 'питання' });
    expect(m.player.scene.midnightAt).toBe('за твоїм часом');
    // «трансляції — з 31 грудня» правдиве лише до запуску — лишається базовий текст.
    expect(m.player.scene.caption).toBe('трансляції тут немає');
    expect(m.prelaunch).not.toHaveProperty('overrides');
  });

  it('es: own override, else own value, else en, else uk; an empty string never overrides', () => {
    const m = fullSiteMessages('es', { uk, en, es }) as typeof uk;
    expect(m.a).toEqual({ only: 'тільки uk', both: 'en both', all: 'es override' });
  });

  it('a locale without its file falls back to en, then uk; other languages\' overrides never leak (NFR-1)', () => {
    const m = fullSiteMessages('fr', { uk, en }) as typeof uk;
    expect(m.a).toEqual({ only: 'тільки uk', both: 'en both', all: 'en all' });
    expect(m.player.scene.midnightAt).toBe('за вашим часом');
  });

  it('prelaunch.overrides is absent from every set; other prelaunch keys stay', () => {
    for (const l of ['en', 'es', 'fr'] as const) {
      const m = fullSiteMessages(l, { uk, en, es }) as { prelaunch: Record<string, unknown> };
      expect(m.prelaunch).not.toHaveProperty('overrides');
      expect(m.prelaunch.title).toBe('Prelaunch');
    }
    expect(uk.prelaunch).toHaveProperty('overrides');
  });
});
