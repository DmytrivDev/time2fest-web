import { describe, expect, it } from 'vitest';
import { FULL_SITE_KEEP, fullSiteMessages } from '@/lib/i18n/messages';
import { localeMessages } from '@/lib/prelaunch/messageSet.mjs';
import enFile from '@/messages/en.json';
import esFile from '@/messages/es.json';
import frFile from '@/messages/fr.json';
import ukFile from '@/messages/uk.json';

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

// Рішення 2026-12-22: у ніч свята — базові тексти простору `prefest` замість майбутнього часу time2fest.com
// («31 грудня тут будуть…», «будуть безплатні», «покажемо»); передстарт лишає свої.
describe('SPEC-22b: future-tense prelaunch.prefest keys stay base in the festive set', () => {
  const files = { uk: ukFile, en: enFile, es: esFile, fr: frFile } as never;
  const kept = FULL_SITE_KEEP.filter((p) => p.startsWith('prefest.'));
  const at = (tree: unknown, path: string) =>
    path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], tree);

  it('the keep list names the hero lead, FAQ answers 1, 3, 4 and the pass intro', () => {
    expect(kept).toEqual(['prefest.hero.lead', 'prefest.faq.a1', 'prefest.faq.a3', 'prefest.faq.a4', 'prefest.pass.intro']);
  });

  it.each(['uk', 'en', 'es', 'fr'] as const)('%s: festive shows the base text, prefest its own', (l) => {
    const fest = fullSiteMessages(l, files);
    const pre = localeMessages(l, files);
    const own = { uk: ukFile, en: enFile, es: esFile, fr: frFile }[l] as unknown;
    for (const path of kept) {
      const base = (at(own, path) ?? at(enFile, path)) as string;
      const prefest = (at(own, `prelaunch.${path}`) ?? at(enFile, `prelaunch.${path}`)) as string;
      expect(prefest, `${l} ${path}`).not.toBe(base);
      expect(at(fest, path), `${l} ${path}`).toBe(base);
      expect(at(pre, path), `${l} ${path}`).toBe(prefest);
    }
  });

  it('uk hero lead: festive «Дивись…», prefest «31 грудня тут будуть…»', () => {
    expect(at(fullSiteMessages('uk', files), 'prefest.hero.lead')).toContain(
      'Дивись живі трансляції святкувань з великих міст світу та багатьох інших місць.',
    );
    expect(at(localeMessages('uk', files), 'prefest.hero.lead')).toContain('31 грудня тут будуть');
  });
});
