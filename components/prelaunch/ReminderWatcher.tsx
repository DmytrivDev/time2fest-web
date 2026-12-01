'use client';

/**
 * Нагадування в дзвіночку передстартового сайту (функція паса; Умови 6.3): поки сайт відкритий, за 15 хв до півночі
 * події з «Мого графіка» у вхідних з’являється сповіщення `live` (`lib/prelaunch/reminders`), якщо вид увімкнено.
 * Без паса — нічого (і профіль не читаємо). Сервер зробить це сам у SPEC-19.
 */
import { useEffect } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import type { Locale } from '@/i18n/locales';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';
import { deviceNotifications } from '@/lib/prelaunch/deviceNotifications';
import { countryPath } from '@/lib/prelaunch/href';
import { liveReminders } from '@/lib/prelaunch/reminders';
import { COUNTRY_EXTRAS } from '@/lib/prelaunch/site';
import { useNow } from '@/lib/time/TimeProvider';

function Watch() {
  const { data, site } = usePrefest();
  const schedule = useSchedule();
  const now = useNow({ granularity: 'minute' });
  useEffect(() => {
    if (!now || !site || schedule.length === 0) return;
    const svc = deviceNotifications();
    const countryHref = (iso: string) => site.href(countryPath(COUNTRY_EXTRAS[iso]?.urlSlug ?? data.countriesByIso.get(iso)?.slug ?? iso.toLowerCase()));
    for (const n of liveReminders(now, schedule, data, { locale: site.locale as Locale, countryHref })) svc.remind(n);
  }, [now, schedule, data, site]);
  return null;
}

export function ReminderWatcher() {
  return useHasPass() ? <Watch /> : null;
}
