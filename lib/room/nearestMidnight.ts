/**
 * Північ, з якої кімната пропонує трансляції й сцени («Додати», «Замінити», вільне місце): найближча за годинником сервера,
 * незалежно від поясу вікна (рішення власника 2026-12-27: вікно Таїланду після його півночі пропонувало той самий минулий
 * пояс). Наступна стає найближчою через `HANDOVER_AFTER` після попередньої; усі минули — остання.
 */
import type { Dataset, LoadedZone, Ms } from '@/lib/data/types';
import { zonePassedHandover } from '@time2fest/rules/time';

export function nearestZone(data: Pick<Dataset, 'zones'>, now: Ms): LoadedZone | undefined {
  return data.zones.find((z) => !zonePassedHandover(now, z.midnightMs)) ?? data.zones.at(-1);
}
