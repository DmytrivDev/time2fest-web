/**
 * Шість головних місць ночі (рішення власника 2026-12-25): їхня справжня трансляція святкування стає на місце сцени, щойно
 * пішла, а не за 30 хвилин до півночі (`lib/player/sceneAhead`), і в ефірі — не раніше ніж через 10 хвилин після півночі
 * попереднього поясу (`lib/engine/currentAirEvent`). Запас — цілодобове ТБ і вебкамери — чекає 30 хвилин і тут.
 */
import { HEADLINE_EVENTS } from '@time2fest/rules/schedule';
import type { Ms, StreamChain, StreamSource } from '@/lib/data/types';
import { isPlayable, sourceStatus } from '@/lib/engine/sourceStatus';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { leadingSource, sourceTier } from './sourceRank';

// Список спільний із сервером: за ним він надсилає сповіщення про трансляцію.
export { HEADLINE_EVENTS };

/** Від півночі попереднього поясу до виходу трансляції головного місця в ефір (головна, режим вечірки). */
export const HEADLINE_AIR_AFTER = 10 * 60_000;

/** Святкування, що йде зараз: не запас (`order` ≥ 500), не цілодобова пряма й не Facebook (він завжди останній, перед сценою). */
function celebrates(s: StreamSource, now: Ms): boolean {
  return sourceTier(s) === 'celebration' && !s.alwaysOn && s.platform !== 'facebook' && sourceStatus(s, now) === 'live';
}

/** Жива трансляція святкування головного місця: головне джерело (`kind: 'main'`) або перше за порядком; інакше — `null`. */
export function headlineSource(eventId: string, chain: StreamChain | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): StreamSource | null {
  if (!full || now <= 0 || !HEADLINE_EVENTS.has(eventId)) return null;
  const live = (chain?.sources ?? []).filter((s) => celebrates(s, now)).sort((a, b) => a.order - b.order);
  return live.find((s) => s.kind === 'main') ?? live[0] ?? null;
}

/** Що грає вікно-місце кімнати (`GuestRoomWindow.auto`): головна трансляція місця, щойно вона йде; доти — та, з якою додали. */
export function placeSourceId(chain: StreamChain | undefined, now: Ms, fallback: string): string {
  const main = leadingSource(chain, now);
  return main && isPlayable(main, now) ? main.id : fallback;
}
