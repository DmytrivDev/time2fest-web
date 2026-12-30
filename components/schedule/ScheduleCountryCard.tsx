'use client';

/**
 * Картка країни поясу в «Моєму графіку» (рішення власника 2026-11-06, дошка `Desk-Schedule-New` v4) — та сама, що
 * «Обрати трансляцію» / «Поточні трансляції» (`streamPicker.module.css` → `.pickCard`): рамка; угорі мініатюра 112 × 63
 * («▶», якщо трансляція є; інакше заглушка зі значком) і праворуч назва країни до двох рядків, круглий прапор із містом;
 * унизу — стан і круглий календарик (порожній — додати, жовтий — у графіку). Кнопка — вся картка: натиск будь-де додає країну
 * або прибирає (власник 2026-12-27). `adding` — «Додаєш» у вікні заміни: без календарика, посилання на сторінку країни.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { CalendarMark } from '@/components/live/CalendarButton';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { Tooltip } from '@/components/primitives/Tooltip';
import { useBroadcastLabel } from '@/components/prelaunch/useBroadcastLabel';
import { STREAM_TYPE_KEY } from '@/lib/live/streamType';
import { thumbOf } from '@/lib/live/thumb';
import type { ScheduleCountry } from '@/lib/schedule/scheduleCountry';
import s from '@/components/live/streamPicker.module.css';
import sc from './schedule.module.css';
import { useScheduleArt } from './scheduleArt';

export function ScheduleCountryCard({
  c,
  inSchedule,
  closed,
  adding = false,
  onToggle,
}: {
  c: ScheduleCountry;
  inSchedule: boolean;
  closed: 'past' | 'soon' | null;
  adding?: boolean;
  onToggle?: () => void;
}) {
  const t = useTranslations('schedulePage.zone');
  const tType = useTranslations('liveCards.eventCard.type');
  const tCard = useTranslations('liveCards.eventCard');
  const tNav = useTranslations('nav');
  const stateId = useId();
  const thumb = c.row && (c.group === 'live' || c.group === 'webcam') ? thumbOf(c.row) : undefined;
  const art = useScheduleArt();
  const broadcast = useBroadcastLabel();
  const label = c.byStatus
    ? c.unconfirmed ? broadcast.status('tbc') : broadcast.of(c.iso, c.zoneId).text
    : c.quiet
    ? broadcast.status(c.quiet)
    : c.group === 'live' && c.row
      ? t('liveKind', { kind: tType(STREAM_TYPE_KEY[c.row.kind]) })
      : c.group === 'main'
        ? t('expectedMain')
        : c.group === 'webcam'
          ? tType('webcam')
          : tType('countdownOnly');
  const main = (
    <>
      <span aria-hidden="true" className={s.thumb}>
        {thumb ? (
          // Мініатюра YouTube: зовнішня адреса, next/image без оптимізації тут зайвий.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" loading="lazy" decoding="async" />
        ) : art ? (
          art(c)
        ) : (
          <span className={sc.thumbIcon}>
            <Icon name={c.group === 'countdown' ? 'clock' : 'broadcast'} size={20} />
          </span>
        )}
        {thumb ? (
          <span className={s.playBtn}>
            <Icon name="play" size={16} />
          </span>
        ) : null}
      </span>
      <span className={s.text}>
        <span className={s.titleText}>{c.name}</span>
        <span className={s.sub}>
          <Flag code={c.flagCode} size="xs" decorative />
          <span className={s.subText}>{c.place}</span>
        </span>
      </span>
    </>
  );
  const state = (
    <span id={stateId} className={s.live}>
      <Icon
        name={c.group === 'live' ? 'broadcast-live' : c.group === 'countdown' ? 'clock' : 'broadcast'}
        size={16}
        className={c.group === 'live' ? 'text-primary' : 'text-text-secondary'}
      />
      {label}
    </span>
  );
  if (adding) {
    return (
      <li className={s.pickCard} data-schedule-country={c.key} data-group={c.group}>
        <NextLink href={c.href} className={cn('t2f-focus t2f-transition', s.pickMain, sc.cardLink)}>
          {main}
        </NextLink>
        <div className={s.pickFoot}>{state}</div>
      </li>
    );
  }
  const why = closed ? tCard(closed === 'past' ? 'scheduleClosedPast' : 'scheduleClosedSoon') : null;
  const action = inSchedule ? tCard('scheduleRemove', { city: c.name }) : tNav('addToSchedule', { city: c.name });
  const card = (
    // Недоступна - `aria-disabled`, а не `disabled`: інакше не було б підказки, чому.
    <button
      type="button"
      aria-pressed={inSchedule}
      aria-disabled={closed ? true : undefined}
      aria-label={why ? `${action}. ${why}` : action}
      aria-describedby={stateId}
      disabled={!closed && !onToggle}
      onClick={closed ? undefined : onToggle}
      className={cn('t2f-focus', sc.cardButton)}
    >
      <span className={s.pickMain}>{main}</span>
      <span className={s.pickFoot}>
        {state}
        <span className={s.pickBtns}>
          <CalendarMark inSchedule={inSchedule} closed={closed} className={s.pickCal} />
        </span>
      </span>
    </button>
  );
  return (
    <li className={cn(s.pickCard, inSchedule && s.pickCardOn)} data-schedule-country={c.key} data-group={c.group}>
      {why ? <Tooltip content={why}>{card}</Tooltip> : card}
    </li>
  );
}
