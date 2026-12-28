/**
 * Шість головних місць ночі (рішення власника 2026-12-25): їхня справжня трансляція святкування стає на місце сцени, щойно
 * пішла, а не за годину до півночі (`lib/player/sceneAhead`), і в ефірі — не раніше ніж через 10 хвилин після півночі
 * попереднього поясу (`lib/engine/currentAirEvent`). Запас — цілодобове ТБ і вебкамери — чекає 30 хвилин і тут.
 */
import { HEADLINE_EVENTS } from '@time2fest/rules/schedule';
import type { Ms, StreamChain, StreamSource } from '@/lib/data/types';
import { firstPlayableSource, isPlayable, sourceStatus } from '@/lib/engine/sourceStatus';
import { awaitsStart } from '@/lib/engine/startedFirst';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { isSceneId } from './sceneId';
import { leadingSource, sourceTier } from './sourceRank';

// Список спільний із сервером: за ним він надсилає сповіщення про трансляцію.
export { HEADLINE_EVENTS };

/** Від півночі попереднього поясу до виходу трансляції головного місця в ефір (головна, режим вечірки). */
export const HEADLINE_AIR_AFTER = 10 * 60_000;

/** Святкування, що йде зараз: не запас (`order` ≥ 500), не цілодобова пряма й не Facebook (він завжди останній, перед сценою). */
export function celebrates(s: StreamSource, now: Ms): boolean {
  return sourceTier(s) === 'celebration' && !s.alwaysOn && s.platform !== 'facebook' && sourceStatus(s, now) === 'live';
}

/** Жива трансляція святкування головного місця: головне джерело (`kind: 'main'`) або перше за порядком; інакше — `null`. */
export function headlineSource(eventId: string, chain: StreamChain | undefined, now: Ms, full: boolean = FULL_SITE_BUILD): StreamSource | null {
  if (!full || now <= 0 || !HEADLINE_EVENTS.has(eventId)) return null;
  const live = (chain?.sources ?? []).filter((s) => celebrates(s, now)).sort((a, b) => a.order - b.order);
  return live.find((s) => s.kind === 'main') ?? live[0] ?? null;
}

/**
 * Що грає вікно-місце кімнати (`GuestRoomWindow.auto`): головна трансляція місця, щойно вона йде; доти — та, з якою додали.
 * Головна, що так і не почалась (`possible`), місця не займає: інакше через 15 хвилин після півночі у вікні стояло б
 * «Трансляція завершилась», хоча на сторінці країни грає запасна (перевірка 2026-12-27, Нью-Йорк).
 */
export function placeSourceId(chain: StreamChain | undefined, now: Ms, fallback: string): string {
  const runs = (s: StreamSource | null | undefined): s is StreamSource => !!s && isPlayable(s, now) && !awaitsStart(s, now);
  const main = leadingSource(chain, now);
  if (runs(main)) return main.id;
  if (isSceneId(fallback)) return fallback;
  const own = chain?.sources.find((s) => s.id === fallback);
  const best = firstPlayableSource(chain, now);
  // Вебкамера — лише коли немає нічого кращого (власник 2026-12-28): телеефір того самого місця старший.
  const better = !!own && !!best && sourceTier(own) === 'webcam' && sourceTier(best) !== 'webcam';
  return runs(own) && !better ? fallback : (best?.id ?? fallback);
}
