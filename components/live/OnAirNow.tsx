'use client';

/**
 * «Зараз в ефірі» на святковій головній (варіант В, рішення власника 2026-12-29): стіна екранів - перша велика (головна
 * трансляція), решта плитками; під нею - стрічка сцен відліку, які теж можна ввімкнути тут. «Показати всі» відкриває звичне
 * вікно вибору (десктоп - на місці чату, телефон - шторкою) з усіма трансляціями й сценами. Натиск на плитку перемикає
 * плеєр, «+» - у кімнату перегляду. «Мій графік» - лише країни графіка.
 */
import { useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { Carousel, CarouselArrow, useCarousel } from '@/components/primitives/Carousel';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { SectionHeader } from '@/components/primitives/SectionHeader';
import { useAddToRoom } from '@/components/room/hooks/useRoomViewport';
import { usePlayingTarget, useRoomToggle } from '@/components/room/hooks/useRoomToggle';
import { sourceTitle } from '@/components/room/roomShare';
import { useSchedule } from '@/lib/api/hooks/auth';
import { useLiveData } from '@/lib/api/hooks/live';
import { usePhone } from '@/lib/hooks/useMedia';
import type { StreamRowData } from '@/lib/live/countryData';
import { onAirRows, onAirScenes, wallOrder, type OnAirRow, type OnAirTab } from '@/lib/live/onAir';
import { windowThumb } from '@/lib/live/thumb';
import { useNow } from '@/lib/time/TimeProvider';
import { EventFilter, type EventFilterValue } from './EventFilter';
import { RoomAddConfirm } from './RoomAddConfirm';
import { ScheduleLockedBar } from './ScheduleLockedBar';
import s from './onAirNow.module.css';

/** Плиток поруч із великою: лише повні ряди (5 колонок: 6 або 11); телефон показує перші 6 (CSS). */
const smallCount = (n: number) => (n >= 11 ? 11 : n >= 6 ? 6 : n);
const SCENES_MAX = 14;

export interface OnAirNowProps {
  /** Ефір ще не готовий (перезавантаження): плитки-скелети тієї ж висоти. */
  pending?: boolean;
  airEventId?: string | null;
  scheduleLocked?: boolean;
  onScheduleLocked?: () => void;
  onGetPass?: () => void;
  onPick: (row: StreamRowData) => void;
  onShowAll: (tab: OnAirTab) => void;
  id?: string;
}

export function OnAirNow({ pending = false, airEventId, scheduleLocked = false, onScheduleLocked, onGetPass, onPick, onShowAll, id }: OnAirNowProps) {
  const t = useTranslations('liveCards.onAir');
  const tPicker = useTranslations('player.picker');
  const tStreams = useTranslations('country.streams');
  const tCarousel = useTranslations('primitives.carousel');
  const uid = useId();
  const now = useNow({ granularity: 'minute' });
  const data = useLiveData();
  const schedule = useSchedule();
  const [filter, setFilter] = useState<EventFilterValue>('all');
  const [confirming, setConfirming] = useState<string | null>(null);
  const strip = useCarousel();
  const phone = usePhone();
  const room = useRoomToggle();
  const addRoom = useAddToRoom();
  const playing = usePlayingTarget();
  const locked = filter === 'mine' && scheduleLocked;

  const all = useMemo(() => onAirRows(data, now, airEventId), [data, now, airEventId]);
  const scenes = useMemo(() => onAirScenes(data, now), [data, now]);
  const mine = useMemo(() => {
    const keys = new Set(schedule.map((e) => data.eventsById.get(e)).map((e) => (e ? `${e.countryIso}|${e.midnightMs}` : '')));
    return (r: StreamRowData) => keys.has(`${r.countryIso}|${r.midnightMs}`);
  }, [schedule, data]);
  const mineOnly = filter === 'mine' && !scheduleLocked;
  // Поки попереду є хоч одна північ (власник 2026-12-30).
  const ahead = useMemo(() => [...data.eventsById.values()].some((e) => e.midnightMs > now), [data, now]);
  const rows = wallOrder(data, mineOnly ? all.filter(mine) : all, now);
  const shownScenes = (mineOnly ? scenes.filter(mine) : scenes).slice(0, SCENES_MAX);
  const [big, ...rest] = rows;
  const small = rest.slice(0, smallCount(rest.length));

  const placeOf = (r: StreamRowData) => r.ownCity ?? data.citiesById.get(data.eventsById.get(r.eventId)?.cityId ?? '')?.name.uk ?? r.countryName;
  const asks = (r: StreamRowData) => phone || (room.full && !room.has(r.id));
  const current = playing ? { id: playing.sourceId, eventId: playing.eventId, title: sourceTitle(data, playing) } : null;

  const tile = (row: StreamRowData, kind: OnAirRow['onAirKind'] | 'scene', look: string | undefined) => {
    const on = playing?.sourceId === row.id;
    const place = placeOf(row);
    const thumb = windowThumb(row);
    const scene = kind === 'scene';
    const inRoom = !phone && room.has(row.id);
    const title = scene ? tPicker('sceneTitle', { place }) : row.title;
    return (
      <span className={cn(s.tile, look, on && s.on)} data-on-air={row.id}>
        <button type="button" aria-current={on ? 'true' : undefined} aria-label={`${title}. ${row.countryName}`} onClick={() => onPick(row)} className={cn('t2f-focus', s.pick)}>
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element -- мініатюра YouTube чи файл сцени, статичний експорт
            <img src={thumb} alt="" loading="lazy" decoding="async" draggable={false} style={scene ? { objectPosition: 'right center' } : undefined} />
          ) : null}
          <span className={s.shade} />
          {on ? <span className={s.playing}>{tPicker('playing')}</span> : null}
          <span className={s.text}>
            <span className={s.place}>
              <Flag code={row.flagCode} size="xs" decorative />
              <span>{place}</span>
            </span>
            {scene ? null : (
              <span className={s.kind}>
                <Icon name="broadcast-live" size={14} />
                <span>{t(`kind.${kind}`)}</span>
              </span>
            )}
          </span>
        </button>
        {on ? null : (
          <button
            type="button"
            aria-label={inRoom ? tStreams('inRoom', { title }) : tStreams('add', { title })}
            aria-pressed={phone ? undefined : inRoom}
            aria-expanded={asks(row) ? confirming === row.id : undefined}
            aria-controls={asks(row) && confirming === row.id ? `${uid}-confirm` : undefined}
            onClick={() => (asks(row) ? setConfirming(confirming === row.id ? null : row.id) : room.toggle({ sourceId: row.id, eventId: row.eventId }))}
            className={cn('t2f-focus t2f-press', s.plus)}
          >
            <span aria-hidden="true" className={cn(s.plusCircle, inRoom && s.plusOn)}>
              <Icon name={inRoom ? 'check' : 'plus'} size={16} strokeWidth={2.4} />
            </span>
          </button>
        )}
      </span>
    );
  };
  const confirm = (list: readonly StreamRowData[]) => {
    const row = list.find((r) => r.id === confirming);
    return row && asks(row) ? (
      <RoomAddConfirm
        id={`${uid}-confirm`}
        row={row}
        current={current}
        className={s.confirm}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          setConfirming(null);
          addRoom({ sourceId: row.id, eventId: row.eventId }, playing);
        }}
      />
    ) : null;
  };

  const body = pending ? (
    <div className={s.wall} aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <span key={i} className={cn(s.tile, i === 0 && s.big, 't2f-shine')} />
      ))}
    </div>
  ) : (
    <>
      {big ? (
        <>
          <ul className={s.wall} aria-label={t('title')}>
            <li className={s.big}>{tile(big, big.onAirKind, s.bigTile)}</li>
            {small.map((r) => (
              <li key={r.id}>{tile(r, r.onAirKind, undefined)}</li>
            ))}
          </ul>
          {confirm([big, ...small])}
        </>
      ) : (
        <p className={s.empty}>{mineOnly ? t('emptyMine') : t('empty')}</p>
      )}
      <button type="button" data-action="on-air-all" onClick={() => onShowAll('all')} className={cn('t2f-focus t2f-press t2f-transition', s.all)}>
        {t('showAll', { count: all.length })}
        <Icon name="chevron-right" size={18} />
      </button>
      {shownScenes.length ? (
        <div className={s.scenes}>
          <div className={s.scenesHead}>
            <h3>{t('scenes')}</h3>
            <button type="button" data-action="on-air-scenes" onClick={() => onShowAll('scenes')} className={cn('t2f-focus', s.link)}>
              {t('allScenes')}
              <Icon name="chevron-right" size={16} />
            </button>
            <span className={s.arrows}>
              <CarouselArrow dir="prev" size="md" label={tCarousel('prevEvents')} disabled={!strip.canPrev} onClick={strip.prev} />
              <CarouselArrow dir="next" size="md" label={tCarousel('nextEvents')} disabled={!strip.canNext} onClick={strip.next} />
            </span>
          </div>
          <Carousel label={t('scenes')} arrows="none" controller={strip}>
            {shownScenes.map((r) => (
              <span key={r.id} className={s.scene}>
                {tile(r, 'scene', s.sceneTile)}
              </span>
            ))}
          </Carousel>
          {confirm(shownScenes)}
        </div>
      ) : null}
    </>
  );

  return (
    <section id={id} aria-labelledby={`${uid}-h`} aria-busy={pending || undefined} data-on-air-now="" className={s.section}>
      <SectionHeader
        id={`${uid}-h`}
        className={s.head}
        title={
          <span className={s.title}>
            <i aria-hidden="true" />
            {t('title')}
          </span>
        }
        meta={ahead ? <span data-on-air-later="">{t('later')}</span> : undefined}
        action={<EventFilter value={filter} onValueChange={setFilter} scheduleLocked={scheduleLocked} label={t('filter')} hideLive className={s.filter} />}
      />
      {locked ? (
        <>
          <ScheduleLockedBar stack={phone} onGetPass={onGetPass} onInfo={onScheduleLocked} />
          <div inert aria-hidden="true" className={s.locked}>
            {body}
          </div>
        </>
      ) : (
        body
      )}
    </section>
  );
}
