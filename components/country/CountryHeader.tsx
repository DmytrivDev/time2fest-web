'use client';

/**
 * C20 · CountryHeader — рядок країни (S-COUNTRY) за дошками `Desk-Country-Full`, `Phone-Country-Full` (рішення власника
 * 2026-11-05): невеликий, без фото.
 * Десктоп (без хлібних крихт — власник 2026-11-07; назва на рівні з верхом чату): круглий прапор, назва, «північ о 01:00 за вашим часом» і «Додати в графік»
 * (лише поки північ не минула). Країна з кількома поясами — під назвою стрічка поясів «UTC−5 · Нью-Йорк 07:00 …».
 * Телефон: рядок 60 px над відео — прапор, назва, «північ о …» (кілька поясів — кнопка «Нью-Йорк · UTC−5 · 07:00 ▾»,
 * шторка «Пояси …») і календарик. Поки розгорнуто чат чи відкрито шторку (`html[data-chat-dock-expanded]`), рядок плавно
 * складається: відео під’їжджає під шапку, висоти чату й шторок — як на головній; сторінка нікуди не прокручується.
 * `h1` — на сторінці (sr-only), тут назва — звичайний абзац. Назви — лише в називному відмінку.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { useDragScroll } from '@/components/primitives/Carousel';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { useScheduledLabel } from '@/components/schedule/useScheduledLabel';
import { useOverlay } from '@/components/shell/OverlayManager';
import type { Country } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import { ukOrdinal } from '@/lib/rating/rating';
import { useViewerZoneKnown } from '@/lib/time/TimeProvider';
import h from './countryHeader.module.css';
import m from '@/components/map/countryPanel.module.css';
import styles from '@/components/live/live.module.css';

export const ZONES_SHEET_ID = 'O-COUNTRY-ZONES';

export interface CountryZoneOption {
  /** Пояс (`utc-0500`); регіон США, що не головний у поясі, — `utc-0500@new-england` (`data-zone-option`). */
  id: string;
  /** «UTC−5». */
  utc: string;
  /** Головне місто поясу («Нью-Йорк»). */
  city: string;
  /** Північ поясу, мс epoch UTC. */
  midnightMs: number;
  /** «3 трансляції» / «лише відлік». */
  note?: string;
  /** SPEC-24: адреса сторінки поясу/регіону — вкладка стає посиланням (`aria-current="page"` на поточній). */
  href?: string;
  /** SPEC-24 (США): підпис групи — пояс («UTC−5»); між групами — розділювач з ним, у вкладці пояс не повторюється. */
  group?: string;
}

/** Опції з початком групи: `group` — підпис групи перед першою опцією групи (лише коли групи задано). */
function withGroups(zones: readonly CountryZoneOption[]): { zone: CountryZoneOption; group?: string }[] {
  return zones.map((zone, i) =>
    zone.group && zone.group !== zones[i - 1]?.group ? { zone, group: zone.group } : { zone },
  );
}

export interface CountryHeaderProps {
  country: Pick<Country, 'iso' | 'name' | 'flagCode' | 'gender'>;
  /** Північ головної події вибраного поясу. */
  midnightMs: number;
  /** Після півночі (+15 с): «північ була о …», без «Додати в графік». */
  after: boolean;
  /** Країни з кількома поясами; менше двох — без вибору поясу. */
  zones?: readonly CountryZoneOption[];
  selectedZoneId?: string;
  onZoneChange?(zoneId: string): void;
  /** Графік: стан і перемикач (без нього кнопок немає). */
  inSchedule?: boolean;
  onToggleSchedule?(): void;
  /** Часовий пояс глядача (тести, історії); типово — пояс браузера. */
  timeZone?: string;
  /** Після півночі головне святкування в «Рейтингу святкувань» — чіп «★ 4,5 · 6-те місце ›» (рішення власника 2026-11-07). */
  rating?: { score: number; place: number };
  /** Видимий рядок замість назви країни (передстартовий сайт: «Новий рік 2027 — Кірибаті»); типово — назва. */
  displayName?: string;
  className?: string;
}

/** Назва, що не влазить в один рядок (телефон) чи тісниться з кнопкою графіка (десктоп): дрібніша, рядок росте, не обрізається. */
const LONG_NAME = 24;
const LONG_NAME_RATED = 18;

/** «У графіку · нагадаємо за 15 хв»: частини окремо - за довгої назви нагадування стає другим рядком. */
function ScheduledText({ midnightMs }: { midnightMs: number }) {
  const text = useScheduledLabel(midnightMs);
  const [lead, ...rest] = text.split(' · ');
  const note = rest.join(' · ');
  return (
    <span className={h.schedText}>
      <span>{lead}</span>
      {note ? <span className={h.schedDot}> · </span> : null}
      {note ? <span className={h.schedNote}>{note}</span> : null}
    </span>
  );
}

/** `short` — телефон: «★ 4,5 · №6», щоб назва країни лишалась в один рядок. */
function RatingChip({ rating, short = false }: { rating: { score: number; place: number }; short?: boolean }) {
  const t = useTranslations('country.header');
  const score = rating.score.toFixed(1).replace('.', ',');
  const place = ukOrdinal(rating.place);
  return (
    <NextLink
      href="/rating/"
      data-rating-chip=""
      aria-label={t('ratingAria', { score, place })}
      className={cn('t2f-focus', h.ratingChip)}
    >
      <Icon name="star" size={14} className={h.ratingStar} />
      {short ? t('ratingChipShort', { score, place: rating.place }) : t('ratingChip', { score, place })}
      {short ? null : <Icon name="chevron-right" size={12} />}
    </NextLink>
  );
}

function ZonesList({
  zones,
  selected,
  onPick,
  timeZone,
}: {
  zones: readonly CountryZoneOption[];
  selected?: string;
  onPick(id: string): void;
  timeZone?: string;
}) {
  const t = useTranslations('country.header');
  // Вкладки-посилання (SPEC-24): список посилань з `aria-current`; інакше — як раніше, радіогрупа.
  const links = zones.some((z) => z.href);
  return (
    <div
      role={links ? undefined : 'radiogroup'}
      aria-label={t('zones')}
      className={h.sheetList}
      {...(links ? { 'data-zone-links': '' } : {})}
    >
      {withGroups(zones).map(({ zone: z, group }) => {
        const on = z.id === selected;
        const body = (
          <>
            <span aria-hidden="true" className={cn(h.radio, on && h.radioOn)}>
              {on ? <Icon name="check" size={14} strokeWidth={2.6} /> : null}
            </span>
            <span className={h.sheetText}>
              <span className={h.sheetCity}>{z.group ? z.city : `${z.city} · ${z.utc}`}</span>
              {z.note ? <span className={h.sheetNote}>{z.note}</span> : null}
            </span>
            <span className={h.sheetTime}>
              <b>{formatClock(z.midnightMs, timeZone ? { timeZone } : {})}</b>
              <span>{t('yourTime')}</span>
            </span>
          </>
        );
        return (
          <Fragment key={z.id}>
            {/* Підпис групи (США — пояс): наявний стиль підпису шторки (`sheetNote`), відступ — як у рядка (12 px). */}
            {group ? (
              <p data-zone-group={group} className={cn(h.sheetNote, 'm-0 px-3 pt-1')}>
                {group}
              </p>
            ) : null}
            {z.href ? (
              <NextLink
                href={z.href}
                aria-current={on ? 'page' : undefined}
                data-zone-option={z.id}
                onClick={() => onPick(z.id)}
                className={cn('t2f-focus', h.sheetRow, on && h.sheetRowOn)}
              >
                {body}
              </NextLink>
            ) : (
              <button
                type="button"
                role="radio"
                aria-checked={on}
                data-zone-option={z.id}
                onClick={() => onPick(z.id)}
                className={cn('t2f-focus', h.sheetRow, on && h.sheetRowOn)}
              >
                {body}
              </button>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

export function CountryHeader({
  country,
  midnightMs,
  after,
  zones,
  selectedZoneId,
  onZoneChange,
  inSchedule = false,
  onToggleSchedule,
  timeZone,
  rating,
  displayName,
  className,
}: CountryHeaderProps) {
  const t = useTranslations('country.header');
  const tSched = useTranslations('liveMap.country');
  const overlay = useOverlay();
  // Смуга поясів ширша за рядок (Австралія — 5 поясів): мишею тягнемо, як інші стрічки сайту; дотик і тачпад — самі.
  const chipsRef = useRef<HTMLDivElement>(null);
  useDragScroll(chipsRef, '[data-zone-option]');
  // Поточна вкладка за краєм ряду (США — 15 регіонів, В13): ряд прокручується до неї, сторінка — ні.
  useEffect(() => {
    const row = chipsRef.current;
    const on = row
      ? [...row.querySelectorAll<HTMLElement>('[data-zone-option]')].find((el) => el.dataset.zoneOption === selectedZoneId)
      : undefined;
    if (!row || !on) return;
    const r = row.getBoundingClientRect();
    const o = on.getBoundingClientRect();
    if (o.left < r.left || o.right > r.right) row.scrollLeft += o.left - r.left - (r.width - o.width) / 2;
  }, [selectedZoneId]);

  const name = country.name.uk;
  const shownName = displayName ?? name;
  const long = shownName.length > LONG_NAME;
  // Телефон, після півночі: поруч ще чіп рейтингу - місця на назву менше.
  const longRow = shownName.length > (rating ? LONG_NAME_RATED : LONG_NAME);
  // Час «за твоїм часом»: до гідратації — заповнювач, одразу після — час глядача (не лише коли батько перемалюється).
  useViewerZoneKnown();
  const tz = timeZone ? { timeZone } : {};
  const time = formatClock(midnightMs, tz);
  const bold = (chunks: ReactNode) => <b className="font-semibold text-text">{chunks}</b>;
  const timeLine = after
    ? t.rich('midnightWas', { time, b: bold })
    : t.rich('midnightAt', { time, b: bold });
  const multi = !!zones && zones.length >= 2;
  const selected = multi ? zones.find((z) => z.id === selectedZoneId) : undefined;
  const links = multi && zones.some((z) => z.href);
  const schedule = !after && onToggleSchedule;
  const schedAria = inSchedule
    ? tSched('scheduleOnAria', { city: name })
    : tSched('scheduleAddAria', { city: name });

  const openZones = () => {
    if (!zones) return;
    overlay.open({
      id: ZONES_SHEET_ID,
      kind: 'accent',
      chrome: 'board',
      title: t('zonesTitle', { country: name }),
      // США: «6 поясів · 15 регіонів — у кожному свій штамп» (у кожного регіону своя подія й штамп).
      description: zones.some((z) => z.group)
        ? t('zonesRegionsSub', { count: new Set(zones.map((z) => z.group)).size, regions: zones.length })
        : t('zonesSub', { count: zones.length }),
      content: (
        <div className="px-4 pb-4 pt-1">
          <ZonesList
            zones={zones}
            selected={selectedZoneId}
            timeZone={timeZone}
            onPick={(id) => {
              // Вкладка-посилання: перехід робить саме посилання; тут лише закрити шторку.
              if (!zones.find((z) => z.id === id)?.href) onZoneChange?.(id);
              overlay.close(ZONES_SHEET_ID);
            }}
          />
        </div>
      ),
    });
  };

  return (
    <div data-country-header="" data-after={after ? '' : undefined} className={className}>
      {/* Телефон: рядок над відео; складається, поки відкриті чат чи шторка. */}
      {/* `data-dock-above` — на обгортці, що складається: ChatDock стежить за її розміром і перемірює висоту чату й шторок. */}
      <div className={styles.phoneOnly}>
        <div data-dock-above="" className={h.rowWrap}>
          <div className={h.rowClip}>
            <div data-country-row="" className={cn(h.row, longRow && h.rowLong)}>
              <Flag code={country.flagCode} size="md" decorative />
              <div className={h.rowText}>
                <p className={h.rowName}>{shownName}</p>
                {multi && selected ? (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={t('zonesPick', { zone: `${selected.city} · ${selected.utc}` })}
                    onClick={openZones}
                    className={cn('t2f-focus', h.zoneBtn)}
                  >
                    {selected.city} · {selected.utc} · {time}
                    <Icon name="chevron-down" size={14} />
                  </button>
                ) : (
                  <p className={h.rowTime}>{timeLine}</p>
                )}
              </div>
              {rating ? <RatingChip rating={rating} short /> : null}
              {schedule ? (
                <IconButton
                  icon={inSchedule ? 'calendar-check' : 'calendar-add'}
                  variant="ring"
                  aria-pressed={inSchedule}
                  aria-label={schedAria}
                  data-schedule-header=""
                  onClick={onToggleSchedule}
                  className={cn('shrink-0', inSchedule && 'text-highlight')}
                />
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Десктоп. */}
      <div className={cn(styles.deskOnly, h.desk)}>
        <div className={cn(h.deskRow, long && h.deskLong)}>
          <Flag code={country.flagCode} size="xl" decorative />
          <div className={h.deskText}>
            <p className={h.deskName}>{shownName}</p>
            {multi ? null : <p className={h.deskTime}>{timeLine}</p>}
            {rating ? <RatingChip rating={rating} /> : null}
          </div>
          {schedule ? (
            <button
              type="button"
              aria-pressed={inSchedule}
              aria-label={schedAria}
              data-schedule-header=""
              onClick={onToggleSchedule}
              className={cn('t2f-focus', m.sched, h.deskSched)}
            >
              <Icon
                name={inSchedule ? 'calendar-check' : 'calendar-add'}
                size={18}
                strokeWidth={inSchedule ? 2.2 : 2}
              />
              {inSchedule ? <ScheduledText midnightMs={midnightMs} /> : t('addToSchedule')}
            </button>
          ) : null}
        </div>
        {multi ? (
          <div
            ref={chipsRef}
            role={links ? undefined : 'radiogroup'}
            aria-label={t('zones')}
            className={h.chips}
            {...(links ? { 'data-zone-links': '' } : {})}
          >
            {withGroups(zones).map(({ zone: z, group }) => {
              const on = z.id === selectedZoneId;
              const label = (
                <>
                  {z.group ? z.city : `${z.utc} · ${z.city}`}
                  <span className={h.chipTime}>{formatClock(z.midnightMs, tz)}</span>
                </>
              );
              return (
                <Fragment key={z.id}>
                  {/* Розділювач групи (США — пояс, рішення власника В13): наявний стиль підпису рядка (`rowTime`), у межах висоти ряду. */}
                  {group ? (
                    <span data-zone-group={group} className={cn(h.rowTime, 'flex flex-none items-center')}>
                      {group}
                    </span>
                  ) : null}
                  {z.href ? (
                    <NextLink
                      href={z.href}
                      aria-current={on ? 'page' : undefined}
                      data-zone-option={z.id}
                      className={cn('t2f-focus', h.chip, on && h.chipOn)}
                    >
                      {label}
                    </NextLink>
                  ) : (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={on}
                      data-zone-option={z.id}
                      onClick={() => onZoneChange?.(z.id)}
                      className={cn('t2f-focus', h.chip, on && h.chipOn)}
                    >
                      {label}
                    </button>
                  )}
                </Fragment>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}
