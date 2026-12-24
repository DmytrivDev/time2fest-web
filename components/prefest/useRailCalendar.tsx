'use client';

/**
 * Календарик карток «Розклад свята» (рішення власника 2026-12-24): та сама дія, що «Додати у свій графік» на сторінці країни
 * (`components/prelaunch/CountryActions`) — без паса відкриває «Графік — у Новорічному пасі», з пасом додає чи прибирає
 * подію; вигляд і стани — наявний `CalendarButton`. Для обох станів сайту: головна time2fest.com (`HomePage`) і святкова
 * (`FestiveHome`). Демо `/before` хука не ставить (там немає вікон) — лишається кнопка календаря телефона.
 * Викликати один раз на рейку, всередині менеджера вікон.
 */
import { useCallback, type ReactNode } from 'react';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { useSchedule } from '@/lib/api/hooks/auth';
import { getData } from '@/lib/data/load';
import type { MainCelebration } from '@/lib/prefest/model';
import { scheduleCountry } from '@/lib/schedule/scheduleCountry';
import { useNow } from '@/lib/time/TimeProvider';
import { CalendarButton, scheduleClosed } from '@/components/live/CalendarButton';
import s from './railCalendar.module.css';

/** Подія картки: її міста; міста немає в каталозі — головна подія країни в поясі (як на сторінці країни). */
export function celebrationEventId(c: Pick<MainCelebration, 'iso' | 'zoneId' | 'cityId'>, now: number): string | undefined {
  const data = getData();
  const own = c.cityId ? data.events.find((e) => e.cityId === c.cityId && e.zoneId === c.zoneId) : undefined;
  return own?.id ?? scheduleCountry(data, c.iso, c.zoneId, now)?.eventId;
}

function RailCalendarButton({ c, onToggle }: { c: MainCelebration; onToggle: (eventId: string) => void }) {
  const now = useNow({ granularity: 'minute' });
  const schedule = useSchedule();
  const eventId = celebrationEventId(c, now);
  if (!eventId) return null;
  return (
    <span className={s.slot} data-rail-calendar={eventId}>
      <CalendarButton
        city={c.city}
        inSchedule={schedule.includes(eventId)}
        closed={scheduleClosed(c.midnightMs, now)}
        onToggle={() => onToggle(eventId)}
      />
    </span>
  );
}

export function useRailCalendar(): (c: MainCelebration) => ReactNode {
  const { requestSchedule } = useOfferWindows();
  return useCallback((c) => <RailCalendarButton c={c} onToggle={(id) => requestSchedule(id)} />, [requestSchedule]);
}
