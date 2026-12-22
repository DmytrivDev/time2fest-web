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
import type { ReactNode } from 'react';
import { preload } from 'react-dom';
import { getData } from '@/lib/data/load';
import type { Dataset } from '@/lib/data/types';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import type { SceneFile } from '@/lib/prelaunch/kits';
import { kitSceneOfEvent, kitSceneOfZone } from '@/lib/scene/kitScene';
import { sceneImage } from '@/lib/scene/sceneImage';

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

/** Сцена набору (немає сцени — синій прямокутник, як на передстартовому сайті); не повний сайт — `undefined`. */
export function kitArt(scene: SceneFile | undefined, sizes?: string): ReactNode {
  if (!KitSceneLazy) return undefined;
  return <KitSceneLazy scene={scene} {...(sizes ? { sizes } : {})} />;
}

/** Сцена події (сторінки її міста); не повний сайт — `undefined`. */
export function eventKitScene(eventId: string | undefined, data: Dataset = getData()): SceneFile | undefined {
  return FULL_SITE_BUILD && eventId ? kitSceneOfEvent(data, eventId) : undefined;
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
export function kitSceneProps(scene: SceneFile | undefined, sizes?: string): { artNode?: ReactNode; artWide?: { sky?: string; water?: string } } {
  if (!scene || !KitSceneLazy) return {};
  // Сцена на місці плеєра (сторінка країни, ТБ, вікна кімнати) — видима: картинку просимо одразу, не чекаючи шматка сцени.
  if (sizes) preloadKitScene(scene, sizes);
  return { artNode: kitArt(scene, sizes), ...(scene.wide ? { artWide: scene.wide } : {}) };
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
