/**
 * Text parameters of a bell item. The wire carries data only (ids, codes, numbers; SPEC-19 [А2]); the names come from
 * the site catalog. A stop-gap until the per-locale item texts of SPEC-19 W26: names are `uk`, as the sim used before.
 */
import { getData } from '@/lib/data/load';
import { formatClock } from '@/lib/i18n/time';
import type { Notif } from '@/lib/api/contracts/notifications';

export function notifTextParams(n: Notif): Record<string, string | number> {
  if (n.kind === 'live' || n.kind === 'stamp') {
    const data = getData();
    const e = data.eventsById.get(n.params.eventId);
    const city = (e && data.citiesById.get(e.cityId)?.name.uk) || '';
    const country = data.countriesByIso.get(n.params.flagCode)?.name.uk ?? '';
    return n.kind === 'live' ? { ...n.params, city, country, time: formatClock(n.params.midnight) } : { ...n.params, city, country };
  }
  return { ...n.params };
}
