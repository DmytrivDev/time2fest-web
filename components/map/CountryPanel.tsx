'use client';

import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { expectedKinds, quietLabel } from '@/lib/prelaunch/broadcastStatus';
import { getData } from '@/lib/data/load';
import { addCountryToCalendar } from '@/lib/prefest/addToCalendar';
import { CalendarMenuHost } from '@/components/prefest/CalendarMenuHost';
import NextLink from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useContext, useEffect, useRef, type Ref } from 'react';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { useStamps } from '@/lib/api/hooks/passport';
import { isZonePast, type ZoneState } from '@time2fest/rules/time';
import { formatClock, formatCountdown, formatDurationShort } from '@/lib/i18n/time';
import { useNow } from '@/lib/time/TimeProvider';
import { useScheduledLabel } from '@/components/schedule/useScheduledLabel';
import { StateSwatch } from './MapSide';
import { utcLabel, type MapCountry, type MapCountryStream, type MapRegion, type MapZone } from '@/lib/map/model';
import { regionCountry, regionName } from '@/lib/map/regions';
import { MapScheduleContext, MapStreamCard, ScheduleButton, type MapStreamMode } from './MapStreamCard';
import { Slider, StateBadge } from './ZonePanel';
import zp from './zonePanel.module.css';
import m from './countryPanel.module.css';
import { useProfile, useSchedule } from '@/lib/api/hooks/auth';
import { ExpectedWatch } from './ExpectedWatch';
import { useMapPrefest, type ExpectedKind } from './mapPrefest';
import { SEASON_VALUES } from '@/lib/prelaunch/season';

/** Іконки традицій (`howTo.traditions[].iconId`) — з набору сайту; невідома — зірка. */
const TRADITION_ICON: Record<string, IconName> = {
  countdown: 'clock',
  feast: 'glass',
  food: 'glass',
  noodles: 'glass',
  fireworks: 'sparkles',
  kiss: 'heart',
  bell: 'bell',
};
/** «Наступна північ»: до двох назв країн, далі «та ще N». */
const NEXT_NAMES = 2;
/** Як у вікні поясу: Росія й Білорусь — не серед перших назв (рішення власника 2026-11-03). */
const NOT_FIRST = new Set(['RU', 'BY']);

export interface CountryZoneChip {
  id: string;
  offsetMinutes: number;
  state: ZoneState;
}

export interface CountryPanelProps {
  zone: MapZone;
  country: MapCountry;
  /** Регіон США (клік по його області): назва, місто, «Де дивитися» й кімната — регіону. */
  region?: MapRegion | undefined;
  state: ZoneState;
  /** Пояси країни (схід → захід); більше одного — рядок кнопок під шапкою. */
  zones: readonly CountryZoneChip[];
  /** Наступна північ після цієї (для «вже зустріли»). */
  nextZone?: MapZone;
  phone: boolean;
  /** «‹ До поясу», «Наступна північ» — вікно поясу на тому ж місці. */
  onSelectZone: (id: string) => void;
  /** Кнопка іншого поясу країни. */
  onSelectCountryZone: (zoneId: string) => void;
  onClose: () => void;
  /** Усередині рядка вкладки «Список»: без своєї рамки й «×» — назад до поясу веде кнопка «‹ До поясу». */
  embedded?: boolean;
  /** Чи можна перейти до іншого поясу країни (у «Списку» — лише до поясів, що є рядками). */
  canSelectZone?: (zoneId: string) => boolean;
  /** Вікно відкрили з вікна поясу (клік по країні): фокус — на «‹ До поясу», верх вікна — у полі зору. */
  takeFocus?: boolean;
  ref?: Ref<HTMLElement>;
}

/** Утримати верх вікна в полі зору й поставити фокус на кнопку (вікно змінилось на місці — фокус не губиться). */
export function useTakeFocus(active: boolean, key: string) {
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!active) return;
    const el = btn.current;
    if (!el) return;
    const box = el.closest('section');
    const top = box?.getBoundingClientRect().top ?? 0;
    if (top < 0) window.scrollBy({ top: top - 16 });
    el.focus({ preventScroll: true });
  }, [active, key]);
  return btn;
}

/**
 * Вікно країни під мапою (рішення власника 2026-11-03, дошка `Desk-Map-CountryVariants`): десктоп — варіант A (дві
 * колонки: ліворуч хто, коли й кімната країни, праворуч трансляції й традиції), телефон — варіант B (відлік і пояс
 * плиткою, кімната однією карткою) з традиціями списком без описів. Клік по суші країни — це вікно; по океану чи в
 * черзі — вікно поясу; обидва стоять на одному місці під мапою.
 */
export function CountryPanel({
  zone,
  country: countryProp,
  region,
  state,
  zones,
  nextZone,
  phone,
  onSelectZone,
  onSelectCountryZone,
  onClose,
  embedded = false,
  canSelectZone,
  takeFocus = false,
  ref,
}: CountryPanelProps) {
  const locale = useLocale();
  const country = region ? regionCountry(countryProp, region, regionName(region.id, locale)) : countryProp;
  // Другий рядок шапки: регіон США — «Техас · Даллас»; пояс країни з кількома сторінками — місто поясу; інакше — головне
  // місто країни («Україна / Київ», власник 2026-12-11). Немає міста — немає рядка.
  const headLine = region ? `${country.place} · ${region.city}` : (country.place ?? country.headCity);
  const zoneBtnRef = useTakeFocus(takeFocus, `${zone.id}:${country.iso}`);
  const t = useTranslations('liveMap.country');
  const tPre = useTranslations('prefest.map');
  // «До свята» (головна `/before`): без трансляцій, кімнати й штампа; сторінка країни й традиції — лише з описом.
  const prefest = useMapPrefest();
  const pageLinked = !prefest || prefest.linkAllPages === true || country.described !== false;
  const viewerIso = useProfile()?.flagCode ?? undefined;
  const now = useNow();
  const streams = country.streams ?? [];
  const after = state === 'past' || isZonePast(now, zone.midnightMs);
  const before = !after && now < zone.midnightMs;
  const offset = utcLabel(zone.offsetMinutes);
  const title = (
    <span className={m.title}>
      {/* Прапор і назва — посилання на сторінку країни (правка власника 2026-11-04). */}
      {pageLinked ? (
        <NextLink href={country.href} className={cn('t2f-focus', m.nameLink)} data-country-page-link="">
          <Flag code={country.flagCode} diameter={phone ? 32 : 40} decorative />
          <PanelName name={country.name} place={headLine} />
        </NextLink>
      ) : (
        <span className={m.nameLink}>
          <Flag code={country.flagCode} diameter={phone ? 32 : 40} decorative />
          <PanelName name={country.name} place={headLine} />
        </span>
      )}
      {state === 'live' && streams.length === 0 ? (
        <span className={cn(zp.badge, m.badgeNow)} data-badge="now">
          {t('nowBadge')}
        </span>
      ) : (
        <StateBadge state={state} />
      )}
      {viewerIso === country.iso ? <span className={zp.own}>{t('yourCountry')}</span> : null}
      {country.quiet ? (
        <span className={m.quiet} data-quiet="">
          <Icon name="sparkles" size={12} />
          <span aria-hidden="true">{country.quiet}</span>
          <span className="sr-only">{t('quiet', { note: country.quiet })}</span>
        </span>
      ) : null}
    </span>
  );
  // «‹ До поясу UTC+1» — назад до вікна поясу на тому самому місці (правка власника 2026-11-04).
  const zoneBtn = (
    <button
      ref={zoneBtnRef}
      type="button"
      className={cn('t2f-focus', zp.navBtn, m.zoneBtn)}
      aria-label={t('toZoneAria', { offset })}
      onClick={() => onSelectZone(zone.id)}
      data-to-zone={zone.id}
    >
      <Icon name="chevron-left" size={16} />
      <span className={zp.navWord}>{t('toZone')}</span>
      <StateSwatch state={state} className={m.zoneSw} />
      <b>{offset}</b>
    </button>
  );
  const chips =
    zones.length > 1 ? (
      <ZoneChips
        zones={zones}
        current={zone.id}
        phone={phone}
        onSelect={onSelectCountryZone}
        canSelect={canSelectZone}
      />
    ) : null;
  const time = <CountryTime zone={zone} state={state} phone={phone} />;
  const watch = prefest ? (
    prefest.expectedKinds && !after ? (
      <ExpectedWatch
        kinds={prefest.expectedKinds(country.iso, zone.id)}
        city={country.city ?? country.name}
        phone={phone}
      />
    ) : null
  ) : (
    <div className={m.watch}>
      {streams.length === 0 ? (
        <>
          <h4 className={zp.h4}>{after ? t('replayTitle') : t('watchTitle')}</h4>
          {after ? (
            <p className={zp.empty}>{t('noReplay')}</p>
          ) : (
            // Та сама ширина, що в картки трансляції: контейнер стрічки (`cqw`) і та сама стрічка.
            <div className={zp.slider}>
              <ul className={cn(zp.track, m.track, phone && zp.trackPhone)}>
                {FULL_SITE_BUILD ? (
                  // Повний сайт (SPEC-22b паритет D): джерела ще немає — статус і тип очікуваної трансляції, як на time2fest.com.
                  <ExpectedCards
                    kinds={expectedKinds(country.iso, zone.id)}
                    city={country.city ?? country.name}
                    eventId={before ? country.eventIds?.[0] : undefined}
                  />
                ) : (
                  <CountdownCard
                    city={country.city ?? country.name}
                    eventId={before ? country.eventIds?.[0] : undefined}
                  />
                )}
              </ul>
            </div>
          )}
        </>
      ) : (
        <Slider
          key={`${zone.id}:${country.iso}`}
          phone={phone}
          label={after ? t('replayTitle') : t('watchTitle')}
          title={after ? t('replayTitle') : t('watchTitle')}
        >
          {streams.map((s) => (
            <CountryStreamCard
              key={s.cityId}
              stream={s}
              // Трансляція іншого регіону того ж поясу (США без вибраного регіону) — на сторінку свого регіону.
              href={country.regions?.find((r) => r.cityIds.includes(s.cityId))?.href ?? country.href}
              mode={after ? 'replay' : state === 'live' ? 'live' : 'upcoming'}
              midnightMs={zone.midnightMs}
            />
          ))}
        </Slider>
      )}
    </div>
  );
  // Передстартовий сайт (5.9): плашка «Кімната країни», як на Vercel; головна `/before` — кнопки сторінки й календаря.
  const room = prefest?.room ? (
    <Room country={country} midnightMs={zone.midnightMs} after={after} before={before} phone={phone} />
  ) : prefest ? (
    <div className={m.prefestActs} data-country-prefest="">
      {pageLinked ? (
        <NextLink href={country.href} className={cn('t2f-focus', m.prefestBtn)} data-country-page="">
          {tPre('countryPage')}
          <Icon name="chevron-right" size={16} />
        </NextLink>
      ) : null}
      {prefest.onCountryCalendar && before ? (
        <button
          type="button"
          className={cn('t2f-focus', m.prefestBtn)}
          data-country-calendar=""
          onClick={(e) => prefest.onCountryCalendar?.(zone, country, e.currentTarget)}
        >
          <Icon name="calendar-add" size={18} />
          {tPre('addCalendar')}
        </button>
      ) : null}
    </div>
  ) : (
    <>
      <Room country={country} midnightMs={zone.midnightMs} after={after} before={before} phone={phone} />
      {/* Повний сайт (SPEC-22b паритет D): «Додати в календар» телефона до півночі — та сама кнопка й дія, що на мапі
          time2fest.com «до свята» (Google, Outlook, `.ics`). */}
      {FULL_SITE_BUILD && before ? (
        <div className={m.prefestActs} data-country-calendar-row="">
          <button
            type="button"
            className={cn('t2f-focus', m.prefestBtn)}
            data-country-calendar=""
            onClick={(e) =>
              addCountryToCalendar(
                zone,
                country,
                {
                  title: tPre('calendarTitle', { country: country.name }),
                  description: tPre('calendarText', { country: country.name }),
                },
                e.currentTarget,
              )
            }
          >
            <Icon name="calendar-add" size={18} />
            {tPre('addCalendar')}
          </button>
          <CalendarMenuHost />
        </div>
      ) : null}
    </>
  );
  // «Наступна північ» — під трансляціями, над кімнатою країни (правка власника 2026-11-03).
  const next =
    !prefest && after && nextZone ? <NextMidnight zone={nextZone} onSelectZone={onSelectZone} /> : null;
  const how = country.traditions?.length && pageLinked ? (
    <div className={m.how}>
      <h4 className={zp.h4}>{t('howTitle')}</h4>
      <ul className={m.howList}>
        {country.traditions.map((x) => (
          <li key={x.id} className={m.howItem}>
            <span aria-hidden="true" className={m.howIcon}>
              <Icon name={TRADITION_ICON[x.iconId ?? ''] ?? 'star'} size={phone ? 16 : 18} />
            </span>
            <span className={m.howText}>
              <span className={m.howTitle}>{x.title}</span>
              {/* Телефон: лише назви (рішення власника 2026-11-03) — описи на сторінці країни. */}
              {phone ? null : <span className={m.howDesc}>{x.text}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  ) : null;
  const close = (
    <IconButton
      icon="close"
      aria-label={t('close')}
      onClick={onClose}
      className={cn(zp.close, m.close)}
    />
  );
  return (
    <section
      ref={ref}
      className={cn(
        zp.panel,
        m.panel,
        phone && zp.phone,
        phone && m.phone,
        embedded && zp.embedded,
        embedded && m.embedded,
      )}
      data-country-panel={country.iso}
      data-zone-id={zone.id}
      data-state={state}
      aria-label={t('aria', { country: country.place ? `${country.name} · ${country.place}` : country.name })}
    >
      {embedded ? null : close}
      {phone ? (
        <>
          {/* «‹ До поясу» — угорі, як «назад» (правка власника 2026-11-04); «×» — у тому самому рядку праворуч. */}
          <div className={m.backRow}>{zoneBtn}</div>
          <div className={m.headPhone}>{title}</div>
          {chips}
          <div className={m.timeTile}>{time}</div>
          {watch}
          {next}
          {room}
          {how}
        </>
      ) : (
        <div className={m.cols}>
          <div className={m.left}>
            <div>
              {title}
              <div className={m.zoneRow}>{zoneBtn}</div>
              {chips}
            </div>
            {time}
            {room}
          </div>
          <div className={m.right}>
            {watch}
            {next}
            {how}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Місце сторінки (регіон США, місто поясу) у шапці вікна країни: назва країни заголовком,
 * під нею дрібніше місце (варіант B, рішення власника 2026-12-11).
 */
function PanelName({ name, place }: { name: string; place?: string | undefined }) {
  if (!place) return <h3 className={zp.name}>{name}</h3>;
  return (
    <h3 className={cn(zp.name, m.nameStack)}>
      <span className={m.nameLine}>{name}</span>
      <span className={m.placeLine}>{place}</span>
    </h3>
  );
}

function ZoneChips({
  zones,
  current,
  phone,
  onSelect,
  canSelect,
}: {
  zones: readonly CountryZoneChip[];
  current: string;
  phone: boolean;
  onSelect: (id: string) => void;
  canSelect?: (id: string) => boolean;
}) {
  const t = useTranslations('liveMap.country');
  const tState = useTranslations('liveMap.panel.state');
  return (
    <div className={cn(m.chips, phone && m.chipsPhone)} data-country-zones="">
      <span className={m.chipsLabel}>{t('zonesLabel', { count: zones.length })}</span>
      <ul className={m.chipList}>
        {zones.map((z) => (
          <li key={z.id}>
            <button
              type="button"
              className={cn('t2f-focus', m.chip)}
              aria-pressed={z.id === current}
              aria-label={t('zoneChip', {
                offset: utcLabel(z.offsetMinutes),
                state: tState(z.state),
              })}
              data-country-zone={z.id}
              disabled={z.id !== current && canSelect ? !canSelect(z.id) : undefined}
              onClick={() => onSelect(z.id)}
            >
              <StateSwatch state={z.state} className={m.chipSw} />
              {utcLabel(z.offsetMinutes)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Відлік до півночі в країні (з секундами); щойно після півночі — «Північ щойно настала»; далі — скільки тому. */
function CountryTime({ zone, state, phone }: { zone: MapZone; state: ZoneState; phone: boolean }) {
  const t = useTranslations('liveMap.country');
  const tz = useTranslations('liveMap.panel');
  const locale = useLocale();
  const now = useNow();
  const left = zone.midnightMs - now;
  if (state === 'past' || isZonePast(now, zone.midnightMs)) {
    return (
      <div data-country-time="past">
        <div className={zp.smallCap}>{tz('pastLabel')}</div>
        <div className={cn(zp.ago, m.ago)}>
          {tz('pastAgo', { dur: formatDurationShort(now - zone.midnightMs, locale) })}
        </div>
        <div className={m.when}>
          {tz('pastAt', { time: formatClock(zone.midnightMs, { locale }) })}
        </div>
      </div>
    );
  }
  if (left <= 0) {
    return (
      <div data-country-time="now">
        <div className={zp.smallCap}>{t('nowLabel')}</div>
        <div className={cn(zp.ago, m.ago)}>{tz('nowText')}</div>
      </div>
    );
  }
  return (
    <div data-country-time="until">
      <div className={zp.smallCap}>{t('untilLabel')}</div>
      <div className={cn(zp.timer, phone && m.timerPhone)} role="timer" aria-live="off">
        {formatCountdown(left)}
      </div>
    </div>
  );
}

function CountryStreamCard({
  stream,
  href,
  mode,
  midnightMs,
}: {
  stream: MapCountryStream;
  href: string;
  mode: MapStreamMode;
  midnightMs: number;
}) {
  const t = useTranslations('liveMap.panel');
  const tc = useTranslations('liveMap.country');
  const locale = useLocale();
  return (
    <MapStreamCard
      cityId={stream.cityId}
      type={stream.type}
      mode={mode}
      href={href}
      eventId={stream.eventId}
      city={stream.city}
      upcomingBadge={
        <span className={cn(zp.cardReplay, m.cardWhen)}>
          <Icon name="clock" size={12} />
          {t('startsAt', { time: formatClock(midnightMs, { locale }) })}
        </span>
      }
      upcomingLabel={tc('openStream')}
      upcomingPlayMark
    >
      <div className={cn(zp.cardCity, m.cardPlace)}>{stream.place}</div>
      <div className={m.cardSub}>{stream.city}</div>
    </MapStreamCard>
  );
}

/** «Лише відлік» — картка того ж розміру, що й трансляція, щоб ряд не пустів. */
function CountdownCard({ city, eventId }: { city: string; eventId?: string | undefined }) {
  const t = useTranslations('liveMap.country');
  const tBroadcast = useTranslations('prelaunch.broadcast');
  const now = useNow({ granularity: 'minute' });
  // Каталог без трансляції: підпис - `quietLabel` (очікується / уточнюється / без трансляції / лише відлік), рішення 2026-12-22.
  const ev = eventId ? getData().eventsById.get(eventId) : undefined;
  const label = ev ? quietLabel(ev.countryIso, ev.zoneId, ev.midnightMs, now) : 'countdown';
  const pending = label === 'expected' || label === 'tbc' ? label : null;
  return (
    <li className={cn(zp.card, m.countdownCard)} data-countdown-card="">
      <div className={zp.cardTop}>
        <span className={zp.cardType}>{label === 'countdown' ? t('countdownOnly') : tBroadcast(`chip.${label}`)}</span>
        <Icon name="clock" size={12} className={m.muted} />
      </div>
      <div className={cn(zp.cardCity, m.cardPlace)}>{city}</div>
      {/* Календарик і тут (графік — це країни, рішення 2026-11-04): той самий запис, що кнопка в кімнаті країни. */}
      <div className={m.countdownFoot}>
        {/* «Без трансляції» уже в мітці вище - другим рядком не повторюємо. */}
        {label === 'none' ? null : <p className={m.countdownText}>{pending ? tBroadcast(pending) : t('countdownText')}</p>}
        <ScheduleButton eventId={eventId} city={city} />
      </div>
    </li>
  );
}

/**
 * Повний сайт: плашки «Де дивитися», поки в даних немає джерела, — ті самі, що на time2fest.com (`ExpectedWatch`: тип події
 * чи «Трансляція уточнюється» / «Лише відлік»), з календариком графіка на першій.
 */
function ExpectedCards({ kinds, city, eventId }: { kinds: readonly ExpectedKind[]; city: string; eventId?: string | undefined }) {
  const te = useTranslations('prefest.map.expected');
  const tb = useTranslations('prelaunch.broadcast');
  const cards: readonly (ExpectedKind | null)[] = kinds.includes('countdown') ? ['countdown'] : kinds.length ? kinds : [null];
  return (
    <>
      {cards.map((kind, i) => (
        <li key={kind ?? 'neutral'} className={cn(zp.card, m.countdownCard)} data-countdown-card="" data-expected-card={kind ?? 'neutral'}>
          <div className={zp.cardTop}>
            <span className={zp.cardType}>{kind ? te(`kind.${kind}`) : te('neutralType')}</span>
            <Icon name="clock" size={12} className={m.muted} />
          </div>
          <div className={cn(zp.cardCity, m.cardPlace)}>{city}</div>
          <div className={m.countdownFoot}>
            <p className={m.countdownText}>
              {kind === 'countdown' ? te('countdownText') : kind ? tb('chip.expected') : tb('tbc')}
            </p>
            {i === 0 ? <ScheduleButton eventId={eventId} city={city} /> : null}
          </div>
        </li>
      ))}
    </>
  );
}

/** «Додати в графік» під кнопкою кімнати (рішення 2026-11-04): додали — «У графіку · нагадаємо за 10 хв». */
function ScheduleWide({ eventId, city, midnightMs }: { eventId?: string | undefined; city: string; midnightMs: number }) {
  // Передстартовий сайт: графік — з режиму «до свята» (мапа без трансляцій свого контексту графіка не ставить).
  const prefestToggle = useMapPrefest()?.onToggleSchedule;
  const onToggle = useContext(MapScheduleContext) ?? prefestToggle ?? null;
  const mySchedule = useSchedule();
  const inSchedule = eventId ? mySchedule.includes(eventId) : false;
  const t = useTranslations('liveMap.country');
  const scheduled = useScheduledLabel(midnightMs);
  // Два рядки: стан і дрібніше нагадування - одним рядком текст не влазив і переносився посередині (власник 2026-12-30).
  const [lead, ...rest] = scheduled.split(' · ');
  const note = rest.join(' · ');
  if (!eventId || !onToggle) return null;
  // Передстарт (6.11): «У графіку» — плашка, а не кнопка; прибрати з графіка — лише окремим хрестиком (повторний клік по
  // плашці більше нічого не видаляє, щоб не прибрати країну випадково).
  if (IS_PRELAUNCH_BUILD && inSchedule) {
    return (
      <div className={m.schedOn} data-schedule-wide="" data-schedule-on={eventId}>
        <Icon name="calendar-check" size={18} strokeWidth={2.2} className={m.schedOnIcon} />
        <span className={m.schedOnText}>
          {lead}
          {note ? <span className={m.schedNote}>{note}</span> : null}
        </span>
        <button
          type="button"
          data-schedule-toggle={eventId}
          aria-label={t('scheduleRemoveAria', { city })}
          className={cn('t2f-focus', m.schedX)}
          onClick={() => onToggle(eventId, false)}
        >
          <Icon name="close" size={16} strokeWidth={2.25} />
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={inSchedule}
      data-schedule-toggle={eventId}
      data-schedule-wide=""
      aria-label={inSchedule ? t('scheduleOnAria', { city }) : t('scheduleAddAria', { city })}
      className={cn('t2f-focus', m.sched)}
      onClick={() => onToggle(eventId, !inSchedule)}
    >
      <span className={m.schedLead}>
        <Icon name={inSchedule ? 'calendar-check' : 'calendar-add'} size={18} strokeWidth={inSchedule ? 2.2 : 2} />
        {inSchedule ? lead : t('scheduleAdd')}
      </span>
      {inSchedule && note ? <span className={m.schedNote}>{note}</span> : null}
    </button>
  );
}

function Room({
  country,
  midnightMs,
  after,
  before,
  phone,
}: {
  country: MapCountry;
  midnightMs: number;
  after: boolean;
  /** До півночі — можна додати в графік. */
  before: boolean;
  phone: boolean;
}) {
  const t = useTranslations('liveMap.country');
  const stamps = useStamps();
  const got = stamps.some((s) => country.eventIds?.includes(s.eventId));
  const stamp = got ? (
    <div className={m.roomLine} data-room-stamp="got">
      <Icon name="stamp" size={22} className={m.yellow} />
      <span className={m.roomStrong}>{t('stampGot', { country: country.name, ...SEASON_VALUES })}</span>
    </div>
  ) : after ? (
    <div className={m.roomLine} data-room-stamp="missed">
      <Icon name="stamp" size={22} className={m.muted} />
      <span>
        <span className={m.roomStrong}>{t('stampMissed', { country: country.name, ...SEASON_VALUES })}</span>
        <span className={m.roomSub}>{t('stampMissedText')}</span>
      </span>
    </div>
  ) : (
    <div className={m.roomLine} data-room-stamp="ahead">
      <Icon name="stamp" size={22} className={m.yellow} />
      <span>
        <span className={m.roomStrong}>{t('stampTitle', { country: country.name, ...SEASON_VALUES })}</span>
        {phone ? null : <span className={m.roomSub}>{t('stampText')}</span>}
      </span>
    </div>
  );
  return (
    <div className={cn(m.room, phone && m.roomPhone)} data-country-room="">
      {phone ? <div className={zp.smallCap}>{t('roomTitle')}</div> : null}
      {stamp}
      <NextLink href={country.href} className={cn('t2f-focus', m.cta)} data-country-room-link="">
        {t('room')}
        <Icon name="arrow-right" size={18} />
      </NextLink>
      {before ? (
        <ScheduleWide
          midnightMs={midnightMs}
          eventId={country.streams?.[0]?.eventId ?? country.eventIds?.[0]}
          city={country.city ?? country.name}
        />
      ) : null}
    </div>
  );
}

/** Після півночі: наступна північ — відкриває той пояс у тому самому вікні. */
function NextMidnight({
  zone,
  onSelectZone,
}: {
  zone: MapZone;
  onSelectZone: (id: string) => void;
}) {
  const t = useTranslations('liveMap.country');
  const locale = useLocale();
  const now = useNow();
  return (
    <button
      type="button"
      className={cn('t2f-focus', m.next)}
      data-next-zone={zone.id}
      onClick={() => onSelectZone(zone.id)}
    >
      <StateSwatch state="live" className={m.zoneSw} />
      <span className={m.nextBody}>
        <span className={m.roomStrong}>
          {t('nextTitle', { offset: utcLabel(zone.offsetMinutes) })}
        </span>
        <span className={m.roomSub}>
          {t('nextIn', { dur: formatDurationShort(Math.max(0, zone.midnightMs - now), locale) })} ·{' '}
          {zone.countries.length > NEXT_NAMES
            ? t('nextMore', {
                names: zone.countries
                  .filter((c) => !NOT_FIRST.has(c.iso))
                  .slice(0, NEXT_NAMES)
                  .map((c) => c.name)
                  .join(', '),
                count: zone.countries.length - NEXT_NAMES,
              })
            : zone.countries.map((c) => c.name).join(', ')}
        </span>
      </span>
      <Icon name="chevron-right" size={16} />
    </button>
  );
}
