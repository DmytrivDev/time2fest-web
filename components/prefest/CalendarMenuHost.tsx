'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from 'react';
import { Icon } from '@/components/primitives/Icon';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/primitives/Popover';
import { cn } from '@/components/primitives/cn';
import {
  addToAppleCalendar,
  addToGoogleCalendar,
  addToOutlookCalendar,
  calendarMenuStore,
} from '@/lib/prefest/addToCalendar';

/**
 * Меню одне на сторінку, навіть коли господарів кілька (повний сайт: `PrefestProvider` і кнопка календаря у вікні мапи,
 * `FullSiteCalendarButton`): показує перший змонтований, після його зникнення — наступний.
 */
const hosts: symbol[] = [];
const hostListeners = new Set<() => void>();
const hostsStore = {
  subscribe(l: () => void): () => void {
    hostListeners.add(l);
    return () => hostListeners.delete(l);
  },
  first: (): symbol | null => hosts[0] ?? null,
};

function useHostTurn(): boolean {
  const [id] = useState(() => Symbol('calendar-menu-host'));
  useEffect(() => {
    hosts.push(id);
    hostListeners.forEach((l) => l());
    return () => {
      hosts.splice(hosts.indexOf(id), 1);
      hostListeners.forEach((l) => l());
    };
  }, [id]);
  return useSyncExternalStore(hostsStore.subscribe, hostsStore.first, () => null) === id;
}

/** Пункт — як у наявного меню дій (`DropdownMenuItem`, P16): ≥ 44 px, підсвітка під курсором. */
const ITEM =
  't2f-focus relative flex w-full min-h-touch-min cursor-pointer select-none items-center gap-3 rounded-md px-3 text-left text-body outline-none hover:bg-border focus-visible:bg-border';

/**
 * «Додати в календар» на платформі, яку не впізнали (Linux тощо; передстарт 1.8): коротке меню біля кнопки —
 * Google, Outlook.com, Apple / `.ics`. Одне на сторінку (у `PrefestProvider`; повний сайт — і біля кнопки на мапі);
 * відкриває його `addToCalendar`.
 */
export function CalendarMenuHost() {
  const t = useTranslations('prefest.calendarMenu');
  const req = useSyncExternalStore(calendarMenuStore.subscribe, calendarMenuStore.get, () => null);
  const anchorRef = useMemo(() => ({ current: req?.anchor ?? null }), [req]);
  const active = useHostTurn();
  if (!req || !active) return null;
  const pick = (fn: () => void) => () => {
    calendarMenuStore.close();
    fn();
  };
  return (
    <Popover open onOpenChange={(o) => (o ? undefined : calendarMenuStore.close())}>
      <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLElement>} />
      <PopoverContent
        className="min-w-56 p-1"
        aria-label={t('label')}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          req.anchor?.focus();
        }}
      >
        <div className="flex flex-col" data-calendar-menu="">
          <button type="button" className={cn(ITEM)} onClick={pick(() => addToGoogleCalendar(req.event))}>
            <Icon name="calendar" size={18} />
            {t('google')}
          </button>
          <button type="button" className={cn(ITEM)} onClick={pick(() => addToOutlookCalendar(req.event))}>
            <Icon name="calendar" size={18} />
            {t('outlook')}
          </button>
          <button type="button" className={cn(ITEM)} onClick={pick(() => addToAppleCalendar(req.event, req.fileName))}>
            <Icon name="calendar-add" size={18} />
            {t('apple')}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
