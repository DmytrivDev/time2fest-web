/**
 * Рішення власника 2026-12-22 (раунд 7):
 * - сцена плеєра до першої півночі: «очікується» (`expected`) - однаково для сцени без джерела й сцени, де джерело в
 *   даних «очікується» (Токіо): «трансляції - з 31 грудня» + «Ближче до святкування…», не «немає» + «почнеться сама»;
 * - «зараз» / «свято триває» - лише з першої півночі сезону; до неї перший пояс - «Далі», паспорт - «свято попереду».
 */
import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { captionPhase } from '@time2fest/rules/time';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { PlayerHost } from '@/components/player/PlayerHost';
import { getData } from '@/lib/data/load';
import { countryHref } from '@/lib/live/countryHref';
import { festStartAt, isFestRunning } from '@/lib/live/festOver';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider } from '@/lib/player/PlayerProvider';
import { preStartSceneStatus } from '@/lib/player/sceneAhead';
import { broadcastInfo } from '@/lib/prelaunch/broadcastStatus';
import { scheduleZoneState, siteZoneState } from '@/lib/schedule/zoneState';
import expected from '@/content/prelaunch/expected-streams.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import uk from '@/messages/uk.json';
import { stubBrowserApis, wrap } from '../us1/render';

const data = getData();
const DAY = 24 * 3_600_000;
const first = festStartAt(data);
const BEFORE = first - 8 * DAY;

beforeAll(() => stubBrowserApis());

function placeOf(eventId: string): AirPlace {
  const event = data.eventsById.get(eventId)!;
  const country = data.countriesByIso.get(event.countryIso);
  return { event, city: data.citiesById.get(event.cityId), country, href: country ? countryHref(country, { eventId }) : null };
}

describe('сцена до першої півночі: усі пари «очікується»', () => {
  const pairs = Object.entries((expected as { kinds: Record<string, string[]> }).kinds)
    .filter(([, kinds]) => kinds.length > 0)
    .map(([key]) => key.split(':') as [string, string]);

  it('у даних 52 пари «очікується», серед них Японія', () => {
    expect(pairs.length).toBe(52);
    expect(pairs.some(([iso]) => iso === 'JP')).toBe(true);
  });

  it('кожна пара - підпис «очікується» і для сцени без джерела, і для сцени з джерелом, що «очікується»', () => {
    for (const [iso, zoneId] of pairs) {
      expect(broadcastInfo(iso, zoneId).status, `${iso}:${zoneId}`).toBe('expected');
      for (const kind of ['countdown-scene', 'expected-scene'])
        expect(preStartSceneStatus(kind, { countryIso: iso, zoneId }, BEFORE, { full: true }), `${iso}:${zoneId} ${kind}`).toBe('expected');
    }
  });

  it('з першої півночі, у режимі відліку, в демо й до гідратації - підпис як був', () => {
    const p = { countryIso: 'JP', zoneId: 'utc+0900' };
    expect(preStartSceneStatus('expected-scene', p, first, { full: true })).toBeNull();
    expect(preStartSceneStatus('expected-scene', p, BEFORE, { full: true, countdownMode: true })).toBeNull();
    expect(preStartSceneStatus('expected-scene', p, BEFORE, { full: false })).toBeNull();
    expect(preStartSceneStatus('expected-scene', p, 0, { full: true })).toBeNull();
    expect(preStartSceneStatus('waiting', p, BEFORE, { full: true })).toBeNull();
  });

  it('Токіо (джерело «очікується»): як Бразилія - «трансляції - з 31 грудня» і «Ближче до святкування…»', () => {
    const current = placeOf('evt_tokyo_2027');
    const { container } = render(
      wrap(
        <PlayerProvider>
          <main>
            <PlayerBlock
              mode="remote"
              dock
              ready
              videoArea="expected-scene"
              phase={captionPhase(BEFORE, current.event, 'remote', null)}
              current={current}
              next={null}
              timeZone="Europe/Kyiv"
            />
          </main>
          <PlayerHost />
        </PlayerProvider>,
        BEFORE,
      ),
    );
    const area = container.querySelector('[data-video-area="expected-scene"]')!;
    expect(area).not.toBeNull();
    expect(area).toHaveTextContent('Сцена відліку Time2Fest · трансляції - з 31 грудня');
    expect(area).toHaveTextContent('Ближче до святкування тут з’явиться трансляція.');
    expect(area).not.toHaveTextContent('трансляції тут немає');
    expect(area).not.toHaveTextContent('почнеться сама');
  });
});

describe('«зараз» і «свято триває» - з першої півночі сезону', () => {
  const zones = data.zones;
  const ki = data.zonesById.get('utc+1400')!;
  const second = [...zones].sort((a, b) => a.midnightMs - b.midnightMs).find((z) => z.midnightMs > ki.midnightMs)!;

  it('перша північ сезону - Кірітіматі', () => {
    expect(first).toBe(ki.midnightMs);
  });

  it('до першої півночі (святковий стан о 00:00 UTC уже ввімкнено) Кірітіматі - «Далі», решта - попереду', () => {
    for (const at of [BEFORE, Date.UTC(2026, 11, 31, 0, 0), first - 60_000]) {
      expect(siteZoneState(at, ki, zones)).toBe('next');
      expect(siteZoneState(at, second, zones)).toBe('future');
      expect(isFestRunning(at, data)).toBe(false);
    }
    expect(scheduleZoneState(first - 60_000, ki, zones)).toBe('next');
  });

  it('з першої півночі - «зараз» (як правила часу), свято триває', () => {
    expect(siteZoneState(first, ki, zones)).toBe('live');
    expect(siteZoneState(first, second, zones)).toBe('next');
    expect(isFestRunning(first, data)).toBe(true);
    expect(isFestRunning(0, data)).toBe(false);
  });

  it('паспорт: «свято попереду» в обох станах і 4 мовами', () => {
    expect(uk.passport.seasonLineAhead).toBe('{country} · Сезон {season} · свято попереду');
    expect(uk.passport.seasonLineAheadNoFlag).toBe('Сезон {season} · свято попереду');
    for (const m of [uk, en, es, fr]) {
      expect(m.passport.seasonLineAhead).toBe(m.prelaunch.overrides.passport.seasonLine);
      expect(m.passport.seasonLineAheadNoFlag).toBe(m.prelaunch.overrides.passport.seasonLineNoFlag);
    }
  });
});
