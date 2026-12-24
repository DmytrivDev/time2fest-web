/**
 * Картки «Відлік» (Росія, Білорусь і країни поясу без трансляції) показують фото місця, як картки решти країн, а не
 * намальовану листівку (рішення власника 2026-12-24).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ExpectedCards } from '@/components/prelaunch/ExpectedCards';
import { StreamCards, type CountdownCountry } from '@/components/live/StreamCards';
import { countryKit } from '@/lib/data/countryKit';
import { getData } from '@/lib/data/load';
import { countryPagesOf } from '@/lib/pages/countryPages';
import { renderApp, stubBrowserApis } from '../us1/render';

beforeAll(stubBrowserApis);
const data = getData();
const pagesOf = (iso: string) => countryPagesOf(data, data.countriesByIso.get(iso)!);
const PRE = Math.min(...data.zones.map((z) => z.midnightMs)) - 86_400_000;

describe('фото на картках «Відлік»', () => {
  const units = ['RU', 'BY'].flatMap((iso) => pagesOf(iso).map((page) => ({ iso, page, path: page.path })));

  it('Росія — усі 11 поясів, Білорусь — одна сторінка', () => {
    expect(units).toHaveLength(12);
  });

  it.each(units)('$path: власне фото, мітка «Відлік», без листівки', ({ iso, page }) => {
    const kit = countryKit(iso, page, 'uk', 'Місце', 'Країна');
    expect(kit.expectedKinds).toEqual(['countdown']);
    expect(kit.photo?.src).toBeTruthy();
    const { container } = renderApp(
      <ExpectedCards
        country="Країна"
        kinds={kit.expectedKinds}
        city="Місце"
        photo={kit.photo}
        illustrationId={data.countriesByIso.get(iso)!.illustrationId}
        midnightMs={data.zonesById.get(page.zoneId)!.midnightMs}
      />,
      PRE,
    );
    const card = container.querySelector('[data-expected-card="countdown"]')!;
    expect(card.querySelector('img')).toHaveAttribute('src', kit.photo!.src);
    expect(card.textContent).toContain('Відлік');
  });

  it('фото в кожного поясу Росії своє', () => {
    const src = pagesOf('RU').map((p) => countryKit('RU', p, 'uk', '', '').photo!.src);
    expect(new Set(src).size).toBe(11);
  });

  it('кожна сторінка каталогу: фото є для всіх інших країн поясу', () => {
    for (const c of data.countries)
      for (const p of countryPagesOf(data, c)) {
        const { zonePhotos } = countryKit(c.iso, p, 'uk', '', '');
        const others = data.countries.filter((x) => x.iso !== c.iso && x.zoneIds.includes(p.zoneId)).map((x) => x.iso);
        expect(Object.keys(zonePhotos).sort(), p.path).toEqual(others.sort());
      }
  }, 60_000);

  it('сусід поясу — фото саме цього поясу (UTC+2 → Калінінград), а без набору (демо) — листівка', () => {
    const ua = countryKit('UA', pagesOf('UA')[0]!, 'uk', '', '');
    const kaliningrad = countryKit('RU', pagesOf('RU').find((p) => p.zoneId === 'utc+0200')!, 'uk', '', '').photo!;
    expect(ua.zonePhotos.RU!.src).toBe(kaliningrad.src);
    const c: CountdownCountry = {
      iso: 'RU', name: 'Росія', flagCode: 'RU', illustrationId: 'generic', city: 'Калінінград', href: '/x/', midnightMs: PRE,
    };
    const cards = (photo?: CountdownCountry['photo']) =>
      renderApp(
        <StreamCards heading="h" rows={[]} currentStreamId={null} onSelect={() => undefined} countdown={[{ ...c, ...(photo ? { photo } : {}) }]} />,
        PRE,
      ).container.querySelector('[data-countdown-card="RU"]')!;
    expect(cards(ua.zonePhotos.RU).querySelector(`img[src="${kaliningrad.src}"]`)).not.toBeNull();
    expect(cards().querySelector(`img[src="${kaliningrad.src}"]`)).toBeNull();
  });
});
