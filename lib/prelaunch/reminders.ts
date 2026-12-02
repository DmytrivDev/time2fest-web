/**
 * Нагадування «трансляція з графіка» на передстарті (сервера сповіщень немає до SPEC-19): те саме, що робить
 * `lib/api/sim/NotificationsGenerator` для виду `live`, — за 15 хв до півночі події з графіка (`isInReminderWindow`),
 * тексти `notif.items.live` з назвами мовою сторінки. Одна подія — одне сповіщення (`live:<eventId>`).
 */
import { isInReminderWindow } from '@time2fest/rules/time';
import type { NotifWithout } from '@/lib/api/contracts/notifications';
import type { Dataset } from '@/lib/data/types';
import type { Locale } from '@/i18n/locales';

export function liveReminders(
  now: number,
  schedule: readonly string[],
  data: Pick<Dataset, 'eventsById' | 'citiesById' | 'countriesByIso'>,
  opts: { locale: Locale; countryHref: (iso: string) => string },
): NotifWithout<'read'>[] {
  if (!now) return [];
  const out: NotifWithout<'read'>[] = [];
  for (const id of schedule) {
    const e = data.eventsById.get(id);
    if (!e || !isInReminderWindow(now, e.midnightMs)) continue;
    out.push({
      id: `live:${id}`,
      kind: 'live',
      params: { eventId: id, flagCode: e.countryIso, midnight: e.midnightMs },
      href: opts.countryHref(e.countryIso),
      flag: e.countryIso,
      createdAt: now,
    });
  }
  return out;
}
