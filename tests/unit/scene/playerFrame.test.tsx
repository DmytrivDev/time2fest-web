/**
 * Рамка плеєра в статичному HTML святкового стану (2026-12-23, Fast 3G + CPU 4×: сцену було видно лише через 9–19 с — сцену,
 * відлік і назву малював лише JS). Тепер серверний HTML уже має `<img>` сцени (ті самі `srcset` / `sizes`, що в preload),
 * назву з прапором і заповнювач відліку без цифр; головна й `/tv/` — сцену першого поясу, правильну до першої півночі.
 */
import { readFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { firstFrameScript } from '@/components/player/KitArt';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { firstSceneScript } from '@/components/scene/FirstSceneEarly';
import { TvScreen } from '@/components/tv/TvScreen';
import { getData } from '@/lib/data/load';
import { countryHref } from '@/lib/live/countryHref';
import { BroadcastController, type AirPlace } from '@/lib/player/BroadcastController';
import { PlayerProvider } from '@/lib/player/PlayerProvider';
import { firstFace, firstFrame } from '@/lib/scene/firstFace';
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

describe('головна: рамка першого поясу', () => {
  const frame = firstFrame(data)!;
  const html = renderToString(
    wrap(
      <PlayerProvider>
        <PlayerBlock mode="broadcast" ready={false} phase={null} current={null} next={null} frameFirst={frame} />
      </PlayerProvider>,
      frame.before - 9 * DAY,
    ),
  );

  it('обличчя першого поясу — Кірітіматі; у HTML назва, прапор, заповнювач і <img> без src (його ставить скрипт)', () => {
    expect(frame.place.event.countryIso).toBe('KI');
    expect(frame.before).toBe(firstFace(data)!.firstMidnightMs);
    expect(html).toContain(`${frame.place.country!.name.uk} · `);
    expect(html).toContain('data-scene-countdown="pending"');
    expect(html).toContain('data-first-frame=""');
    const img = /<img[^>]*data-first-scene-img=""[^>]*>/.exec(html)?.[0];
    expect(img).toBeTruthy();
    expect(attr(img!, 'src')).toBeNull();
    // Сцену першого поясу не просить React (вона правильна лише до першої півночі): preload — лише скрипт `FirstSceneEarly`.
    expect(html).not.toMatch(/<link rel="preload"[^>]*KI-utc/);
  });

  it('скрипт рамки: до першої півночі — ті самі srcset/sizes, що в preload; після — рамку ховає, картинки немає', () => {
    const scene = kitSceneOfEvent(data, frame.place.event.id)!;
    const want = sceneImage(scene, '100vw');
    const js = firstFrameScript(want, { before: frame.before });
    const preload = firstSceneScript('100vw', data)!;
    expect(preload).toContain(JSON.stringify(want.srcSet));
    const realNow = Date.now;
    try {
      document.body.innerHTML = '<section data-scene=""><span data-first-frame=""><img data-first-scene-img=""><script></script></span></section>';
      const img = document.querySelector('img')!;
      const run = () => new Function('document', 'window', 'matchMedia', js.replace('document.currentScript', 'document.querySelector("script")'))(document, window, window.matchMedia);
      Date.now = () => frame.before - 1;
      run();
      expect(img.getAttribute('srcset')).toBe(want.srcSet);
      expect(img.getAttribute('sizes')).toBe('100vw');
      expect(img.getAttribute('src')).toBe(want.src);
      img.removeAttribute('src');
      img.removeAttribute('srcset');
      Date.now = () => frame.before;
      run();
      expect(img.getAttribute('src')).toBeNull();
      const style = [...document.head.querySelectorAll('style')].map((s) => s.textContent).join('');
      expect(style).toContain('[data-scene]:has([data-first-frame]){visibility:hidden}');
    } finally {
      Date.now = realNow;
      document.head.querySelectorAll('style').forEach((s) => s.remove());
      document.body.innerHTML = '';
    }
  });
});

describe('/tv/: на телефоні сцени немає', () => {
  it('preload сцени першого поясу — з media (min-width: 768px); сторінка передає TV_MEDIA', () => {
    const js = firstSceneScript('(max-width: 768px) 100vw, 70vw', data, TV_MEDIA)!;
    expect(TV_MEDIA).toBe('(min-width: 768px)');
    expect(js).toContain(`l.setAttribute("media",${JSON.stringify(TV_MEDIA)})`);
    for (const page of ['app/tv/page.tsx', 'app/[locale]/tv/page.pl.tsx']) {
      expect(readFileSync(page, 'utf8')).toMatch(/<FirstSceneEarly[^>]*media=\{TV_MEDIA\}/);
    }
    // Головна — без media: сцену там видно на будь-якому екрані.
    expect(firstSceneScript('100vw', data)).not.toContain('"media"');
  });

  it('рамка першого поясу на /tv/ ставить картинку лише там, де екран вечірки видно', () => {
    const frame = firstFrame(data)!;
    const want = sceneImage(kitSceneOfEvent(data, frame.place.event.id)!, '(max-width: 768px) 100vw, 70vw');
    expect(firstFrameScript(want, { before: frame.before, media: TV_MEDIA })).toContain(`matchMedia(${JSON.stringify(TV_MEDIA)}).matches`);
  });

  it('статичний HTML /tv/ уже має екран вечірки з рамкою сцени й масштабом вікна; телефон його ховає', () => {
    const frame = firstFrame(data)!;
    const html = renderToString(
      wrap(
        <PlayerProvider>
          <BroadcastController>
            <TvScreen />
          </BroadcastController>
        </PlayerProvider>,
        frame.before - 9 * DAY,
      ),
    );
    expect(html).toContain('data-tv-root=""');
    expect(html).toContain('data-first-scene-img=""');
    expect(html).toContain(`${frame.place.country!.name.uk} · `);
    expect(html).toContain("--tv-s");
    expect(html).toMatch(/@media \(max-width: 767\.98px\)\{\[data-tv-stage\]\{display:none\}\}/);
  });
});
