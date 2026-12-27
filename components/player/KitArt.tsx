'use client';

/**
 * Сцени наборів країн у повному сайті (SPEC-22b: time2fest.com — еталон вигляду): сцена відліку сторінки країни й
 * головної, заглушки «Трансляція очікується» (плеєр, кімната), «Наступний штамп» паспорта, «Мій графік», режим вечірки —
 * та сама сцена, що на передстартовому сайті (`components/prelaunch/KitScene`, растр `RasterSceneArt`).
 *
 * Демо сцен не показує (`FULL_SITE_BUILD`) і не змінюється (перевірка `demo-unchanged`): компонент сцени — окремий
 * шматок (`next/dynamic`, без SSR), тож його стилі не входять у CSS сторінок. Файли сцен — у корені домену (`/scenes/…`,
 * `scripts/site/build.mjs`); `<img src="/scenes/…">` не залежить від `basePath` мовної збірки (`/uk`, `/es`, `/fr`).
 */
import dynamic from 'next/dynamic';
import type { CSSProperties, ReactNode } from 'react';
import { preload } from 'react-dom';
import { getData } from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import type { SceneFile } from '@/lib/prelaunch/kits';
import { kitSceneOfEvent, kitSceneOfZone } from '@/lib/scene/kitScene';
import { sceneImage, type SceneImage } from '@/lib/scene/sceneImage';

// Умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки: пакувальник обчислює її під час збирання й не
// бере шматок сцени (і його стилі) у демо й передстартову збірку.
const KitSceneLazy =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1'
    ? dynamic(() => import('@/components/prelaunch/KitScene').then((m) => m.KitScene), {
        ssr: false,
        // Поки вантажиться шматок сцени — скелетон сайту (відблиск; з `prefers-reduced-motion` — без нього) на місці
        // картинки; відлік і назва сцени вже видно поверх (2026-12-22).
        loading: () => <span aria-hidden="true" data-scene-wait="" className="t2f-shine absolute inset-0 overflow-hidden" />,
      })
    : null;

// Той самий шматок без заповнювача: під ним уже лежить картинка сцени зі статичного HTML (`kitArtFramed`), відблиск її б закрив.
const KitSceneQuiet =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1'
    ? dynamic(() => import('@/components/prelaunch/KitScene').then((m) => m.KitScene), { ssr: false, loading: () => null })
    : null;

// Рамка сцени в статичному HTML — лише вбудовані стилі: жодного нового правила в CSS сторінок (перевірка `demo-unchanged`).
// Вигляд — як у `RasterSceneArt` у рамці від 1:1 і ширшій (тло неба, `cover` праворуч, темний градієнт ліворуч).
const FRAME_BOX: CSSProperties = { position: 'absolute', inset: 0, overflow: 'hidden' };
const FRAME_IMG: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  maxWidth: 'none',
  objectFit: 'cover',
  objectPosition: 'right center',
};
const FRAME_SHADE: CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'linear-gradient(to right, rgb(8 10 26 / 0.62) 0%, rgb(8 10 26 / 0.38) 30%, rgb(8 10 26 / 0) 58%)',
};

/**
 * Сцена з рамкою в статичному HTML (2026-12-23, холодне відкриття на Fast 3G): растр сцени — звичайним `<img>` з тими самими
 * `src` / `srcSet` / `sizes`, що в `<link rel="preload">` (`sceneImage`), тож картинку видно ще до всього JS; поверх — та сама
 * сцена `KitScene`, що й досі (непрозоре тло неба `RasterSceneArt` повністю закриває рамку, тож після завантаження вигляд
 * не змінюється). Сцена не растрова — лише `KitScene`, як `kitArt`. Не повний сайт — `undefined`.
 */
export function kitArtFramed(scene: SceneFile | undefined, sizes: string): ReactNode {
  if (!KitSceneQuiet) return undefined;
  const r = scene?.wide?.raster ? sceneImage(scene, sizes) : null;
  return (
    <span aria-hidden="true" data-scene-frame="" style={FRAME_BOX}>
      {r ? (
        <span style={{ ...FRAME_BOX, background: scene?.wide?.sky ?? '#0c112b' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- статичний растр сцени (статичний експорт, без next/image) */}
          <img
            src={r.src}
            srcSet={r.srcSet}
            sizes={r.srcSet ? r.sizes : undefined}
            alt=""
            fetchPriority="high"
            style={FRAME_IMG}
          />
          <span style={FRAME_SHADE} />
        </span>
      ) : null}
      <KitSceneQuiet scene={scene} sizes={sizes} />
    </span>
  );
}

/** Сцена набору (немає сцени — синій прямокутник, як на передстартовому сайті); не повний сайт — `undefined`. */
export function kitArt(scene: SceneFile | undefined, sizes?: string): ReactNode {
  if (!KitSceneLazy) return undefined;
  return <KitSceneLazy scene={scene} {...(sizes ? { sizes } : {})} />;
}

/** Сцена події (сторінки її міста); не повний сайт — `undefined`. */
export function eventKitScene(eventId: string | undefined, data: Dataset = getData()): SceneFile | undefined {
  return FULL_SITE_BUILD && eventId ? kitSceneOfEvent(data, eventId) : undefined;
}

/**
 * Сцена набору мініатюрою картки («Зараз і далі», країни поясу; власник 2026-12-24: замість старої намальованої листівки) -
 * атрибути звичайного `<img>`. Сцени немає чи не повний сайт — `null`: лишається листівка.
 */
export function kitThumb(scene: SceneFile | undefined, sizes: string): SceneImage | null {
  return FULL_SITE_BUILD && scene ? sceneImage(scene, sizes) : null;
}

/** Сцена «країна + пояс»; не повний сайт — `undefined`. */
export function zoneKitScene(iso: string, zoneId: string, data: Dataset = getData()): SceneFile | undefined {
  return FULL_SITE_BUILD ? kitSceneOfZone(data, iso, zoneId) : undefined;
}

/**
 * Пропси сцени відліку (`CountdownScene`) зі сценою набору, як на передстартовій сторінці країни: готова сцена й широка
 * рамка (`artWide` — відлік у лівій колонці, пам'ятка праворуч). Сцени немає чи не повний сайт — `{}`: лишається
 * вбудована листівка.
 */
export function kitSceneProps(
  scene: SceneFile | undefined,
  sizes?: string,
  opts: { framed?: boolean } = {},
): { artNode?: ReactNode; artWide?: { sky?: string; water?: string } } {
  if (!scene || !KitSceneLazy) return {};
  // Сцена на місці плеєра (сторінка країни, ТБ, вікна кімнати) — видима: картинку просимо одразу, не чекаючи шматка сцени.
  if (sizes) preloadKitScene(scene, sizes);
  // `framed` — сцена плеєра: картинка вже в статичному HTML (`kitArtFramed`).
  const artNode = opts.framed && sizes ? kitArtFramed(scene, sizes) : kitArt(scene, sizes);
  return { artNode, ...(scene.wide ? { artWide: scene.wide } : {}) };
}

/**
 * `<link rel="preload" as="image" fetchpriority="high">` сцени (2026-12-22: на холодному відкритті сторінки країни й ТБ
 * сцена з'являлась через 5–8 с — запит картинки починався лише після всього JS і шматка сцени `next/dynamic`). Під час
 * серверного рендеру React кладе посилання в `<head>` статичного HTML, у браузері — одразу в `document.head`; повтор
 * тієї самої сцени React не дублює. `href` / `srcset` / `sizes` — ті самі, що в `<img>` сцени (`sceneImage`). Не повний
 * сайт — нічого.
 */
export function preloadKitScene(scene: SceneFile | undefined, sizes: string = '100vw', full: boolean = FULL_SITE_BUILD): void {
  if (!full || !scene) return;
  const img = sceneImage(scene, sizes);
  preload(img.src, {
    as: 'image',
    fetchPriority: 'high',
    ...(img.srcSet ? { imageSrcSet: img.srcSet, imageSizes: img.sizes } : {}),
  });
}
