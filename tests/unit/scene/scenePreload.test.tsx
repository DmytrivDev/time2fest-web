/**
 * Холодне відкриття сцен (2026-12-22): `<link rel="preload">` сцени з тими самими `href` / `srcset` / `sizes`, що в `<img>`
 * сцени, і `+` у назві файла як `%2B` (хостинг відповідав на `+` редиректом 307).
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { preloadKitScene } from '@/components/player/KitArt';
import { RasterSceneArt } from '@/components/prelaunch/RasterSceneArt';
import { rasterScene, type SceneFile } from '@/lib/prelaunch/kits';
import { sceneImage, sceneUrl } from '@/lib/scene/sceneImage';

const raster = rasterScene({ src: '/scenes/KI-utc+1400-wide.webp', small: '/scenes/KI-utc+1400-wide-sm.webp', width: 1920, height: 823, sky: '#000', water: '#111' } as never);

describe('sceneImage', () => {
  it('кодує «+» і дає srcset растру', () => {
    expect(sceneUrl('/scenes/NZ-utc+1345-wide.svg')).toBe('/scenes/NZ-utc%2B1345-wide.svg');
    expect(sceneImage(raster, '100vw')).toEqual({
      src: '/scenes/KI-utc%2B1400-wide.webp',
      srcSet: '/scenes/KI-utc%2B1400-wide-sm.webp 800w, /scenes/KI-utc%2B1400-wide.webp 1920w',
      sizes: '100vw',
    });
    const svg: SceneFile = { src: '/scenes/JP.svg', position: '50% 50%' };
    expect(sceneImage(svg, '100vw')).toEqual({ src: '/scenes/JP.svg' });
  });

  it('<img> растрової сцени — ті самі атрибути, що в preload', () => {
    const { container } = render(<RasterSceneArt scene={raster} sizes="40vw" />);
    const img = container.querySelector('img')!;
    const want = sceneImage(raster, '40vw');
    expect(img.getAttribute('src')).toBe(want.src);
    expect(img.getAttribute('srcset')).toBe(want.srcSet);
    expect(img.getAttribute('sizes')).toBe('40vw');
  });
});

describe('preloadKitScene', () => {
  function Probe({ full }: { full: boolean }) {
    preloadKitScene(raster, '100vw', full);
    return null;
  }

  it('повний сайт: preload картинки з високим пріоритетом і тим самим srcset', async () => {
    render(<Probe full />);
    await Promise.resolve();
    const link = document.head.querySelector<HTMLLinkElement>('link[rel="preload"][as="image"]');
    expect(link).not.toBeNull();
    expect(link!.getAttribute('fetchpriority')).toBe('high');
    expect(link!.getAttribute('imagesrcset')).toBe(sceneImage(raster, '100vw').srcSet);
    expect(link!.getAttribute('imagesizes')).toBe('100vw');
  });

  it('демо й передстарт — нічого', () => {
    document.head.querySelectorAll('link[rel="preload"]').forEach((l) => l.remove());
    render(<Probe full={false} />);
    expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
  });
});

describe('сцена в статичному HTML (холодне відкриття, обидва стани)', () => {
  it('серверний рендер: preloadKitScene кладе <link rel=preload fetchpriority=high imagesrcset> у HTML', async () => {
    const { renderToString } = await import('react-dom/server');
    function Page() {
      preloadKitScene(raster, '100vw', true);
      return <main>page</main>;
    }
    const html = renderToString(<Page />);
    expect(html).toMatch(/<link rel="preload"[^>]*as="image"/);
    expect(html).toContain('fetchPriority="high"');
    expect(html).toContain('imageSrcSet="/scenes/KI-utc%2B1400-wide-sm.webp 800w');
  });

  it('головна й /tv/: до першої півночі скрипт у HTML просить сцену першого поясу (та сама адреса, що в <img> обох станів)', async () => {
    const { firstSceneScript } = await import('@/components/scene/FirstSceneEarly');
    const { getData } = await import('@/lib/data/load');
    const { kitSceneOfZone } = await import('@/lib/scene/kitScene');
    const { siteData } = await import('@/lib/prelaunch/siteData');
    const { kitSceneFor } = await import('@/components/prelaunch/KitScene');
    void siteData;
    const data = getData();
    const first = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs)[0]!;
    const js = firstSceneScript('(max-width: 768px) 100vw, 70vw', data)!;
    expect(js).toContain(`Date.now()>=${first.midnightMs}`);
    const want = sceneImage(kitSceneOfZone(data, 'KI', first.id)!, '(max-width: 768px) 100vw, 70vw');
    expect(want.src).toMatch(/^\/scenes\/KI-utc%2B1400-wide\.webp\?v=[0-9a-f]{12}$/);
    expect(js).toContain(JSON.stringify(want.srcSet));
    // Передстарт (TvPrelaunch) бере сцену через модель передстарту — та сама адреса.
    const model = { countriesByIso: new Map([['KI', { main: { zoneId: first.id }, zones: [{ zoneId: first.id }] }]]) };
    expect(sceneImage(kitSceneFor(model as never, 'KI', first.id)!, '100vw').src).toBe(want.src);

    document.head.querySelectorAll('link[rel="preload"]').forEach((l) => l.remove());
    const realNow = Date.now;
    try {
      Date.now = () => first.midnightMs - 1;
      new Function(js)();
      const link = document.head.querySelector('link[rel="preload"][as="image"]')!;
      expect(link.getAttribute('href')).toBe(want.src);
      expect(link.getAttribute('imagesrcset')).toBe(want.srcSet);
      expect(link.getAttribute('fetchpriority')).toBe('high');
      link.remove();
      Date.now = () => first.midnightMs;
      new Function(js)();
      expect(document.head.querySelector('link[rel="preload"][as="image"]')).toBeNull();
    } finally {
      Date.now = realNow;
    }
  });
});
