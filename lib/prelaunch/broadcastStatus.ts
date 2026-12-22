/**
 * Статус трансляції країни в поясі — **одне джерело** для всього передстартового сайту (пакет 6.7, рішення власника
 * 2026-12-05): панель поясу в «Моєму графіку», вікно додавання й заміни, слайдер «Розклад свята» головної, «Трансляції ·
 * <країна>» на сторінці країни, вікно країни на мапі.
 *
 * Дві окремі речі:
 * 1. **Статус:** `expected` — «Трансляція очікується» (є підстави: перевірене джерело в `content/prelaunch/expected-streams.json`,
 *    яке генерує `scripts/prelaunch/gen-expected.mjs` лише з рядків «минулого року» чи «раз», без здогадок); `countdown` —
 *    «Лише відлік», тільки там, де точно знаємо, що трансляції не покажемо (Росія й Білорусь, рішення власника 2026-11-19);
 *    решта — `tbc`, «Трансляція уточнюється» (типово, поки не знаємо).
 * 2. **Що за подія** (`kind`: головне святкування, телетрансляція, вебкамера, звернення) — лише з того самого перевіреного
 *    рядка; інакше не пишемо.
 *
 * Типи подій каталогу (`data/schedule.json`: `countdown-only` у 273 з 297 подій) на передстарті статусом не вважаються:
 * це не перевірене «трансляції не буде», а відсутність даних.
 */
import expectedJson from '@/content/prelaunch/expected-streams.json';
import type { ExpectedKind } from '@/components/map/mapPrefest';

export type BroadcastStatus = 'expected' | 'tbc' | 'countdown';
export type EventKind = Exclude<ExpectedKind, 'countdown'>;

export interface BroadcastInfo {
  status: BroadcastStatus;
  /** Перевірені типи подій (порожньо — не пишемо). */
  kinds: readonly EventKind[];
}

const EXPECTED = (expectedJson as { kinds: Record<string, readonly ExpectedKind[]> }).kinds;
/** Країни, трансляцій з яких не показуємо (рішення власника 2026-11-19): лише відлік. */
export const COUNTDOWN_ONLY: ReadonlySet<string> = new Set(['RU', 'BY']);
const NONE: readonly ExpectedKind[] = [];
const ONLY_COUNTDOWN: readonly ExpectedKind[] = ['countdown'];

/** Типи очікуваних трансляцій «країна:пояс» (для карток «Трансляції»): `['countdown']` — лише відлік, `[]` — уточнюється. */
export function expectedKinds(iso: string, zoneId: string): readonly ExpectedKind[] {
  return COUNTDOWN_ONLY.has(iso) ? ONLY_COUNTDOWN : (EXPECTED[`${iso}:${zoneId}`] ?? NONE);
}

/** Підпис місця без трансляції в даних: ключ `prelaunch.broadcast.<label>` (і `chip.<label>`). */
export type QuietLabel = 'expected' | 'tbc' | 'none' | 'countdown';

/**
 * Один підпис місця, у якого в даних немає трансляції (рішення 2026-12-22) - для графіка, ТБ і мапи. До півночі - статус:
 * «Трансляція очікується / уточнюється» (і коли каталог каже `countdown-only`, а статус `tbc`, як у Кірітіматі) або «Лише
 * відлік» (`countdown`: Росія, Білорусь). Після півночі - «Лише відлік» лише для `countdown`, решта - «Без трансляції»
 * (`none`). Невідомий час (`0`) - північ попереду. Вибір відео автопілотом від цього не залежить.
 */
export function quietLabel(iso: string, zoneId: string, midnightMs: number, now: number): QuietLabel {
  const { status } = broadcastInfo(iso, zoneId);
  if (status === 'countdown') return 'countdown';
  return now > 0 && now >= midnightMs ? 'none' : status;
}

export function broadcastInfo(iso: string, zoneId: string): BroadcastInfo {
  const kinds = expectedKinds(iso, zoneId);
  if (kinds.includes('countdown')) return { status: 'countdown', kinds: [] };
  const verified = kinds.filter((k): k is EventKind => k !== 'countdown');
  return verified.length ? { status: 'expected', kinds: verified } : { status: 'tbc', kinds: [] };
}
