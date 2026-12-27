/**
 * Набори «країна + пояс» (конвеєр «Країни», `docs/site/country-kit.md`) у передстартовому сайті: ключ одиниці, іконки
 * традицій, сцени з файлів.
 */
import type { IconName } from '@/components/primitives/Icon';
import { pageUnitKey } from '@time2fest/rules/pages';
import scenesJson from '@/content/prelaunch/scenes/index.json';
import rasterJson from '@/content/prelaunch/scenes/raster.json';

/**
 * Ключ одиниці: `JP` (країна з одним поясом чи головний пояс) або `BR@utc-0400` (інший пояс багатопоясної країни);
 * регіон США, що не веде свій пояс, — `US@utc-0500@new-england` (SPEC-24). Ключ країни (`JP`) будує сторінка, не ця функція.
 */
export const unitKey = (iso: string, zoneId: string, regionId?: string) => pageUnitKey(iso, zoneId, regionId);

/** Іконки традицій наборів (13 від конвеєра, `Icon.tsx`; `sun` — перший схід сонця, KR і TW). Невідома — `undefined`: наявний словник `HowToCard`. */
const KIT_ICONS: Readonly<Record<string, IconName>> = {
  bell: 'tradition-bell',
  noodles: 'tradition-noodles',
  shrine: 'tradition-shrine',
  address: 'tradition-address',
  feast: 'tradition-feast',
  tree: 'tradition-tree',
  white: 'tradition-white',
  flower: 'tradition-flower',
  wave: 'tradition-wave',
  fireworks: 'tradition-fireworks',
  boat: 'tradition-boat',
  music: 'tradition-music',
  sun: 'tradition-sun',
  door: 'tradition-door',
  grapes: 'tradition-grapes',
  suitcase: 'tradition-suitcase',
  flame: 'tradition-flame',
  horseshoe: 'tradition-horseshoe',
  glass: 'tradition-glass',
  clock: 'tradition-clock',
  sunset: 'tradition-sunset',
  cliff: 'tradition-cliff',
  book: 'tradition-book',
  ladle: 'tradition-ladle',
  letter: 'tradition-letter',
  coin: 'tradition-coin',
  mask: 'tradition-mask',
  mistletoe: 'tradition-mistletoe',
  bicycle: 'tradition-bicycle',
  football: 'tradition-football',
  bird: 'tradition-bird',
  balloon: 'tradition-balloon',
};

export function kitIcon(iconId: string | undefined): IconName | undefined {
  return iconId ? KIT_ICONS[iconId] : undefined;
}

/**
 * Запис сцени в `index.json`: шлях (сцена 3:2), шлях із точкою фокусу (`position`, % кадру, як `object-position`) або
 * широка сцена 480×200 (`wide: true`; `sky` і `water` — кольори неба й води для вузької рамки, де під і над зоною листівки
 * лишається місце).
 */
export type SceneEntry =
  | string
  | { src: string; position?: { x: number; y: number }; wide?: false }
  | { src: string; wide: true; sky?: string; water?: string };

/** Сцени з файлів (`content/prelaunch/scenes/index.json`, збірка кладе їх у `/scenes/`). */
const SCENES = (scenesJson as { scenes: Record<string, SceneEntry> }).scenes;

/**
 * Типовий фокус сцени — верх по центру: рамка сцени ширша за 3:2 (на десктопі ≈ 2,15:1), і обрізка по центру зрізала б
 * верхівку пам'ятки; знизу сцени — земля, її не шкода.
 */
export const SCENE_FOCUS_DEFAULT = { x: 50, y: 0 } as const;

export interface SceneFile {
  src: string;
  /** Для `object-position`, напр. `50% 0%` (лише сцена 3:2). */
  position: string;
  /**
   * Широка сцена (SVG 480×200 чи растр): кадрування за правим краєм (`WideSceneArt`), кольори тла для вузької рамки;
   * `raster` — растрова сцена (`raster.json`): `src` — webp 1920, `raster.small` — webp 800 для `srcSet`.
   */
  wide?: { sky?: string; water?: string; raster?: WideSceneRaster };
}

/** Растрова сцена: мала копія для `srcSet` і розмір повної. */
export interface WideSceneRaster {
  small: string;
  width: number;
  height: number;
}

/** Запис `raster.json` (генерує `scripts/prelaunch/scene-raster.mjs` із затверджених `scene2` панелі). */
export interface RasterEntry {
  src: string;
  small: string;
  width: number;
  height: number;
  sky: string;
  water: string;
  /** sha1 джерела сцени (12 знаків) — версія адреси (`?v=`): нова сцена — нова адреса, стара лишається в кеші надовго. */
  sha?: string;
}

/**
 * Растрові сцени (Nano Banana 3; рішення власника 2026-12-17 — проба, 2026-12-18 — усі 303 одиниці): ключ як в
 * `index.json`. Є растр — сторінка, паспорт, графік, вечірка, кімната й картки «поділитись» показують його, SVG не
 * вантажиться (у збірку SVG іде лише для ключів без растру).
 */
export const SCENE_RASTER = (rasterJson as { scenes: Record<string, RasterEntry> }).scenes;

/** Растр → сцена: широка (кадрування за правим краєм), кольори верху неба й низу води растру для вузької рамки. */
export function rasterScene(r: RasterEntry): SceneFile {
  // Версія в адресі (2026-12-22): сцени кешуються надовго (`/scenes/*` у `_headers`), тож оновлена сцена набору має
  // прийти за новою адресою. Без `sha` — адреса як є.
  const v = r.sha ? `?v=${r.sha}` : '';
  return {
    src: `${r.src}${v}`,
    position: 'right center',
    wide: { sky: r.sky, water: r.water, raster: { small: `${r.small}${v}`, width: r.width, height: r.height } },
  };
}

/** Ключ набору сторінки в `index.json`, `raster.json` і `stamps.json` (сцена й печатка — тієї самої одиниці). */
export function sceneKey(iso: string, zoneId: string, mainZone: boolean, regionId?: string): string | undefined {
  const unit = unitKey(iso, zoneId, regionId);
  return SCENES[unit] ? unit : mainZone && SCENES[iso] ? iso : undefined;
}

/**
 * Сцена одиниці з файла: спершу поясу (`BR@utc-0400`; з `regionId` — регіону, `US@utc-0500@new-england`), для головного поясу — і країни (`JP`). Немає — `undefined`
 * (тоді вбудована сцена `PostcardArt`, якщо є, або сторінка без сцени).
 */
export function sceneFile(iso: string, zoneId: string, mainZone: boolean, regionId?: string): SceneFile | undefined {
  const key = sceneKey(iso, zoneId, mainZone, regionId);
  if (!key) return undefined;
  const raster = SCENE_RASTER[key];
  return raster ? rasterScene(raster) : sceneOf(SCENES[key]!);
}

/** Запис `index.json` → сцена для сторінки (окремо — для тестів формату). */
export function sceneOf(entry: SceneEntry): SceneFile {
  if (typeof entry !== 'string' && entry.wide) {
    return {
      src: entry.src,
      position: 'right center',
      wide: {
        ...(entry.sky ? { sky: entry.sky } : {}),
        ...(entry.water ? { water: entry.water } : {}),
      },
    };
  }
  const { src, position } = typeof entry === 'string' ? { src: entry, position: undefined } : entry;
  const p = position ?? SCENE_FOCUS_DEFAULT;
  return { src, position: `${p.x}% ${p.y}%` };
}
