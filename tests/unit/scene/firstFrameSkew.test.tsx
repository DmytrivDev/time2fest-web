/**
 * Рамка першого поясу (головна, `/tv/`) і неправильний годинник пристрою (2026-12-23). Скрипт у статичному HTML вирішує за
 * годинником пристрою (`Date.now()`): до першої півночі — ставить сцену Кірітіматі, після — ховає рамку. Після JS сайт
 * живе за серверним часом (`TimeSource`, `/api/time`): React ставить сцену справжнього місця ефіру й знімає `data-first-frame`
 * (а з ним — правило, що ховає рамку). Ні чужої сцени, ні порожнього плеєра.
 */
import { act } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { firstFrameScript } from '@/components/player/KitArt';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { getData } from '@/lib/data/load';
import { countryHref } from '@/lib/live/countryHref';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider } from '@/lib/player/PlayerProvider';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { firstFrame } from '@/lib/scene/firstFace';
import { kitSceneOfEvent } from '@/lib/scene/kitScene';
import { sceneImage } from '@/lib/scene/sceneImage';
import { stubBrowserApis, wrap } from '../us1/render';

const data = getData();
const DAY = 24 * 3_600_000;
const frame = firstFrame(data)!;

function placeOf(eventId: string): AirPlace {
  const event = data.eventsById.get(eventId)!;
  const country = data.countriesByIso.get(event.countryIso)!;
  return { event, city: data.citiesById.get(event.cityId), country, href: countryHref(country, { eventId }) };
}

/** Головна: до часу — рамка першого поясу; час (серверний) відомий — місце ефіру `air`. */
function Home({ air }: { air: AirPlace }) {
  // Час стає відомим після гідратації (як `/api/time`): до того — `null`, потім місце ефіру за серверним часом.
  const [current, setCurrent] = useState<AirPlace | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setCurrent(air), 0);
    return () => clearTimeout(id);
  }, [air]);
  return (
    <PlayerProvider>
      <PlayerBlock mode="broadcast" ready={current !== null} phase={null} current={current} next={null} frameFirst={frame} />
    </PlayerProvider>
  );
}

/** Статичний HTML → скрипт рамки з годинником пристрою `deviceNow` → гідратація; повертає контейнер і помилки консолі. */
async function openWithDeviceClock(air: AirPlace, deviceNow: number, serverNow: number) {
  const ui = wrap(<Home air={air} />, serverNow);
  const container = document.createElement('div');
  container.innerHTML = renderToString(ui);
  document.body.appendChild(container);
  const script = container.querySelector<HTMLScriptElement>('[data-scene-frame] script')!;
  expect(script, 'frame script in the static HTML').not.toBeNull();
  const realNow = Date.now;
  try {
    Date.now = () => deviceNow;
    new Function('__s', script.textContent!.replace('document.currentScript', '__s'))(script);
  } finally {
    Date.now = realNow;
  }
  const errors: string[] = [];
  const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a.map(String).join(' ')));
  const beforeHydration = {
    src: container.querySelector('img[data-first-scene-img]')?.getAttribute('src') ?? null,
    hidden: [...document.head.querySelectorAll('style')].some((s) => s.textContent?.includes('[data-first-frame]')),
  };
  await act(async () => {
    hydrateRoot(container, ui);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
  spy.mockRestore();
  return { container, errors, beforeHydration };
}

/** `<img>` рамки сцени в плеєрі (та сама, що була в HTML). */
const frameImg = (c: HTMLElement) => c.querySelector<HTMLImageElement>('[data-scene-frame] img');

beforeAll(() => stubBrowserApis());
afterEach(() => {
  document.body.innerHTML = '';
  document.head.querySelectorAll('style').forEach((s) => s.remove());
});

describe('рамка першого поясу й годинник пристрою', () => {
  const ki = frame.place;
  const kiScene = sceneImage(kitSceneOfEvent(data, ki.event.id)!, '100vw');
  // Другий пояс сезону: справжнє місце ефіру, коли перша північ уже минула.
  const second = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[1]!;
  const next = placeOf(zoneRepresentative(data, second.id)!.id);
  const nextScene = sceneImage(kitSceneOfEvent(data, next.event.id)!, '100vw');

  it('годинник пристрою відстає (каже «до першої півночі», насправді — після): сцена Кірітіматі, після JS — сцена справжнього місця', async () => {
    expect(nextScene.src).not.toBe(kiScene.src);
    const serverNow = frame.before + 30 * 60_000;
    const { container, errors, beforeHydration } = await openWithDeviceClock(next, frame.before - DAY, serverNow);
    // До JS: скрипт поставив сцену першого поясу (за годинником пристрою), рамку не ховав.
    expect(beforeHydration).toEqual({ src: kiScene.src, hidden: false });
    // Після JS (серверний час): сцена й назва справжнього місця, рамка першого поясу знята.
    const img = frameImg(container)!;
    expect(img.getAttribute('src')).toBe(nextScene.src);
    expect(img.getAttribute('srcset')).toBe(nextScene.srcSet);
    expect(img.getAttribute('sizes')).toBe('100vw');
    expect(container.querySelector('[data-first-frame]')).toBeNull();
    expect(container.querySelector('[data-scene] h2')?.textContent).toContain(next.country!.name.uk);
    expect(container.querySelector('[data-scene] h2')?.textContent).not.toContain(ki.country!.name.uk);
    expect(errors.filter((e) => /hydrat|did not match/i.test(e))).toEqual([]);
  });

  it('годинник пристрою поспішає (каже «після», насправді — до): рамку сховано, після JS — сцена Кірітіматі видима', async () => {
    const serverNow = frame.before - 9 * DAY;
    const { container, errors, beforeHydration } = await openWithDeviceClock(ki, frame.before + DAY, serverNow);
    // До JS: картинка першого поясу вже в HTML (2026-12-23), але правило ховає рамку.
    expect(beforeHydration).toEqual({ src: kiScene.src, hidden: true });
    // Після JS: `data-first-frame` знято — правило більше нічого не ховає; картинку поставив React.
    expect(container.querySelector('[data-first-frame]')).toBeNull();
    expect(container.querySelector('[data-scene]:has([data-first-frame])')).toBeNull();
    const img = frameImg(container)!;
    expect(img.getAttribute('src')).toBe(kiScene.src);
    expect(img.getAttribute('srcset')).toBe(kiScene.srcSet);
    expect(container.querySelector('[data-scene] h2')?.textContent).toContain(ki.country!.name.uk);
    expect(errors.filter((e) => /hydrat|did not match/i.test(e))).toEqual([]);
  });

  it('годинник правильний: скрипт і серверний час кажуть одне й те саме — та сама картинка, жодних перестановок', async () => {
    const serverNow = frame.before - 9 * DAY;
    const { container, beforeHydration } = await openWithDeviceClock(ki, serverNow, serverNow);
    expect(beforeHydration.src).toBe(kiScene.src);
    expect(frameImg(container)!.getAttribute('src')).toBe(kiScene.src);
    expect(firstFrameScript(kiScene, { before: frame.before })).toContain(`Date.now()>=${frame.before}`);
  });
});
