/**
 * Рамка плеєра в статичному HTML святкового стану (2026-12-23, Fast 3G + CPU 4×: сцену було видно лише через 9–19 с — сцену,
 * відлік і назву малював лише JS). Тепер серверний HTML уже має `<img>` сцени (ті самі `srcset` / `sizes`, що в preload),
 * назву з прапором і заповнювач відліку без цифр. Головна й `/tv/` — скелетон: місце ефіру вирішує час (2026-12-27).
 */
import { readFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { firstSceneScript } from '@/components/scene/FirstSceneEarly';
import { TvScreen } from '@/components/tv/TvScreen';
import { getData } from '@/lib/data/load';
import { countryHref } from '@/lib/live/countryHref';
import { BroadcastController, type AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider } from '@/lib/player/PlayerProvider';
import { firstFace } from '@/lib/scene/firstFace';
import { kitSceneOfEvent } from '@/lib/scene/kitScene';
import { sceneImage } from '@/lib/scene/sceneImage';
import { TV_MEDIA } from '@/lib/tv/tvScale';
import { stubBrowserApis, wrap } from '../us1/render';

// `/tv/` без маршрутизатора застосунку (серверний рендер у тесті).
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} }),
}));

const data = getData();
const DAY = 24 * 3_600_000;

function placeOf(eventId: string): AirPlace {
  const event = data.eventsById.get(eventId)!;
  const country = data.countriesByIso.get(event.countryIso)!;
  return { event, city: data.citiesById.get(event.cityId), country, href: countryHref(country, { eventId }) };
}

/** Атрибут тегу з HTML React (`srcSet`, `imageSrcSet`…), з розкодованими `&amp;`. */
function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1]!.replace(/&amp;/g, '&') : null;
}

beforeAll(() => stubBrowserApis());

describe('сторінка країни: рамка плеєра в статичному HTML (святковий стан)', () => {
  const tokyo = placeOf('evt_tokyo_2027');
  // Так само, як `CountryLive`: до гідратації час невідомий (`ready` = false), місце сторінки відоме й без часу.
  const html = renderToString(
    wrap(
      <PlayerProvider>
        <PlayerBlock mode="remote" ready={false} phase={null} current={tokyo} next={null} hideActions />
      </PlayerProvider>,
      tokyo.event.midnightMs - 9 * DAY,
    ),
  );
  const scene = kitSceneOfEvent(data, tokyo.event.id)!;
  const want = sceneImage(scene, '100vw');

  it('<img> сцени, назва з прапором і заповнювач відліку без цифр', () => {
    const img = /<img[^>]*src="\/scenes\/JP-wide\.webp[^"]*"[^>]*>/.exec(html)?.[0];
    expect(img, 'scene <img> in the HTML').toBeTruthy();
    expect(attr(img!, 'src')).toBe(want.src);
    expect(html).not.toMatch(/data-video-area="loading"[^>]*>\s*<[^>]*data-skeleton/);
    expect(html).toContain(`${tokyo.country!.name.uk} · `);
    expect(html).toMatch(new RegExp(`<img[^>]*src="[^"]*/flags/[^"]*${tokyo.country!.flagCode.toLowerCase()}\\.svg"`));
    const pending = /data-scene-countdown="pending"[\s\S]*?<\/div>/.exec(html)?.[0];
    expect(pending, 'countdown placeholder').toBeTruthy();
    // Підпис «До півночі» — так; цифр (застарілого відліку) — ні.
    expect(pending!.replace(/<[^>]+>/g, '')).not.toMatch(/\d/);
    expect(html).not.toContain('data-scene-countdown=""');
  });

  it('preload і <img> сцени — однакові srcset і sizes (одна картинка на екран)', () => {
    const link = /<link rel="preload"[^>]*as="image"[^>]*imageSrcSet="[^"]*JP-wide[^>]*>/.exec(html)?.[0];
    const img = /<img[^>]*src="\/scenes\/JP-wide\.webp[^"]*"[^>]*>/.exec(html)![0];
    expect(link, 'scene preload in the HTML').toBeTruthy();
    expect(attr(link!, 'imageSrcSet')).toBe(attr(img, 'srcSet'));
    expect(attr(link!, 'imageSizes')).toBe(attr(img, 'sizes'));
    expect(attr(img, 'srcSet')).toBe(want.srcSet);
    expect(attr(img, 'sizes')).toBe('100vw');
  });
});

describe('головна: поки час невідомий — скелетон, а не сцена Кірітіматі (власник 2026-12-27)', () => {
  const render = (current: AirPlace | null) =>
    renderToString(
      wrap(
        <PlayerProvider>
          <PlayerBlock mode="broadcast" ready={false} phase={null} current={current} next={null} />
        </PlayerProvider>,
        firstFace(data)!.firstMidnightMs - 9 * DAY,
      ),
    );

  it.each([
    ['місце невідоме', null],
    ['місце відоме, відео ще вантажиться', placeOf('evt_paris_2027')],
  ])('%s', (_name, current) => {
    const html = render(current);
    expect(html).toMatch(/data-video-area="loading"[^>]*>\s*<[^>]*data-variant="player"/);
    expect(html).not.toContain('data-scene=');
    expect(html).not.toContain('/scenes/');
  });
});

describe('/tv/: на телефоні сцени немає', () => {
  it('preload сцени першого поясу — з media (min-width: 768px); сторінка передає TV_MEDIA', () => {
    const js = firstSceneScript('(max-width: 768px) 100vw, 70vw', data, TV_MEDIA)!;
    expect(TV_MEDIA).toBe('(min-width: 768px)');
    expect(js).toContain(`l.setAttribute("media",${JSON.stringify(TV_MEDIA)})`);
    expect(readFileSync('app/tv/page.tsx', 'utf8')).toMatch(/<FirstSceneEarly[^>]*media=\{TV_MEDIA\}/);
    // Без `media` атрибута немає.
    expect(firstSceneScript('100vw', data)).not.toContain('"media"');
  });

  it('статичний HTML /tv/ уже має екран вечірки зі скелетоном плеєра й масштабом вікна; телефон його ховає', () => {
    const html = renderToString(
      wrap(
        <PlayerProvider>
          <BroadcastController>
            <TvScreen />
          </BroadcastController>
        </PlayerProvider>,
        firstFace(data)!.firstMidnightMs - 9 * DAY,
      ),
    );
    expect(html).toContain('data-tv-root=""');
    expect(html).toContain('data-variant="player"');
    expect(html).not.toContain('KI-utc');
    expect(html).toContain("--tv-s");
    expect(html).toMatch(/@media \(max-width: 767\.98px\)\{\[data-tv-stage\]\{display:none\}\}/);
  });
});
