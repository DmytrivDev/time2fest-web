'use client';

/**
 * O-STREAM-PICKER «Обрати трансляцію» за дошкою `Desk-ActionRow` (рішення власника 2026-11-01): кнопка під підписом
 * плеєра більше не веде на сторінку країни (туди веде назва над нею), а відкриває на місці чату (телефон — шторкою)
 * трансляції цієї півночі, що йдуть зараз: спершу країна поточної трансляції, нижче — решта поясу. Кожна — у рамці,
 * велика мініатюра з кнопкою «▶» (поточна — «Зараз грає» по центру мініатюри), назва — на всю ширину, нижче круглий
 * прапор з країною (один рядок) і «Наживо · Вебкамера».
 * Повний сайт (рішення власника 2026-12-25): три групи — основні трансляції (одна на місто), додаткові (решта святкувань,
 * телеканали, вебкамери) і сцени відліку всіх місць цієї півночі; у кожній спершу країна поточної трансляції.
 * Власник паса з країнами в найближчій півночі (2026-12-27): перша група — «У твоєму графіку» (`scheduleGroups`), підзаголовок
 * на країну: її трансляції, під ними сцена; далі ті самі групи без цих країн.
 * Натиск перемикає відео тут же (`setChain` з `preferredSourceId`); на телефоні шторка після вибору закривається.
 */
import { useTranslations } from 'next-intl';
import { ToggleGroup } from 'radix-ui';
import { useContext, useId, useMemo, useState, type CSSProperties } from 'react';
import { useAddToRoom } from '@/components/room/hooks/useRoomViewport';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { useOverlay } from '@/components/shell/OverlayManager';
import { useLiveData } from '@/lib/api/hooks/live';
import type { Dataset, Ms } from '@/lib/data/types';
import { streamRows, type StreamRowData } from '@/lib/live/countryData';
import { cityOf } from '@/lib/live/cityOf';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { sceneIdOf, isSceneId } from '@/lib/live/sceneId';
import { onAirRows, onAirScenes, type OnAirRow, type OnAirTab } from '@/lib/live/onAir';
import { sceneRowsForMidnight } from '@/lib/live/sceneRows';
import { HEADLINE_EVENTS } from '@/lib/live/headline';
import { sourceGroup } from '@/lib/live/sourceRank';
import { STREAM_TYPE_KEY } from '@/lib/live/streamType';
import { thumbOf } from '@/lib/live/thumb';
import { useOptionalPlayer, useOptionalPlayerActions } from '@/lib/player/PlayerProvider';
import { useNow } from '@/lib/time/TimeProvider';
import { canAddToRoom, RoomPageContext, usePlayingTarget, useRoomToggle } from '@/components/room/hooks/useRoomToggle';
import { RoomAddConfirm } from './RoomAddConfirm';
import { CalendarButton, scheduleClosed } from './CalendarButton';
import { countryZoneEvents } from '@/lib/schedule/countryZone';
import { usePhone } from '@/lib/hooks/useMedia';
import nn from './nowNext.module.css';
import s from './streamPicker.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';
import { scheduleGroups } from '@/lib/live/scheduleRows';
import { nearestZone } from '@/lib/room/nearestMidnight';
import { sourceTitle } from '@/components/room/roomShare';

export const STREAM_PICKER_ID = 'O-STREAM-PICKER';

/**
 * Трансляції, що йдуть зараз, у поясі події (та сама північ), за популярністю подій і порядком джерел. Порядок сталий:
 * вибір іншої трансляції лише переносить «Зараз грає», рядки місцями не міняються (правка власника 2026-11-01).
 */
export function liveRowsForMidnight(data: Dataset, midnightMs: Ms, now: Ms): StreamRowData[] {
  const events = data.events
    .filter((e) => e.midnightMs === midnightMs)
    .sort((a, b) => b.popularity - a.popularity || (a.id < b.id ? -1 : 1));
  return streamRows(data, events, now).filter((r) => r.status === 'live');
}

/** Скільки місць наступних півночей показує список головної. */
const AHEAD_MAX = 10;

/**
 * Головна (власник 2026-12-28): хто чекає на Нью-Йорк, вмикає його заздалегідь. Місця наступних півночей, де вже йде трансляція, —
 * по одній на місто: спершу шість головних місць, далі за часом півночі.
 */
export function liveRowsAhead(data: Dataset, midnightMs: Ms, now: Ms): StreamRowData[] {
  const events = data.events.filter((e) => e.midnightMs > midnightMs);
  const seen = new Set<string>();
  return streamRows(data, events, now)
    .filter((r) => r.status === 'live' && sourceGroup({ id: r.id }, data.chainsByEventId.get(r.eventId), now) === 'main' && !seen.has(r.eventId) && !!seen.add(r.eventId))
    .sort((a, b) => Number(HEADLINE_EVENTS.has(b.eventId)) - Number(HEADLINE_EVENTS.has(a.eventId)) || a.midnightMs - b.midnightMs)
    .slice(0, AHEAD_MAX);
}

export { thumbOf };

const SCENE_ROW: CSSProperties = { display: 'flex', alignItems: 'center', paddingInlineEnd: 4 };
const SCENE_MAIN: CSSProperties = { flex: 1, minWidth: 0, width: 'auto', alignItems: 'center', padding: 8 };
const SCENE_THUMB: CSSProperties = { width: 80, height: 45 };
/** Вкладки повного переліку: лишаються згори під час прокрутки. */
const TABS: CSSProperties = { position: 'sticky', top: 0, zIndex: 3, display: 'flex', flex: 'none', overflowX: 'auto', background: 'var(--color-surface)' };
const TAB: CSSProperties = { flex: '1 0 auto', justifyContent: 'center', paddingInline: 10 };
/** Сотні рядків: браузер малює лише видимі. */
const OFFSCREEN: CSSProperties = { contentVisibility: 'auto', containIntrinsicSize: 'auto 120px' };
const OFFSCREEN_SCENE: CSSProperties = { contentVisibility: 'auto', containIntrinsicSize: 'auto 62px' };

export interface StreamPickerProps {
  midnightMs: Ms;
  /** Країна поточної трансляції — окремою групою згори. */
  countryIso?: string;
  /** Після вибору (телефон закриває шторку). */
  onPicked?: () => void;
  /**
   * Сторінка країни (рішення 2026-11-05): готові рядки — трансляції країни й поясу в будь-якому стані (очікується, запис),
   * і вибір через сторінку (`onPick`), бо пульт сам знає, яку подію показує.
   */
  rows?: readonly StreamRowData[];
  onPick?: (row: StreamRowData) => void;
  /** «+» — у кімнату перегляду (правка власника 2026-11-05); без нього — поточна трансляція плеєра + обрана. */
  onAddToRoom?: (row: StreamRowData) => void;
  /** Календарик у рядку — «Додати в графік» (запис «країна + пояс»; без пасу — вікно пасу). */
  onToggleSchedule?: (eventId: string) => void;
  /** Що позначити вибраним (вікно кімнати); без нього — те, що показує плеєр сторінки. */
  currentId?: string | null;
  /** Вибір заміняє вікно кімнати: рядок і є дія, «+» зайвий. */
  replacing?: boolean;
  /** Що вже у вікнах кімнати (`takenIds`): рядки видно, але вони неактивні, з позначкою «У кімнаті». */
  taken?: ReadonlySet<string>;
  /** Головна: ще й місця наступних півночей (`liveRowsAhead`). */
  ahead?: boolean;
  /** «Показати всі» блоку «Зараз в ефірі» (2026-12-29): усі трансляції світу й усі сцени, з вкладками; значення - перша вкладка. */
  everything?: OnAirTab;
}

export function StreamPicker({
  midnightMs,
  countryIso,
  onPicked,
  rows: givenRows,
  onPick,
  onAddToRoom,
  onToggleSchedule,
  currentId: givenCurrent,
  replacing = false,
  taken,
  ahead = false,
  everything,
}: StreamPickerProps) {
  const t = useTranslations('player.picker');
  const tType = useTranslations('liveCards.eventCard.type');
  const tStatus = useTranslations('country.streams.status');
  const now = useNow({ granularity: 'minute' });
  const data = useLiveData();
  const player = useOptionalPlayer();
  const actions = useOptionalPlayerActions();
  const playerCurrent = player?.scene && player.eventId ? sceneIdOf(player.eventId) : player?.selection?.kind === 'source' ? player.selection.source.id : null;
  const currentId = givenCurrent !== undefined && FULL_SITE_BUILD ? givenCurrent : playerCurrent;
  const liveRows = useMemo(
    () => (givenRows ? [] : everything ? onAirRows(data, now) : liveRowsForMidnight(data, midnightMs, now)),
    [givenRows, everything, data, midnightMs, now],
  );
  const rows = givenRows ?? liveRows;
  const home = countryIso ? rows.filter((r) => r.countryIso === countryIso) : [];
  const rest = countryIso ? rows.filter((r) => r.countryIso !== countryIso) : rows;

  const roomPage = useContext(RoomPageContext);
  const schedule = useSchedule();
  const hasPass = useHasPass();
  // Графік — завжди найближча північ. Сторінка країни показує північ своєї сторінки, часто іншу: тоді беремо те, що йде.
  const mine = useMemo(() => {
    if (!FULL_SITE_BUILD || !hasPass || now <= 0 || everything) return [];
    const nearest = givenRows && !roomPage ? (nearestZone(data, now)?.midnightMs ?? midnightMs) : midnightMs;
    return scheduleGroups(data, schedule, nearest, nearest === midnightMs ? rows : liveRowsForMidnight(data, nearest, now), now);
  }, [hasPass, now, givenRows, roomPage, data, midnightMs, schedule, rows, everything]);

  const groups = useMemo(() => {
    if (!FULL_SITE_BUILD || everything) return null;
    const inMine = new Set(mine.flatMap((g) => [...g.streams, ...g.scenes]).map((r) => r.id));
    const own = (r: StreamRowData) => r.countryIso === countryIso;
    const sorted = [...rows.filter(own), ...rows.filter((r) => !own(r))].filter((r) => !inMine.has(r.id));
    const isMain = (r: StreamRowData) => sourceGroup({ id: r.id }, data.chainsByEventId.get(r.eventId), now) === 'main';
    return {
      main: sorted.filter(isMain),
      extra: sorted.filter((r) => !isMain(r)),
      scenes: sceneRowsForMidnight(data, midnightMs, countryIso).filter((r) => !inMine.has(r.id)),
    };
  }, [rows, data, now, midnightMs, countryIso, mine, everything]);
  const allScenes = useMemo(() => (everything ? onAirScenes(data, now) : []), [everything, data, now]);
  const [tab, setTab] = useState<OnAirTab>(everything ?? 'all');
  const tAir = useTranslations('liveCards.onAir');
  const aheadRows = useMemo(() => (ahead && FULL_SITE_BUILD && now > 0 ? liveRowsAhead(data, midnightMs, now) : []), [ahead, data, midnightMs, now]);
  const playing = usePlayingTarget();

  const tStreams = useTranslations('country.streams');
  const tRoom = useTranslations('room.add');
  const tWindow = useTranslations('room.window');
  const uid = useId();
  const [confirming, setConfirming] = useState<string | null>(null);
  const phone = usePhone();
  const room = useRoomToggle();
  const overlay = useOverlay();
  // Сторінка кімнати: «+» додає одразу (і на телефоні), повна кімната відкриває «Що замінити?».
  const confirm = phone && !roomPage;
  /** Підтвердження під рядком: телефон — завжди, комп’ютер — коли кімната повна (вибір вікна для заміни, 2026-12-27). */
  const asks = (row: StreamRowData) => !roomPage && (phone || (room.full && !room.has(row.id)));
  const addRoom = useAddToRoom();
  // Перше вікно порожньої кімнати — те, що зараз на екрані: трансляція, сцена чи місце, яке на неї чекає.
  const currentRow = FULL_SITE_BUILD
    ? playing
      ? { id: playing.sourceId, eventId: playing.eventId, title: sourceTitle(data, playing) }
      : null
    : (rows.find((r) => r.id === currentId) ?? null);
  // Повний перелік - сотні рядків: посекундно їх не перемальовуємо.
  const nowSec = useNow(everything ? { granularity: 'minute' } : undefined);
  const inSched = (eventId: string) =>
    countryZoneEvents(eventId).some((id) => schedule.includes(id));
  const add = (row: StreamRowData) => {
    if (onAddToRoom) onAddToRoom(row);
    else
      addRoom(
        { sourceId: row.id, eventId: row.eventId },
        FULL_SITE_BUILD ? playing : currentId && player?.eventId ? { sourceId: currentId, eventId: player.eventId } : null,
      );
    onPicked?.();
    // Далі — сторінка кімнати: список попередньої сторінки не лишається в колонці чату.
    overlay.close(STREAM_PICKER_ID);
  };

  const pick = (row: StreamRowData) => {
    if (onPick) onPick(row);
    else {
      const sources = data.chainsByEventId.get(row.eventId)?.sources ?? [];
      if (isSceneId(row.id)) actions?.setChain({ eventId: row.eventId, sources: [], scene: true });
      else actions?.setChain({ eventId: row.eventId, sources, preferredSourceId: row.id, ...(FULL_SITE_BUILD ? { explicit: true } : {}) });
    }
    onPicked?.();
  };

  /** «+» у кімнату: телефон і повна кімната — підтвердження під рядком, десктоп — одразу (✓). */
  const roomButton = (row: StreamRowData, title: string) => (
    <button
      type="button"
      aria-label={!confirm && room.has(row.id) ? tStreams('inRoom', { title }) : tStreams('add', { title })}
      aria-pressed={confirm ? undefined : room.has(row.id)}
      aria-expanded={asks(row) ? confirming === row.id : undefined}
      aria-controls={asks(row) && confirming === row.id ? `${uid}-${row.id}` : undefined}
      onClick={() =>
        asks(row) ? setConfirming(confirming === row.id ? null : row.id) : (roomPage ?? room).toggle({ sourceId: row.id, eventId: row.eventId })
      }
      className={cn('t2f-focus t2f-press rounded-full', nn.cal, s.pickCal)}
    >
      <span
        aria-hidden="true"
        className={cn(nn.calCircle, !confirm && room.has(row.id) && nn.plusOn, asks(row) && confirming === row.id && nn.plusOpen)}
      >
        <Icon name={!confirm && room.has(row.id) ? 'check' : 'plus'} size={16} strokeWidth={2.4} />
      </span>
    </button>
  );
  const roomConfirm = (row: StreamRowData) =>
    asks(row) && confirming === row.id ? (
      <RoomAddConfirm
        id={`${uid}-${row.id}`}
        row={row}
        current={currentRow}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          setConfirming(null);
          add(row);
        }}
        className={s.confirm}
      />
    ) : null;

  /** Сцени: низький рядок — мала картинка сцени (лише видимі вантажаться), місто, країна, «+» і календарик. */
  const sceneList = (items: readonly StreamRowData[], label: string) => (
    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={label}>
      {items.map((row) => {
        const on = row.id === currentId;
        const off = !!taken?.has(row.id);
        const thumb = thumbOf(row);
        return (
          <li key={row.id} style={everything ? OFFSCREEN_SCENE : undefined} className={cn(s.pickCard, on && s.pickCardOn, off && s.pickCardOff, confirming === row.id && s.pickCardOpen)}>
            <div style={SCENE_ROW}>
              <button
                type="button"
                aria-current={on ? 'true' : undefined}
                disabled={off}
                data-source={row.id}
                onClick={() => pick(row)}
                className={cn('t2f-focus t2f-transition', s.pickMain)}
                style={SCENE_MAIN}
              >
                <span aria-hidden="true" className={s.thumb} style={SCENE_THUMB}>
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- статичний експорт
                    <img src={thumb} alt="" loading="lazy" decoding="async" style={{ objectPosition: 'right center' }} />
                  ) : null}
                </span>
                <span className={s.text}>
                  <span className={s.titleText}>{row.title}</span>
                  <span className={s.sub}>
                    <Flag code={row.flagCode} size="xs" decorative />
                    <span className={s.subText}>{row.countryName}</span>
                  </span>
                  {on ? <span className="sr-only">{t('playing')}</span> : null}
                </span>
              </button>
              <span className={s.pickBtns}>
                {off ? <span className={s.takenText}>{on ? t('playing') : tRoom('inRoom')}</span> : null}
                {on || off || replacing ? null : roomButton(row, t('sceneTitle', { place: row.title }))}
                <CalendarButton
                  city={row.title}
                  inSchedule={inSched(row.eventId)}
                  closed={scheduleClosed(row.midnightMs, nowSec)}
                  onToggle={onToggleSchedule ? () => onToggleSchedule(row.eventId) : undefined}
                  className={s.pickCal}
                />
              </span>
            </div>
            {roomConfirm(row)}
          </li>
        );
      })}
    </ul>
  );

  const list = (items: readonly StreamRowData[], label: string) => (
    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={label}>
      {items.map((row) => {
        const on = row.id === currentId;
        const off = !!taken?.has(row.id);
        const thumb = thumbOf(row);
        return (
          <li
            key={row.id}
            style={everything ? OFFSCREEN : undefined}
            className={cn(s.pickCard, on && s.pickCardOn, off && s.pickCardOff, confirming === row.id && s.pickCardOpen)}
          >
            {/* Варіант A (дошка `Desk-Picker-Row`, рішення власника 2026-11-05): мініатюра й назва на всю ширину; знизу —
                рядок статусу й кнопки «+» і календарик, вирівняні по центру. */}
            <button
              type="button"
              aria-current={on ? 'true' : undefined}
              disabled={off}
              data-source={row.id}
              onClick={() => pick(row)}
              className={cn('t2f-focus t2f-transition', s.pickMain)}
            >
              <span aria-hidden="true" className={s.thumb}>
                {thumb ? (
                  // Мініатюра YouTube: зовнішня адреса, next/image без оптимізації тут зайвий.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumb} alt="" loading="lazy" decoding="async" />
                ) : null}
                {on ? (
                  <span className={s.playingTag}>{t('playing')}</span>
                ) : off ? (
                  <span className={cn(s.playingTag, s.takenTag)}>{tRoom('inRoom')}</span>
                ) : (
                  <span className={s.playBtn}>
                    <Icon name="play" size={16} />
                  </span>
                )}
              </span>
              <span className={s.text}>
                {/* Назва — на всю ширину (до двох рядків); прапор — круглий, у рядку з країною (правка власника 2026-11-01). */}
                <span className={s.titleText}>{row.title}</span>
                <span className={s.sub}>
                  <Flag code={row.flagCode} size="xs" decorative />
                  <span className={s.subText}>{row.countryName}</span>
                </span>
              </span>
            </button>
            <div className={s.pickFoot}>
              <span className={s.live}>
                {row.status === 'live' ? (
                  <>
                    <Icon name="broadcast-live" size={16} className="text-primary" />
                    {t('liveKind', { kind: tType(STREAM_TYPE_KEY[row.kind]) })}
                  </>
                ) : (
                  <>
                    <Icon name={row.status === 'recording' ? 'play' : 'broadcast'} size={16} />
                    {`${tStatus(row.status)} · ${tType(STREAM_TYPE_KEY[row.kind])}`}
                  </>
                )}
                {on ? <span className="sr-only">. {t('playing')}</span> : null}
              </span>
              <span className={s.pickBtns}>
                {on || off || replacing || !canAddToRoom(row.status) ? null : roomButton(row, row.title)}
                <CalendarButton
                  city={cityOf(row.title)}
                  inSchedule={inSched(row.eventId)}
                  closed={scheduleClosed(row.midnightMs, nowSec)}
                  onToggle={onToggleSchedule ? () => onToggleSchedule(row.eventId) : undefined}
                  className={s.pickCal}
                />
              </span>
            </div>
            {roomConfirm(row)}
          </li>
        );
      })}
    </ul>
  );

  if (everything) {
    const of = (kind: OnAirRow['onAirKind']) => (rows as readonly OnAirRow[]).filter((r) => r.onAirKind === kind);
    const parts = [
      { id: 'main' as const, items: of('main'), render: list },
      { id: 'tv' as const, items: of('tv'), render: list },
      { id: 'webcam' as const, items: of('webcam'), render: list },
      { id: 'scenes' as const, items: allScenes, render: sceneList },
    ];
    const shown = parts.filter((g) => (tab === 'all' || tab === g.id) && g.items.length > 0);
    return (
      <section data-window={STREAM_PICKER_ID} data-everything="" className="flex flex-col gap-3 px-4 pb-4">
        <ToggleGroup.Root
          type="single"
          aria-label={tAir('tabsLabel')}
          value={tab}
          onValueChange={(v) => {
            if (v) setTab(v as OnAirTab);
          }}
          className={nn.filter}
          style={TABS}
        >
          {(['all', ...parts.map((g) => g.id)] as const).map((k) => (
            <ToggleGroup.Item key={k} value={k} className={cn('t2f-focus', nn.seg)} style={TAB}>
              {tAir(`tab.${k}`)}
            </ToggleGroup.Item>
          ))}
        </ToggleGroup.Root>
        {shown.length === 0 ? <p className={s.empty}>{tAir('empty')}</p> : null}
        {shown.map((g, i) => (
          <div key={g.id} className={cn('flex flex-col gap-2', i > 0 && s.groupGap)} data-group={g.id}>
            <p className={s.lead}>
              {tAir(`group.${g.id}`)} <span className="font-normal text-text-muted">{g.items.length}</span>
            </p>
            {g.render(g.items, tAir(`group.${g.id}`))}
          </div>
        ))}
      </section>
    );
  }

  const countryName = home[0]?.countryName;
  if (groups) {
    const parts = [
      { id: 'main', label: t('groupMain'), items: groups.main, render: list },
      { id: 'extra', label: t('groupExtra'), items: groups.extra, render: list },
      { id: 'ahead', label: t('groupAhead'), items: aheadRows, render: list },
      { id: 'scenes', label: t('groupScenes'), items: groups.scenes, render: sceneList },
    ].filter((g) => g.items.length > 0);
    return (
      <section data-window={STREAM_PICKER_ID} className="flex flex-col gap-3 px-4 pb-4 pt-1">
        {parts.length === 0 && mine.length === 0 ? <p className={s.empty}>{t('empty')}</p> : null}
        {mine.length > 0 ? (
          <div className="flex flex-col gap-2" data-group="schedule">
            <p className={s.lead}>{tWindow('inSchedule')}</p>
            {mine.map((g) => (
              <div key={g.iso} className="flex flex-col gap-2" data-schedule-country={g.iso}>
                <p className={s.eyebrow}>{g.name}</p>
                {g.streams.length > 0 ? list(g.streams, g.name) : null}
                {g.scenes.length > 0 ? sceneList(g.scenes, `${g.name} · ${t('groupScenes')}`) : null}
              </div>
            ))}
          </div>
        ) : null}
        {parts.map((g, i) => (
          <div key={g.id} className={cn('flex flex-col gap-2', (i > 0 || mine.length > 0) && s.groupGap)} data-group={g.id}>
            <p className={s.lead}>{g.label}</p>
            {g.render(g.items, g.label)}
          </div>
        ))}
      </section>
    );
  }
  return (
    <section data-window={STREAM_PICKER_ID} className="flex flex-col gap-3 px-4 pb-4 pt-1">
      <p className={s.lead}>{givenRows ? t('eyebrowCountry') : t('eyebrow')}</p>
      {rows.length === 0 ? <p className={s.empty}>{t('empty')}</p> : null}
      {home.length ? (
        <div className="flex flex-col gap-2" data-group="country">
          <p className={s.eyebrow}>{countryName}</p>
          {list(home, countryName ?? '')}
        </div>
      ) : null}
      {rest.length ? (
        <div className={cn('flex flex-col gap-2', home.length > 0 && s.groupGap)} data-group="zone">
          {home.length ? <p className={s.eyebrow}>{t('restOfZone')}</p> : null}
          {list(rest, t('restOfZone'))}
        </div>
      ) : null}
    </section>
  );
}
