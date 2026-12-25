/** Групи «Обрати трансляцію» і пріоритет режиму вечірки (рішення власника 2026-12-25). */
import { describe, expect, it } from 'vitest';
import type { StreamChain, StreamSource } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import { partyChain, partyRankOfChain, sourceGroup } from '@/lib/live/sourceRank';
import { sceneEventId, sceneIdOf } from '@/lib/live/sceneId';
import { sceneRowsForMidnight } from '@/lib/live/sceneRows';
import { pickPartyEvent } from '@/lib/tv/partyAir';

const NOW = Date.parse('2026-12-31T22:50:00Z');
const src = (id: string, p: Partial<StreamSource>): StreamSource =>
  ({ id, platform: 'youtube', videoId: id, url: '', kind: 'tv', title: { uk: id }, order: 0, status: 'live', embeddable: true, isLive: true, ...p }) as StreamSource;
const chain = (...sources: StreamSource[]): StreamChain => ({ eventId: 'e', sources }) as StreamChain;
const main = src('main', { kind: 'main', order: 0 });
const second = src('second', { kind: 'tv', order: 3 });
const tv = src('tv', { kind: 'tv', order: 500 });
const cam = src('cam', { kind: 'webcam', order: 1000 });
const fb = src('fb', { platform: 'facebook', url: 'https://www.facebook.com/video.php?v=1', order: 4 });

describe('групи списку', () => {
  it('основна — одна на місце, решта святкувань, ТБ і камери — додаткові', () => {
    const c = chain(cam, tv, second, main);
    expect(c.sources.filter((s) => sourceGroup(s, c, NOW) === 'main').map((s) => s.id)).toEqual(['main']);
  });
  it('країна з кількома містами: головна кожного міста; автопілот і режим вечірки беруть одну', () => {
    const city = (id: string, name: string, p: Partial<StreamSource>) =>
      src(id, { title: { uk: `${name} · Площа` }, city: { key: `cl:${name}`, name: { uk: name, en: name, es: name, fr: name } }, ...p });
    const c = chain(
      src('stgo', { kind: 'main', order: 0 }),
      src('stgo-tv', { order: 1 }),
      city('valpo', 'Valparaiso', { kind: 'main', order: 2 }),
      city('conce', 'Concepcion', { order: 3 }),
      city('conce-cam', 'Concepcion', { kind: 'webcam', order: 1000 }),
      src('stgo-2', { order: 4 }),
    );
    expect(c.sources.filter((s) => sourceGroup(s, c, NOW) === 'main').map((s) => s.id)).toEqual(['stgo', 'valpo', 'conce']);
    expect(partyChain(c, NOW, false).sources.map((s) => s.id)).toEqual(['stgo', 'stgo-tv', 'valpo', 'conce', 'stgo-2', 'conce-cam']);
    expect(partyRankOfChain(c, NOW, false)).toBe(1);
  });
  it('у місця лише запас — основної немає', () => {
    const c = chain(tv, cam);
    expect(c.sources.every((s) => sourceGroup(s, c, NOW) === 'extra')).toBe(true);
  });
  it('сцени: усі місця півночі, країна поточної трансляції перша, id — сцена події', () => {
    const data = getData();
    const paris = data.eventsById.get('evt_paris_2027')!;
    const rows = sceneRowsForMidnight(data, paris.midnightMs, 'DE');
    expect(rows).toHaveLength(data.events.filter((e) => e.midnightMs === paris.midnightMs).length);
    expect(rows[0]!.countryIso).toBe('DE');
    expect(rows.every((r) => sceneEventId(r.id) === r.eventId)).toBe(true);
    expect(sceneEventId('src_paris_1')).toBeNull();
    expect(sceneIdOf('evt_x')).toBe('scene:evt_x');
  });
});

describe('режим вечірки: головна → ТБ → вебкамера → Facebook → сцена', () => {
  it('порядок у ланцюжку; Facebook без згоди не береться', () => {
    expect(partyChain(chain(fb, cam, tv, main), NOW, true).sources.map((s) => s.id)).toEqual(['main', 'tv', 'cam', 'fb']);
    expect(partyChain(chain(fb, cam), NOW, false).sources.map((s) => s.id)).toEqual(['cam']);
    expect([chain(main), chain(tv), chain(cam), chain(fb), chain()].map((c) => partyRankOfChain(c, NOW, true))).toEqual([1, 2, 3, 4, 5]);
    expect(partyRankOfChain(chain(fb), NOW, false)).toBe(5);
  });
  it('серед місць півночі: місце з ТБ важливіше за популярніше з камерою', () => {
    const data = getData();
    const evs = data.eventsBySlot.find((s) => s.midnightMs === Date.parse('2026-12-31T23:00:00Z'))!.events;
    const paris = evs.find((e) => e.id === 'evt_paris_2027')!;
    const other = evs.find((e) => e.id !== paris.id)!;
    const chains = new Map([[paris.id, { ...chain(cam), eventId: paris.id }], [other.id, { ...chain(tv), eventId: other.id }]]);
    expect(pickPartyEvent(NOW, [paris, other], data.countriesByIso, chains, paris.id, false)?.event.id).toBe(other.id);
  });
});
