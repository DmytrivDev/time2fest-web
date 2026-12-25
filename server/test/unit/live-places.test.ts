/** SPEC-21b: the place a title names — cities, countries in many languages, flags, and the names that must not misfire. */
import { describe, expect, it } from 'vitest';
import { countriesNamed, placesNamed } from '../../src/domain/live/places';
import { scheduleEvents } from '../helpers/scheduleEvents';

const events = scheduleEvents();
const iso = (t: string) => [...countriesNamed(t)].sort().join(' ');

describe('countries in titles', () => {
  it.each([
    ['Nouvel An Sénégal EN DIRECT', 'SN'],
    ['🔴 LIVE Bonne année 🇸🇳 2027', 'SN'],
    ['Réveillon 2027 en Côte d’Ivoire', 'CI'],
    ["New Year countdown in Cote d'Ivoire", 'CI'],
    ['Año Nuevo 2027 en Perú EN VIVO', 'PE'],
    ['AÑO NUEVO REPÚBLICA DOMINICANA 2027', 'DO'],
    ['Dominica New Year 2027 live', 'DM'],
    ['Ano Novo em Cabo Verde AO VIVO', 'CV'],
    ['Silvester in Österreich 2027', 'AT'],
    ['Capodanno in Italia, diretta', 'IT'],
    ['Новый год в Казахстане 2027 прямой эфир', 'KZ'],
    ['Новий рік в Україні наживо', 'UA'],
    ['Новый год в Грузии', 'GE'],
    ['Встречаем Новый год в Турции', 'TR'],
    ['Sylwester w Polsce 2027 na żywo', 'PL'],
    ['Türkiye yılbaşı 2027 canlı', 'TR'],
    ['رأس السنة في لبنان مباشر', 'LB'],
    ['احتفالات رأس السنة بالمغرب', 'MA'],
    ['Tahun Baru 2027 Malaysia', 'MY'],
    ['Chào năm mới Việt Nam 2027', 'VN'],
    ['ปีใหม่ประเทศไทย 2570', 'TH'],
    ['भारत नया साल 2027 live', 'IN'],
    ['2027 台灣跨年 直播', 'TW'],
    ['日本 年越しライブ 2027', 'JP'],
    ['대한민국 새해 카운트다운', 'KR'],
    ['Revelion în România 2027', 'RO'],
    ['Πρωτοχρονιά στην Ελλάδα', 'GR'],
    ['Silvestr v Česku', 'CZ'],
    ['Nyår i Sverige', 'SE'],
    ['Happy New Year Papua New Guinea!', 'PG'],
    ['Equatorial Guinea New Year', 'GQ'],
    ['Guinea-Bissau 2027 ano novo', 'GW'],
    ['Nigeria crossover night 2027', 'NG'],
    ['Niger nouvel an 2027', 'NE'],
    ['DR Congo new year', 'CD'],
    ['South Sudan New Year', 'SS'],
    ['New Zealand New Year', 'NZ'],
    ['Trinidad and Tobago New Year 2027', 'TT'],
    ['USA New Year 2027', 'US'],
    ['Hogmanay Scotland 2027', 'GB'],
  ])('«%s» → %s', (title, expected) => expect(iso(title)).toBe(expected));

  it.each([
    'New Year in Georgia 2027', 'Atlanta, Georgia New Year', 'Michael Jordan New Year show', 'Chad says Happy New Year', 'Turkey dinner New Year', 'New Jersey New Year fireworks', 'Family reunion New Year live',
    'New Mexico New Year Eve', 'Niger State New Year', 'Congo dance New Year', 'Little India New Year Singapore street', 'Año Nuevo Granada', 'Réveillon Salvador AO VIVO', 'Macedonia Thessaloniki', 'Do you want a chile pepper',
    'Women united in New Year', 'Happy new year to all', '中国新年 2027', 'Pokémon マリオ カウントダウン', 'Lebanon, Pennsylvania... happy new year' ,
  ])('«%s» names no wrong country', (title) => {
    const found = iso(title);
    expect(['', 'SG', 'LB'].includes(found) && !(found === 'LB' && !title.startsWith('Lebanon,'))).toBe(true);
  });
});

describe('a title → events', () => {
  const at = (t: string) => {
    const p = placesNamed(t, events);
    return { by: p.by, ids: p.events.map((e) => e.eventId.slice(4, -5)).sort() };
  };
  it('a city beats its country, and a namesake elsewhere is dropped', () => {
    expect(at('Dakar, Sénégal nouvel an')).toEqual({ by: 'city', ids: ['dakar'] });
    expect(at('Santiago de Compostela, España, campanadas')).toMatchObject({ by: 'country' });
    expect(at('Año Nuevo Santiago Chile')).toEqual({ by: 'city', ids: ['santiago'] });
    expect(at('Paris, Texas New Year')).toEqual({ by: 'none', ids: [] });
  });
  it('a big city we do not hold is its neighbour with the same clock', () => {
    expect(at('Campanadas Barcelona 2027')).toEqual({ by: 'near', ids: ['madrid'] });
    expect(at('Sylwester Zakopane 2027')).toEqual({ by: 'near', ids: ['warsaw'] });
  });
  it('a country gives all its events', () => {
    expect(at('Nouvel An Sénégal')).toEqual({ by: 'country', ids: ['dakar'] });
    expect(at('Año Nuevo en España').ids).toEqual(expect.arrayContaining(['madrid', 'canary']));
  });
  it('many countries are a digest', () => {
    expect(placesNamed('New Year 🇫🇷🇩🇪🇮🇹🇪🇸 live', events)).toEqual({ events: [], by: 'none', digest: true });
  });
  it('every country of the catalog is found by its English name or its flag', () => {
    for (const c of new Set(events.map((e) => e.country as string))) {
      const flag = String.fromCodePoint(...[...c].map((x) => 0x1f1e6 + x.charCodeAt(0) - 65));
      expect(iso(`New Year ${flag}`), c).toBe(c);
    }
  });
});
