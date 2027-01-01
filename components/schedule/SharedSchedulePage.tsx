'use client';

/**
 * Сторінка чужого графіка за коротким посиланням `[/uk|/es|/fr]/s/<id>` (рішення власника 2026-12-18). Лише перегляд;
 * бачить будь-хто, з пасом чи без. Графік, нік і прапор — з сервера за id (`fetchSharedSchedule`), завжди поточні;
 * вимкнене чи невідоме посилання — «Посилання більше не діє».
 * Зверху вниз: «Графік <прапор> <нік>», «Час — за вашим часом (<пояс>)», «Маршрут» з лічильником «у графіку» (без
 * посилання на паспорт — він був би чужим), мапа й легенда, маршрут і «Далі». Бічна панель: десктоп — вікно праворуч,
 * відкрите з самого початку; телефон — блок під мапою: ще раз «Графік <прапор> <нік>», текст і «Оформити Новорічний пас».
 */
import { PASS_PROMOTED } from '@/lib/pass/sale';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PageChat } from '@/components/chat/PageChat';
import { PathMap } from '@/components/map/PathMap';
import NextLink from 'next/link';
import { PASS_HREF, useGetPass } from '@/components/pass/PassWindow';
import { Button } from '@/components/primitives/Button';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { localeHref, PAGES } from '@/lib/prelaunch/href';
import type { Locale } from '@/i18n/locales';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { useChatColumn, useOverlay } from '@/components/shell/OverlayManager';
import { routeCities } from '@/lib/chat/authorPath';
import { getData } from '@/lib/data/load';
import { formatClock } from '@/lib/i18n/time';
import { viewerCityLabel } from '@/lib/i18n/zoneCity';
import { scheduleZoneState } from '@/lib/schedule/zoneState';
import { buildSchedulePath, pathCountries } from '@/lib/schedule/schedulePath';
import { fetchSharedSchedule } from '@/lib/api/hooks/scheduleShare';
import { shareIdFromPath, sharedRouteOf, type SharedRoute } from '@/lib/schedule/sharedRoute';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import '@/components/map/ZoneMap.css';
import s from './schedule.module.css';
import sh from './share.module.css';

export const ROUTE_OWNER_WINDOW_ID = 'O-ROUTE-OWNER';

function Who({ route, size }: { route: SharedRoute; size: number }) {
  const t = useTranslations('schedulePage.share');
  return (
    <span className={sh.who}>
      {route.flagCode ? <Flag code={route.flagCode} diameter={size} decorative /> : null}
      <span>{route.nick ?? t('traveller')}</span>
    </span>
  );
}

/** `plain` — без заголовка з ніком (посилання не діє): лише текст і «Оформити Новорічний пас». */
function OwnerPanel({ route, boxed = false, plain = false }: { route: SharedRoute; boxed?: boolean; plain?: boolean }) {
  const t = useTranslations('schedulePage.share');
  const getPass = useGetPass();
  const locale = useLocale();
  return (
    <div className={cn(sh.ownerPanel, boxed && sh.ownerBlock)} data-route-owner={boxed ? 'block' : 'window'}>
      {boxed && !plain ? (
        <p className={sh.ownerTitle}>{t.rich('pageTitle', { who: () => <Who route={route} size={22} /> })}</p>
      ) : null}
      {/* У вікні без графіка текст уже в заголовку вікна. */}
      {plain && !boxed ? null : <p className={sh.ownerText}>{t('panelText')}</p>}
      {/* Кнопки паса, як скрізь на сайті: коралова з білою іконкою паса і другорядна «Що дає пас» → сторінка паса
          (правка власника 2026-12-19). */}
      <div className={sh.ownerButtons}>
        <Button disabled={!PASS_PROMOTED} variant="coral" size="lg" iconLeft="ticket" data-action="get-pass" onClick={() => getPass()} className="w-full">
          {t('getPass')}
        </Button>
        <Button variant="secondary" size="lg" asChild className="w-full">
          <NextLink href={IS_PRELAUNCH_BUILD ? localeHref(locale as Locale, PAGES.pass) : PASS_HREF} data-action="pass-details">
            {t('passDetails')}
          </NextLink>
        </Button>
      </div>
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
  // Id — з адреси (статичний експорт: читається лише в браузері), графік — із сервера.
  const [route, setRoute] = useState<SharedRoute>({ schedule: [], nick: null, flagCode: null });
  const [state, setState] = useState<'loading' | 'ok' | 'gone' | 'error'>('loading');
  useEffect(() => {
    const id = shareIdFromPath(window.location.pathname);
    let alive = true;
    if (!id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- адреса доступна лише на клієнті
      setState('gone');
      return;
    }
    void fetchSharedSchedule(id).then((r) => {
      if (!alive) return;
      if ('schedule' in r) {
        setRoute(sharedRouteOf(r, data));
        setState('ok');
      } else setState('error' in r ? 'error' : 'gone');
    });
    return () => {
      alive = false;
    };
  }, [data]);

  const path = useMemo(() => buildSchedulePath([], route.schedule, data, now), [route.schedule, data, now]);
  const zoneStates = useMemo(() => Object.fromEntries(data.zones.map((z) => [z.id, scheduleZoneState(now, z, data.zones)])), [data, now]);
  // Шлях будується лише з поясів, що не минули (як «у графіку» на «Моєму графіку»): точка — країна в поясі.
  const planned = path;
  const countries = pathCountries(path);
  const hubs = planned.filter((p) => !p.hubOf);
  const routeLine = routeCities(hubs, 3).met.join(' → ');
  const nextHub = hubs.find((p) => p.midnightMs >= now);

  const heading = (size: number): ReactNode => tS.rich('pageTitle', { who: () => <Who route={route} size={size} /> });

  // Десктоп: вікно праворуч відкрите з самого початку (як вікна сайту на місці чату).
  useEffect(() => {
    if (!chatColumn || state === 'loading') return;
    overlay.open({
      id: ROUTE_OWNER_WINDOW_ID,
      kind: 'form',
      title: state === 'ok' ? heading(22) : tS('panelText'),
      content: <OwnerPanel route={route} plain={state !== 'ok'} />,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- вікно оновлюється, коли прийшов графік чи змінилась розкладка
  }, [chatColumn, state, route]);

  if (state === 'gone' || state === 'error') {
    return (
      <div className={s.page} data-schedule-share={state}>
        <header className={s.top}>
          <h1 className={s.h1}>{state === 'gone' ? tS('gone') : tS('loadError')}</h1>
          {state === 'gone' ? <p className={s.subtitle}>{tS('goneText')}</p> : null}
        </header>
        {chatColumn ? null : <OwnerPanel route={route} boxed plain />}
        <PageChat />
      </div>
    );
  }

  const zoneLabel = ready ? viewerCityLabel() : '';
  return (
    <div className={s.page} data-schedule-share={state} data-skeleton={ready && state === 'ok' ? undefined : 'schedule'}>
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
              {/* Легенда — як перелічив власник (welcome, in schedule, now), і до ночі теж (правка 2026-12-18). */}
              <li>
                <span className="t2f-pathmap-legend-now" />
                {t('path.legendNow')}
              </li>
            </ul>
            <ul className={cn(s.legend, s.legendZones)} aria-hidden="true">
              <li>
                <span className={s.zoneSw} data-state="past" />
                {t('path.zonePast')}
              </li>
              <li>
                <span className={s.zoneSw} data-state="live" />
                {t('path.zoneNow')}
              </li>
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

      {chatColumn ? null : <OwnerPanel route={route} boxed />}
      <PageChat />
    </div>
  );
}
