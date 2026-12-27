/**
 * Головний штамп півночі (правка власника 2026-12-27, пункт 31): людина була в кількох країнах однієї півночі — точка на мапі
 * шляху стоїть у країні головної трансляції, а не в тій, чий штамп випадково перший у списку (усі штампи півночі мають той
 * самий час). Порядок — як у головної трансляції сайту: шість головних місць ночі → обличчя поясу → головне святкування →
 * популярність події й країни → id.
 */
import type { Dataset } from '@/lib/data/types';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { HEADLINE_EVENTS } from '@time2fest/rules/schedule';

/** Події одного поясу → id головної; порожньо чи невідомі події — перша як є. */
export function mainStampEventId(data: Dataset, eventIds: readonly string[]): string | undefined {
  const events = eventIds.flatMap((id) => data.eventsById.get(id) ?? []);
  const face = events[0] ? zoneRepresentative(data, events[0].zoneId)?.id : undefined;
  const score = (id: string) => (HEADLINE_EVENTS.has(id) ? 2 : id === face ? 1 : 0);
  const land = (iso: string) => data.countriesByIso.get(iso)?.popularity ?? 0;
  return (
    [...events].sort(
      (a, b) =>
        score(b.id) - score(a.id) ||
        Number(b.isMainCelebration) - Number(a.isMainCelebration) ||
        b.popularity - a.popularity ||
        land(b.countryIso) - land(a.countryIso) ||
        (a.id < b.id ? -1 : 1),
    )[0]?.id ?? eventIds[0]
  );
}
