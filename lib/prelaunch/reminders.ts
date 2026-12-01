/**
 * Нагадування «трансляція з графіка» на передстарті (сервера сповіщень немає до SPEC-19): те саме, що робить
 * `lib/api/sim/NotificationsGenerator` для виду `live`, — за 15 хв до півночі події з графіка (`isInReminderWindow`),
 * тексти `notif.items.live` з назвами мовою сторінки. Одна подія — одне сповіщення (`live:<eventId>`).
 */
import { isInReminderWindow } from '@time2fest/rules/time';
import type { Notif } from '@/lib/api/contracts/notifications';
import type { Dataset } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import type { Locale } from '@/i18n/locales';

export function liveReminders(
  now: number,
  schedule: readonly string[],
  data: Pick<Dataset, 'eventsById' | 'citiesById' | 'countriesByIso'>,
  opts: { locale: Locale; countryHref: (iso: string) => string },
): Omit<Notif, 'read'>[] {
  if (!now) return [];
  const out: Omit<Notif, 'read'>[] = [];
  for (const id of schedule) {
    const e = data.eventsById.get(id);
    if (!e || !isInReminderWindow(now, e.midnightMs)) continue;
    const city = data.citiesById.get(e.cityId)?.name.uk ?? '';
    const country = data.countriesByIso.get(e.countryIso)?.name.uk ?? '';
    out.push({
      id: `live:${id}`,
      kind: 'live',
      params: { city, country, time: formatClock(e.midnightMs, { locale: opts.locale }) },
      href: opts.countryHref(e.countryIso),
      flag: e.countryIso,
      createdAt: now,
    });
  }
  return out;
}
