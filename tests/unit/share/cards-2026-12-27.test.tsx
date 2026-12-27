/**
 * Картки «Поділитися» штампом і кімнатою (рішення власника 2026-12-27, пункти 7 і 14): найдовші назви країн і міст 4 мовами
 * влазять цілими; екрани кімнати горизонтальні за 1-4 вікон; без ніка поля «Мандрівник» немає; заголовок - країна чи місто.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shareWindowSpec } from '@/components/stamp/Share';
import { stampEntry } from '@/components/stamp/StampBlock';
import { LOCALES, type Locale } from '@/i18n/locales';
import { getData } from '@/lib/data/load';
import { roomCardLayout, roomPostcardSvg } from '@/lib/room/roomPostcard';
import { kitUnitOfEvent } from '@/lib/scene/kitScene';
import { kitStampCaptions, KIT_STAMPS } from '@/components/stamp/KitStamp';
import { hasGlyph, textWidth } from '@/lib/share/textFit';
import { PUBLIC_ENTRIES } from '@/scripts/prelaunch/routes.mjs';
import { CARD_BG_SRC } from '@/lib/share/cardArt';
import { alpha3 } from '@/lib/stamp/alpha3';
import { stampCardSvg, type StampCardData } from '@/lib/stamp/stampCard';
import { stampHeading } from '@/lib/stamp/stampHeading';
import mainCityIn from '@/lib/stamp/main-city-in.json';
import focusJson from '@/lib/share/sceneFocus.json';
import en from '@/data/prelaunch/names/en.json';
import es from '@/data/prelaunch/names/es.json';
import fr from '@/data/prelaunch/names/fr.json';
import mEn from '@/messages/en.json';
import mEs from '@/messages/es.json';
import mFr from '@/messages/fr.json';
import mUk from '@/messages/uk.json';
import { renderPage } from '../us6/render';

vi.setConfig({ testTimeout: 60_000 });

const profile = vi.hoisted(() => ({ value: null as { nick: string; flagCode: string } | null }));
vi.mock('@/lib/api/hooks/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/hooks/auth')>()), useProfile: () => profile.value }));

const data = getData();
const RATIOS = ['story', 'square'] as const;
const M = { uk: mUk, en: mEn, es: mEs, fr: mFr } as const;
const CITIES = { en: en.cities, es: es.cities, fr: fr.cities } as Record<string, Record<string, string>>;
const cityName = (l: Locale, id: string) => (l === 'uk' ? undefined : CITIES[l]?.[id]) ?? data.citiesById.get(id)!.name.uk;
const NO_ART = { fontStyle: '' };

/** Одна подія на кожну одиницю набору. */
const EVENTS = [...new Map(data.events.map((e) => [kitUnitOfEvent(data, e.id), e])).values()];

function card(l: Locale, eventId: string, nick: string | null): StampCardData {
  const e = data.eventsById.get(eventId)!;
  const h = stampHeading(data, eventId, l)!;
  const s = M[l].share.stamp;
  return {
    text: {
      kicker: s.kicker,
      lead: s.lead.replace('{in}', h.preposition).trim(),
      place: h.place,
      travellerLabel: s.traveller,
      placeLabel: s.place,
      city: cityName(l, e.cityId),
      midnightLabel: s.midnight,
      date: s.date.replace('{year}', '2027'),
    },
    scene: { image: undefined },
    flag: undefined,
    seal: { ...kitStampCaptions(kitUnitOfEvent(data, eventId), l), icon: undefined },
    who: nick ? { nick, flag: undefined } : null,
    mrz: { country: alpha3(e.countryIso), city: e.cityId, tail: 'NEW<YEAR<2027' },
  };
}

/** Найдовші заголовки, міста й написи печатки мовою `l` (уся множина - 303 одиниці - надто довга для кожного прогону). */
function longest(l: Locale) {
  const by = (len: (e: (typeof EVENTS)[number]) => number) => [...EVENTS].sort((a, b) => len(b) - len(a)).slice(0, 25);
  return new Set([
    ...by((e) => textWidth(stampHeading(data, e.id, l)!.place, 10, 800)),
    ...by((e) => textWidth(cityName(l, e.cityId), 10, 800)),
    ...by((e) => kitStampCaptions(kitUnitOfEvent(data, e.id), l).bottom.length),
  ]);
}

/** Рядки картки з межами (без машинного рядка й тексту по колу). */
function lines(svg: string) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return [...doc.querySelectorAll('text')]
    .filter((t) => !t.querySelector('textPath') && !t.hasAttribute('textLength'))
    .map((t) => {
      const size = Number(t.getAttribute('font-size'));
      const w = textWidth(t.textContent ?? '', size, 800, Number(t.getAttribute('letter-spacing') ?? 0));
      const x = Number(t.getAttribute('x'));
      const a = t.getAttribute('text-anchor');
      const left = a === 'middle' ? x - w / 2 : a === 'end' ? x - w : x;
      return { text: t.textContent ?? '', size, left, right: left + w, y: Number(t.getAttribute('y')) };
    });
}

describe('картка штампа', () => {
  it.each(LOCALES)('%s: найдовші назви цілі, у межах картки й без накладань', (l) => {
    const bad: string[] = [];
    for (const e of longest(l))
      for (const r of RATIOS)
        for (const nick of ['Kostiantyn_the_2027', null]) {
          const d = card(l, e.id, nick);
          const ls = lines(stampCardSvg(r, d, NO_ART));
          const at = `${l} ${kitUnitOfEvent(data, e.id)} ${r} ${nick ? 'нік' : ''}`;
          const joined = ls.map((x) => x.text).join(' ');
          if (joined.includes('…')) bad.push(`${at}: обрізано`);
          for (const word of d.text.place.split(' ')) if (![...word].some((c) => !hasGlyph(c)) && !joined.includes(word)) bad.push(`${at}: немає «${word}»`);
          for (const x of ls) {
            if (x.left < 40 || x.right > 1040 || x.size < 18) bad.push(`${at}: «${x.text}» ${Math.round(x.left)}-${Math.round(x.right)} кегль ${x.size}`);
          }
          for (let i = 0; i < ls.length; i++)
            for (let j = i + 1; j < ls.length; j++) {
              const [a, b] = [ls[i]!, ls[j]!];
              const overX = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1;
              const overY = Math.min(a.y, b.y) > Math.max(a.y - a.size * 0.74, b.y - b.size * 0.74);
              if (overX && overY) bad.push(`${at}: «${a.text}» і «${b.text}» накладаються`);
            }
          // Поля даних не заходять на печатку (сторіс) чи за згин (квадрат).
          const limit = r === 'story' ? 562 : 524;
          for (const x of ls) if (x.left > 60 && x.left < 320 && x.y > (r === 'story' ? 1100 : 660) && x.y < (r === 'story' ? 1600 : 920) && x.right > limit) bad.push(`${at}: «${x.text}» до ${Math.round(x.right)}`);
        }
    expect(bad.slice(0, 20)).toEqual([]);
  });

  it('країна з одним поясом - назва країни, з кількома - місто чи регіон', () => {
    expect(stampHeading(data, 'evt_paris_2027', 'uk')).toEqual({ preposition: 'у', place: 'Франції' });
    expect(stampHeading(data, 'evt_paris_2027', 'fr')).toEqual({ preposition: 'en', place: 'France' });
    expect(stampHeading(data, 'evt_kiritimati_2027', 'uk')).toEqual({ preposition: 'на', place: 'Кірітіматі' });
    expect(stampHeading(data, 'evt_kiritimati_2027', 'en')).toEqual({ preposition: 'on', place: 'Kiritimati' });
  });

  it('у кожної події є форма з прийменником і код країни', () => {
    expect(data.events.filter((e) => LOCALES.some((l) => !stampHeading(data, e.id, l)?.preposition)).map((e) => e.id)).toEqual([]);
    for (const e of data.events) expect(alpha3(e.countryIso)).toMatch(/^[A-Z]{3}$/);
  });

  it('форми головних міст - дослівно з затверджених наборів', () => {
    const kits = readdirSync('data/country-kits', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('kit.json'))
      .map((f) => JSON.parse(readFileSync(`data/country-kits/${f}`, 'utf8')) as { cityId: string; names: Record<Locale, { cityIn: string }> });
    const byCity = new Map(kits.map((k) => [k.cityId, k.names]));
    const { melbourne: _noKit, ...kitCities } = mainCityIn.cities;
    expect(_noKit.uk).toBe('у Мельбурні');
    for (const [id, forms] of Object.entries(kitCities)) for (const l of LOCALES) expect(forms[l], `${id} ${l}`).toBe(byCity.get(id)?.[l].cityIn);
  });

  it('без ніка поля «Мандрівник» немає', () => {
    expect(stampCardSvg('story', card('uk', 'evt_paris_2027', 'Оля'), NO_ART)).toContain('МАНДРІВНИК');
    for (const r of RATIOS) expect(stampCardSvg(r, card('uk', 'evt_paris_2027', null), NO_ART)).not.toContain('МАНДРІВНИК');
  });

  it('нік і назви екрануються', () => {
    const d = card('en', 'evt_paris_2027', '<b>&"');
    expect(stampCardSvg('story', d, NO_ART)).toContain('&lt;b&gt;&amp;&quot;');
  });

  it('точки пам’яток - лише для наявних одиниць', () => {
    expect(Object.keys(focusJson.focus).filter((k) => !KIT_STAMPS[k])).toEqual([]);
  });
});

describe('вікно «Поділитися штампом»', () => {
  beforeEach(() => {
    window.localStorage.clear();
    profile.value = null;
  });

  const preview = async () => decodeURIComponent((await screen.findByRole('img', undefined, { timeout: 30_000 })).getAttribute('src')!);

  it('гість без ніка: картка країни, без поля «Мандрівник» і без перемикача', async () => {
    renderPage(<>{shareWindowSpec([stampEntry('evt_paris_2027')!], 'x').content}</>);
    const svg = await preview();
    expect(screen.getByRole('img').getAttribute('alt')).toContain('Франція · Новий рік о');
    for (const s of ['ШТАМП ОТРИМАНО', 'Франції', 'T2F&lt;FRA&lt;PARIS']) expect(svg).toContain(s);
    expect(svg).not.toContain('МАНДРІВНИК');
    expect(document.querySelector('[data-row="nick"]')).toBeNull();
    const wa = screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')!;
    expect(decodeURIComponent(wa)).toMatch(/Мій Новий рік 2027: Франція http.*\/country\//);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Завантажити зображення' })).toBeEnabled());
  });

  it('нік профілю - на картці, перемикач його прибирає й запам’ятовує вибір (той самий, що в маршруту)', async () => {
    profile.value = { nick: 'Оля', flagCode: 'UA' };
    renderPage(<>{shareWindowSpec([stampEntry('evt_kiritimati_2027')!], 'x').content}</>);
    const svg = await preview();
    for (const s of ['МАНДРІВНИК', '>Оля<', 'Кірітіматі']) expect(svg).toContain(s);
    fireEvent.click(screen.getByRole('switch', { name: 'Показувати мій нік (Оля) на картинці' }));
    expect(await preview()).not.toContain('МАНДРІВНИК');
    expect(window.localStorage.getItem('t2f-route-share-nick')).toBe('0');
  });
});

describe('картка кімнати', () => {
  const windows = (n: number) => ['Париж', 'Бандар-Сері-Бегаван', 'Фернанду-ді-Норонья', 'Ніамей'].slice(0, n).map((city) => ({ city, flag: undefined, image: undefined }));

  it.each([1, 2, 3, 4])('%i вікон: усі екрани горизонтальні, у рамі й не перетинаються', (n) => {
    for (const r of RATIOS) {
      const { frame, screens, cap } = roomCardLayout(r, n);
      expect(screens).toHaveLength(n);
      for (const s of screens) {
        expect(s.w / s.h, `${r} ${n}`).toBeGreaterThan(1.1);
        expect(s.x).toBeGreaterThanOrEqual(frame.x);
        expect(s.x + s.w).toBeLessThanOrEqual(frame.x + frame.w);
        expect(s.y + s.h + cap).toBeLessThanOrEqual(frame.y + frame.h);
      }
      const svg = roomPostcardSvg(r, windows(n), null, { title: 'Зустрічай 2027-й зі мною', line: `${n} вікна у світ` }, NO_ART);
      expect(svg.match(/data-room-window=/g)).toHaveLength(n);
      const ls = lines(svg);
      for (const x of ls) expect(x.right - x.left, x.text).toBeLessThanOrEqual(1000);
      for (const w of windows(n)) expect(ls.map((x) => x.text)).toContain(w.city);
      // Safari: розмиття у SVG-картинці ненадійне.
      expect(svg).not.toMatch(/feGaussianBlur|mix-blend-mode/);
    }
  });

  it('тло картки їде й у передстартову збірку (вона копіює лише названі теки public/)', () => {
    for (const src of Object.values(CARD_BG_SRC)) {
      expect(existsSync(`public${src}`)).toBe(true);
      expect(PUBLIC_ENTRIES).toContain(src.split('/')[1]);
    }
  });

  it('до свята: одна сцена без міста й рядок про першу північ', () => {
    const svg = roomPostcardSvg('story', [], { image: undefined }, { title: 'Зустрінемо', line: 'Новий рік разом', sub: 'Підзаголовок', caption: '31.12 · перша північ' }, NO_ART);
    const texts = lines(svg).map((x) => x.text);
    expect(texts).toEqual(expect.arrayContaining(['Зустрінемо', 'Новий рік разом', 'Підзаголовок', '31.12 · перша північ']));
    expect(svg).not.toContain('data-room-window');
  });
});
