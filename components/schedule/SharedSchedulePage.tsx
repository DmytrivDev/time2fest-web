'use client';

/**
 * Сторінка чужого графіка за посиланням (`/schedule/share/?r=…&n=…&c=…`, рішення власника 2026-12-18). Лише перегляд;
 * бачить будь-хто, з пасом чи без. Усе — з адреси (`lib/schedule/shareLink.ts`), сервера немає.
 * Зверху вниз: «Графік <прапор> <нік>», «Час — за вашим часом (<пояс>)», «Маршрут» з лічильником «у графіку» (без
 * посилання на паспорт — він був би чужим), мапа й легенда, маршрут і «Далі». Бічна панель: десктоп — вікно праворуч,
 * відкрите з самого початку; телефон — блок під мапою: ще раз «Графік <прапор> <нік>», текст і «Оформити Новорічний пас».
 */
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PageChat } from '@/components/chat/PageChat';
import { PathMap } from '@/components/map/PathMap';
import { useGetPass } from '@/components/pass/PassWindow';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { useChatColumn, useOverlay } from '@/components/shell/OverlayManager';
import { routeCities } from '@/lib/chat/authorPath';
import { getData } from '@/lib/data/load';
import { formatClock, viewerZoneLabel } from '@/lib/i18n/time';
import { isBeforeNight, scheduleZoneState } from '@/lib/schedule/zoneState';
import { buildSchedulePath } from '@/lib/schedule/schedulePath';
import { decodeSharedRoute, type SharedRoute } from '@/lib/schedule/shareLink';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import '@/components/map/ZoneMap.css';
import s from './schedule.module.css';

export const ROUTE_OWNER_WINDOW_ID = 'O-ROUTE-OWNER';

function Who({ route, size }: { route: SharedRoute; size: number }) {
  const t = useTranslations('schedulePage.share');
  return (
    <span className={s.who}>
      {route.flagCode ? <Flag code={route.flagCode} diameter={size} decorative /> : null}
      <span>{route.nick ?? t('traveller')}</span>
    </span>
  );
}

function OwnerPanel({ route, block = false }: { route: SharedRoute; block?: boolean }) {
  const t = useTranslations('schedulePage.share');
  const getPass = useGetPass();
  return (
    <div className={cn(s.ownerPanel, block && s.ownerBlock)} data-route-owner={block ? 'block' : 'window'}>
      {block ? (
        <p className={s.ownerTitle}>{t.rich('pageTitle', { who: () => <Who route={route} size={22} /> })}</p>
      ) : null}
      <p className={s.ownerText}>{t('panelText')}</p>
      <button type="button" onClick={() => getPass()} className={cn('t2f-focus t2f-press', s.btnCoral)} data-action="get-pass">
        {t('getPass')}
      </button>
    </div>
  );
}

export function SharedSchedulePage() {
  const t = useTranslations('schedulePage');
  const tS = useTranslations('schedulePage.share');
  const tA = useTranslations('windows.author');
  const locale = useLocale();
  const ready = useTimeReady();
  const now = useNow({ granularity: 'minute' });
  const chatColumn = useChatColumn();
  const overlay = useOverlay();
  const data = getData();
  // Адреса читається лише в браузері (статичний експорт): до того — порожній графік.
  const [route, setRoute] = useState<SharedRoute>({ schedule: [], nick: null, flagCode: null });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- параметри адреси доступні лише на клієнті
  useEffect(() => setRoute(decodeSharedRoute(window.location.search, data)), [data]);

  const path = useMemo(() => buildSchedulePath([], route.schedule, data, now), [route.schedule, data, now]);
  const zoneStates = useMemo(() => Object.fromEntries(data.zones.map((z) => [z.id, scheduleZoneState(now, z, data.zones)])), [data, now]);
  // Шлях будується лише з поясів, що не минули (як «у графіку» на «Моєму графіку»): точка — країна в поясі.
  const planned = path;
  const countries = path.length;
  const hubs = planned.filter((p) => !p.hubOf);
  const routeLine = routeCities(hubs, 3).met.join(' → ');
  const nextHub = hubs.find((p) => p.midnightMs >= now);
  const beforeNight = isBeforeNight(now, data.zones);

  const heading = (size: number): ReactNode => tS.rich('pageTitle', { who: () => <Who route={route} size={size} /> });

  // Десктоп: вікно праворуч відкрите з самого початку (як вікна сайту на місці чату).
  const loaded = route.schedule.length > 0 || route.nick !== null;
  useEffect(() => {
    if (!chatColumn) return;
    overlay.open({
      id: ROUTE_OWNER_WINDOW_ID,
      kind: 'form',
      title: heading(22),
      content: <OwnerPanel route={route} />,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- вікно оновлюється, коли прочитано адресу чи змінилась розкладка
  }, [chatColumn, loaded, route]);

  const zoneLabel = ready ? viewerZoneLabel() : '';
  return (
    <div className={s.page} data-schedule-share="" data-skeleton={ready ? undefined : 'schedule'}>
      <header className={s.top}>
        <h1 className={s.h1}>{heading(30)}</h1>
        <p className={s.subtitle}>{t('subtitleEmpty', { zone: zoneLabel })}</p>
      </header>

      <section className={s.pathCard} aria-labelledby="schedule-share-path" data-schedule-path="">
        <div className={s.pathHead}>
          <h2 id="schedule-share-path" className={s.pathTitle}>
            {tS('journey')}
          </h2>
          <span className={s.pathCounts}>{countries ? tS('counts', { planned: countries }) : tS('empty')}</span>
        </div>
        <div className={s.mapFrame}>
          <div className={s.mapWrap}>
            <PathMap points={path} authorName="" summary={routeLine || tS('empty')} zoneStates={zoneStates} visited={[]} className={s.map} />
          </div>
          <div className={s.mapFoot}>
            <ul className={s.legend} aria-hidden="true">
              <li>
                <span className={s.legDot} />
                {tA('legendMet')}
              </li>
              <li>
                <span className={s.legRing} />
                {tA('legendSchedule')}
              </li>
              {beforeNight ? null : (
                <li>
                  <span className="t2f-pathmap-legend-now" />
                  {t('path.legendNow')}
                </li>
              )}
            </ul>
            <ul className={cn(s.legend, s.legendZones)} aria-hidden="true">
              <li>
                <span className={s.zoneSw} data-state="past" />
                {t('path.zonePast')}
              </li>
              {beforeNight ? null : (
                <li>
                  <span className={s.zoneSw} data-state="live" />
                  {t('path.zoneNow')}
                </li>
              )}
              <li>
                <span className={s.zoneSw} data-state="future" />
                {t('path.zoneAhead')}
              </li>
            </ul>
          </div>
        </div>
        {routeLine || nextHub ? (
          <div className={s.route}>
            {routeLine ? <b>{routeLine}</b> : null}
            {nextHub ? (
              <span className={s.routeNext}>
                {t('path.next', { city: nextHub.city, when: t('at', { time: formatClock(nextHub.midnightMs, { locale }) }) })}
                {planned.length > 1 ? ` · ${t('path.more', { count: planned.length - 1 })}` : ''}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>

      {chatColumn ? null : <OwnerPanel route={route} block />}
      <PageChat />
    </div>
  );
}
