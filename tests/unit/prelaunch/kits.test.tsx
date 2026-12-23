import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HowToCard } from '@/components/live/HowToCard';
import { kitIcon, rasterScene, SCENE_RASTER, sceneFile, sceneOf, unitKey } from '@/lib/prelaunch/kits';
import { describedIsos } from '@/lib/prelaunch/siteData';
import { renderWithApp } from '../_support/render';

// Набори «країна + пояс» (`docs/site/country-kit.md`): ключі, іконки, сцени, абзаци, точка фокусу фото.
describe('набори країн', () => {
  it('ключ одиниці — ISO@пояс', () => {
    expect(unitKey('BR', 'utc-0400')).toBe('BR@utc-0400');
  });

  it('іконка набору: відома — своя, невідома й порожня — undefined (наявний словник)', () => {
    expect(kitIcon('bell')).toBe('tradition-bell');
    expect(kitIcon('music')).toBe('tradition-music');
    expect(kitIcon('sun')).toBe('tradition-sun');
    expect(kitIcon('unknown-icon')).toBeUndefined();
    expect(kitIcon(undefined)).toBeUndefined();
  });

  it('сцена з файла: пояс, для головного — країна; чужий пояс і країна без файла — нічого', () => {
    // Адреси з версією `?v=<sha джерела>` (кеш сцен назавжди, 2026-12-22).
    // Усі одиниці — растр (scene2 з панелі, рішення власника 2026-12-18): webp 1920 і 800, кольори тла з растру.
    expect(sceneFile('BR', 'utc-0400', false)).toMatchObject({
      src: expect.stringMatching(/^\/scenes\/BR-utc-0400-wide\.webp\?v=[0-9a-f]{12}$/),
      position: 'right center',
      wide: {
        sky: expect.stringMatching(/^#[0-9a-f]{6}$/),
        water: expect.stringMatching(/^#[0-9a-f]{6}$/),
        raster: { small: expect.stringMatching(/^\/scenes\/BR-utc-0400-wide-sm\.webp\?v=[0-9a-f]{12}$/), width: 1920, height: 823 },
      },
    });
    expect(sceneFile('JP', 'utc+0900', true)).toMatchObject({ src: expect.stringMatching(/^\/scenes\/JP-wide\.webp\?v=[0-9a-f]{12}$/), position: 'right center' });
    expect(sceneFile('JP', 'utc+0900', false)).toBeUndefined();
    expect(sceneFile('BR', 'utc-0300', true)).toMatchObject({ src: expect.stringMatching(/^\/scenes\/BR-wide\.webp\?v=[0-9a-f]{12}$/) });
    expect(sceneFile('BR', 'utc-0300', false)).toBeUndefined();
    expect(sceneFile('US', 'utc-0500', false, 'new-england')).toMatchObject({ src: expect.stringMatching(/^\/scenes\/US-utc-0500-new-england-wide\.webp\?v=[0-9a-f]{12}$/) });
    expect(sceneFile('UM', 'utc-1100', true)).toMatchObject({ src: expect.stringMatching(/^\/scenes\/UM-wide\.webp\?v=[0-9a-f]{12}$/) });
    expect(sceneFile('ZZ', 'utc+0000', true)).toBeUndefined(); // країна без файла
  });

  it('растр покриває всі сцени index.json, і кожен webp лежить у content/prelaunch/scenes', () => {
    const dir = path.join(process.cwd(), 'content', 'prelaunch', 'scenes');
    const index = JSON.parse(readFileSync(path.join(dir, 'index.json'), 'utf8')) as { scenes: Record<string, unknown> };
    const keys = Object.keys(index.scenes);
    expect(keys.length).toBeGreaterThanOrEqual(303);
    expect(keys.filter((k) => !SCENE_RASTER[k])).toEqual([]);
    for (const k of keys) {
      const r = SCENE_RASTER[k]!;
      expect(existsSync(path.join(dir, path.basename(r.src))), r.src).toBe(true);
      expect(existsSync(path.join(dir, path.basename(r.small))), r.small).toBe(true);
    }
  });

  it('запис raster.json → сцена: webp, правий край, кольори й мала копія', () => {
    expect(rasterScene({ src: '/scenes/X.webp', small: '/scenes/X-sm.webp', width: 1920, height: 823, sky: '#111111', water: '#222222' })).toEqual({
      src: '/scenes/X.webp',
      position: 'right center',
      wide: { sky: '#111111', water: '#222222', raster: { small: '/scenes/X-sm.webp', width: 1920, height: 823 } },
    });
  });

  it('запис сцени: шлях 3:2 — верх по центру; широка — правий край і кольори тла; фокус 3:2 — свій', () => {
    expect(sceneOf('/scenes/NZ.svg')).toEqual({ src: '/scenes/NZ.svg', position: '50% 0%' });
    expect(sceneOf({ src: '/scenes/NZ.svg', position: { x: 40, y: 20 } })).toEqual({
      src: '/scenes/NZ.svg',
      position: '40% 20%',
    });
    expect(sceneOf({ src: '/scenes/NZ-wide.svg', wide: true, sky: '#111', water: '#222' })).toEqual(
      {
        src: '/scenes/NZ-wide.svg',
        position: 'right center',
        wide: { sky: '#111', water: '#222' },
      },
    );
    expect(sceneOf({ src: '/scenes/NZ-wide.svg', wide: true }).wide).toEqual({});
  });

  it('описані країни — без ключів поясів', () => {
    for (const locale of ['uk', 'en', 'es', 'fr'] as const) {
      const isos = describedIsos(locale);
      expect(isos).toContain('JP');
      expect(isos.some((k) => k.includes('@'))).toBe(false);
    }
  });
});

describe('HowToCard з набором', () => {
  const traditions = [
    { id: 't1', iconId: 'bell', title: 'Дзвони', text: 'Сто вісім ударів.' },
    { id: 't2', iconId: 'nope', title: 'Інше', text: 'Текст.' },
    { id: 't3', iconId: 'fireworks', title: 'Салют', text: 'Текст.' },
  ];

  it('розповідь ділиться на абзаци за порожнім рядком', () => {
    const { container } = renderWithApp(
      <HowToCard
        country="Японія"
        traditions={traditions}
        text={'Перший абзац.\n\nДругий абзац.'}
        variant="full"
      />,
    );
    expect(screen.getByText('Перший абзац.')).toBeInTheDocument();
    expect(screen.getByText('Другий абзац.')).toBeInTheDocument();
    expect(container.querySelectorAll('p').length).toBeGreaterThanOrEqual(2);
  });

  it('iconFor підміняє іконку; невідома — запасна з наявного словника', () => {
    const seen: (string | undefined)[] = [];
    renderWithApp(
      <HowToCard
        country="Японія"
        traditions={traditions}
        variant="full"
        iconFor={(id) => {
          seen.push(id);
          return kitIcon(id);
        }}
      />,
    );
    expect(seen).toEqual(expect.arrayContaining(['bell', 'nope', 'fireworks']));
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(3);
  });

  it('точка фокусу фото — object-position, без неї — без стилю', () => {
    const { container } = renderWithApp(
      <HowToCard
        country="Японія"
        traditions={traditions}
        variant="full"
        gallery={[
          { src: '/a.jpg', alt: 'a', author: 'x', license: 'CC0', position: { x: 50, y: 62 } },
        ]}
      />,
    );
    const img = container.querySelector('img[src="/a.jpg"]') as HTMLImageElement;
    expect(img.style.objectPosition).toBe('50% 62%');
  });
});

// SPEC-24 W22: ключ регіональної одиниці й сталість усіх чинних ключів.
describe('ключі одиниць (SPEC-24)', () => {
  it('unitKey: пояс — ISO@пояс, регіон — ISO@пояс@регіон', () => {
    expect(unitKey('US', 'utc-0500')).toBe('US@utc-0500');
    expect(unitKey('US', 'utc-0500', 'new-england')).toBe('US@utc-0500@new-england');
    expect(unitKey('US', 'utc-0500', undefined)).toBe('US@utc-0500');
  });

  it('усі чинні ключі контенту, медіа й сцен — або ISO, або ISO@пояс і розв’язуються тим самим unitKey', () => {
    const root = process.cwd();
    const rd = (p: string) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));
    const scenes = rd('content/prelaunch/scenes/index.json').scenes;
    const keys = [
      ...Object.keys(rd('data/prelaunch/content/uk.json')),
      ...Object.keys(rd('data/prelaunch/media.json').items)
        .filter((k) => k.startsWith('country:'))
        .map((k) => k.slice('country:'.length)),
      ...Object.keys(rd('content/prelaunch/scenes/index.json').scenes),
    ];
    expect(keys.length).toBeGreaterThan(50);
    for (const key of keys) {
      const [iso = '', zoneId, regionId] = key.split('@');
      if (!zoneId) continue; // ключ країни (`JP`) будує сторінка
      expect(unitKey(iso, zoneId, regionId)).toBe(key);
      expect(sceneFile(iso, zoneId, false, regionId) !== undefined).toBe(key in scenes);
    }
  });
});
