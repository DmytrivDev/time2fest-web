'use client';

/**
 * Кімната перегляду (S-ROOM, US3) — новий дизайн (дошки `Desk-Room-New`, `Phone-Room-New`, `Desk-Room-Notices`,
 * концепція `room-concept-2026-11-05.md`, власник 2026-11-05).
 *
 * Згори нічого: одразу вікна (1 — на всю ширину, 2–4 — сітка 2×2, вільні місця — плашки розміром із вікно; порожня
 * кімната — 4 місця, телефон — одне). Під вікнами — «Кімната перегляду · N з 4», відлік до найближчої півночі у вікнах і
 * рядок дій: «Додати / Замінити трансляцію», «Поділитися», «Режим вечірки», «⋯». Далі — обіцянка штампа, штамп
 * (головного вікна + «Ще в кімнаті»), пас, «Поточні трансляції», «Як працює кімната». «Перший ряд» прибрано
 * (рішення власника 2026-11-12); на його місці — смуга тостів (`ToastStrip`) одразу під рядком дій кімнати.
 *
 * Вікна:
 * - позиція в сітці = порядок `guest.room.windows`; перше — головне (штамп, чат країни). DOM вікон не переставляємо
 *   (CSS `order`), тож перетягування за смугу не перезапускає плеєри;
 * - спільний `PlayerHost` макета сидить у вікні `hostSlot` (не обов’язково першому): лише він має автозапуск (FR-040);
 *   вікна 2–4 — `RoomWindowPlayer`, стартують після дії людини, без звуку;
 * - звук в одному вікні: «Звук сюди», клавіші 1–4; звук, увімкнений кнопкою самого плеєра, кімната переносить туди.
 * Сповіщення — там, де сталася дія: прибране вікно 6 с лишається плиткою «Повернути» (десктоп; телефон — під рядком
 * дій), заміна — 6 с у смузі вікна. Кімната повна → «Що замінити?» у колонці чату / шторці (лише там).
 * Телефон: розгорнутий чат при 2 вікнах згортає вікно без звуку (пауза); горизонтально — два вікна поруч (CSS).
 *
 * Файл — лише склад: стан і ефекти розкладено по хуках `useRoom*` / `useSharedRoomLink`, розмітку — по
 * `RoomWindowsGrid`, `RoomInfoBar`, `RoomCurrentStreams` (WP-F).
 */
import { RoomSkeleton } from '@/components/skeleton/LiveSkeletons';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveChat } from '@/components/chat/hooks/useLiveChat';
import { useStamps } from '@/lib/api/hooks/passport';
import { useLiveData } from '@/lib/api/hooks/live';
import type { EventFilterValue } from '@/components/live/EventFilter';
import { MomentInflow } from '@/components/live/MomentInflow';
import { StampBlock } from '@/components/stamp/StampBlock';
import { BLUR_FROM_MS } from '@/components/live/Caption';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { useGetPass } from '@/components/pass/PassWindow';
import { streamRows } from '@/lib/live/countryData';
import { afterScene } from '@/lib/room/afterScene';
import { ENDED_CARD_MS, windowEndedAt } from '@/lib/room/windowEnd';
import { ToastStrip } from '@/components/toast/ToastStrip';
import { TOASTS_ON } from '@/lib/toast/enabled';
import { Button } from '@/components/primitives/Button';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { IconButton } from '@/components/primitives/IconButton';
import { useChatColumn } from '@/components/shell/OverlayManager';
import type { GuestRoomWindow } from '@/lib/data/types';
import { cityOf } from '@/lib/live/cityOf';
import { placeSourceId } from '@/lib/live/headline';
import { isSceneId } from '@/lib/live/sceneId';
import { useOptionalPlayer, useOptionalPlayerActions } from '@/lib/player/PlayerProvider';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import { hostWindow, roomLimit, soundOf, useRoom, useRoomStore } from '@/stores/room';
import { RoomCurrentStreams } from './parts/RoomCurrentStreams';
import { RoomHowTo } from './parts/RoomHowTo';
import { RoomInfoBar } from './parts/RoomInfoBar';
import { RoomWindowsGrid } from './parts/RoomWindowsGrid';
import { roomCountdown } from './roomCountdown';
import { sourceTitle } from './roomShare';
import { RoomPageContext } from './hooks/useRoomToggle';
import { useRoomActions } from './hooks/useRoomActions';
import { useRoomChatCountries } from './hooks/useRoomChatCountries';
import { useRoomFold } from './hooks/useRoomFold';
import { useRoomHostPlayer } from './hooks/useRoomHostPlayer';
import { useRoomLiveStreams } from './hooks/useRoomLiveStreams';
import { useRoomPicker } from './hooks/useRoomPicker';
import { useRoomShare } from './hooks/useRoomShare';
import { useRoomSound } from './hooks/useRoomSound';
import { useRoomViewport } from './hooks/useRoomViewport';
import { useSharedRoomLink } from './hooks/useSharedRoomLink';
import s from './room.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';

export function RoomLive() {
  const t = useTranslations('room.page');
  const tUndo = useTranslations('room.undo');
  const tCommon = useTranslations('common');
  const tChat = useTranslations('chat');
  const data = useLiveData();
  const player = useOptionalPlayer();
  const actions = useOptionalPlayerActions();
  const viewport = useRoomViewport();
  const phone = viewport === 'phone';
  const limit = roomLimit(viewport);
  const chatColumn = useChatColumn();
  const ready = useTimeReady();
  const now = useNow();
  const known = ready && now > 0;
  const minute = Math.floor(now / 60_000) * 60_000;
  const passWindows = useOfferWindows();

  const room = useRoom();
  const { started, hostSlot } = useRoomStore();
  const schedule = useSchedule();
  const stamps = useStamps();
  const hasPass = useHasPass();
  const getPass = useGetPass();

  // На телефоні видно до 2 вікон (збережені з десктопа 3–4 лишаються в `guest.room`).
  // Вікно-місце (`auto`) показує головну трансляцію місця, щойно вона йде, а доти — ту, з якою його додали.
  const windows = useMemo(
    () =>
      room.windows.slice(0, limit).map((w) => {
        const id = w.auto ? placeSourceId(data.chainsByEventId.get(w.eventId), minute, w.sourceId) : w.sourceId;
        return id === w.sourceId ? w : { ...w, sourceId: id };
      }),
    [room.windows, limit, data, minute],
  );
  const soundSlot = soundOf(windows, room.soundSlot);
  const main = windows[0] ?? null;
  const host = hostWindow(windows, hostSlot);
  const soundWindow = windows.find((w) => w.slot === soundSlot) ?? main;

  const { sharedMore, setSharedMore } = useSharedRoomLink({ known, data, limit });
  useRoomHostPlayer({ known, data, viewport, host, hostSlot, windows, player, actions });

  const titleOf = useCallback(
    (w: Pick<GuestRoomWindow, 'eventId' | 'sourceId'>) => sourceTitle(data, w),
    [data],
  );
  const { isHost, applySound, soundLive, moveSound, ownSound } = useRoomSound({
    windows,
    soundSlot,
    host,
    player,
    actions,
    titleOf,
  });
  const { undo, barNotice, remove, doUndo, replaceInto, undoReplace, drag, start } = useRoomActions({
    windows,
    soundSlot,
    soundLive,
    limit,
    viewport,
    host,
    applySound,
    titleOf,
  });
  const { roomZoneId, liveRows, slotState } = useRoomLiveStreams({
    data,
    known,
    now,
    minute,
    main,
    roomWindows: room.windows,
  });
  const { add, toggleFromCard, openPicker, openWindowPicker } = useRoomPicker({
    windows,
    soundSlot,
    soundLive,
    viewport,
    phone,
    limit,
    data,
    passWindows,
    titleOf,
    remove,
    replaceInto,
  });
  const { openShare, toggleMore } = useRoomShare({ windows, data, titleOf });
  const { eventIds, mainEvent, windowCountries, country, chatRoomCountry, setPickedIso } =
    useRoomChatCountries({ windows, main, data });
  const { nextMidnight, nextCities, timerText, stampCities } = roomCountdown({
    windows,
    data,
    known,
    now,
    stamps,
  });

  // Остання хвилина до найближчої півночі, поки у вікні з цією північчю йде відео: таймер розмитий, як на головній (п. 13).
  const timerVeiled =
    known &&
    nextMidnight !== undefined &&
    nextMidnight > now &&
    nextMidnight - now <= BLUR_FROM_MS &&
    windows.some((w) => {
      const ev = data.eventsById.get(w.eventId);
      return !!ev && ev.midnightMs === nextMidnight && streamRows(data, [ev], minute).find((r) => r.id === w.sourceId)?.status === 'live';
    });

  // Вікна, чия трансляція завершилась (п. 14): через 15 хв після півночі, якщо вже не йде наживо; 90 с «Трансляція
  // завершилась · Додати іншу», далі вікно зникає саме.
  const endedSeen = useRef(new Map<string, number>());
  const endedSlots = useMemo(() => {
    const out = new Set<number>();
    if (!known) return out;
    for (const w of windows) {
      if (isSceneId(w.sourceId)) continue; // сцена після півночі святкує далі, трансляції в ній не було
      const src = data.chainsByEventId.get(w.eventId)?.sources.find((x) => x.id === w.sourceId);
      if (windowEndedAt(now, data.eventsById.get(w.eventId), src) !== null) out.add(w.slot);
    }
    return out;
  }, [known, windows, data, now]);

  const chat = useLiveChat({
    chatColumn,
    room: chatRoomCountry ?? 'world',
    roomLabel: country ? tChat('roomCountryPicker', { country: country.name.uk }) : tChat('roomWorld'),
    panel: {
      country: country ? { iso: country.iso, name: country.name.uk } : undefined,
      countries: windowCountries,
      onCountryChange: setPickedIso,
    },
  });
  const { foldSlot, unfold } = useRoomFold({ phone, windows, soundSlot, started, isHost, actions });

  // Зникнення завершених вікон; відео головного вікна, що завершилось, зупиняємо (звук не лишається за карткою).
  useEffect(() => {
    const seen = endedSeen.current;
    const live = new Set<string>();
    for (const w of windows) {
      if (!endedSlots.has(w.slot)) continue;
      const key = `${w.slot}|${w.eventId}|${w.sourceId}`;
      live.add(key);
      const since = seen.get(key) ?? now;
      seen.set(key, since);
      if (host && w.slot === host.slot && since === now) actions?.setChain(null);
      if (now - since >= ENDED_CARD_MS) remove(w.slot, { silent: true });
    }
    for (const k of [...seen.keys()]) if (!live.has(k)) seen.delete(k);
  }, [endedSlots, windows, now, host, actions, remove]);
  // У вікні був лише відлік: за хвилину після півночі - наступна північ, трансляція чи сцена (власник 2026-12-31).
  useEffect(() => {
    if (!known) return;
    for (const w of windows) {
      const next = afterScene(now, w, windows, data);
      if (next) {
        useRoomStore.getState().replace(w.slot, next);
        return;
      }
    }
  }, [known, windows, data, now]);
  // «Додати іншу» на картці завершеної трансляції: вікно зникає, відкривається вибір трансляції.
  const openPickerRef = useRef(openPicker);
  useEffect(() => {
    openPickerRef.current = openPicker;
  });
  const addOther = useCallback(
    (slot: number) => {
      remove(slot, { silent: true });
      // Вибір відкриваємо після того, як кімната перерахується без цього вікна (тоді в ній є вільне місце).
      window.setTimeout(() => openPickerRef.current(), 0);
    },
    [remove],
  );

  // «Поточні трансляції» — картки подій із трансляцією зараз; «+» — одразу у вікно.
  const [currentFilter, setCurrentFilter] = useState<EventFilterValue>('all');
  const zoneMidnight = data.zonesById.get(roomZoneId ?? '')?.midnightMs ?? mainEvent?.midnightMs;
  const roomCtx = useMemo(() => ({ toggle: toggleFromCard }), [toggleFromCard]);

  // До готовності часу (статичний HTML до гідратації) сервер не знає ні розміру екрана, ні вікон кімнати — показував
  // 2×2 порожніх вікон і на телефоні. Тепер — той самий скелетон, що при переході (`room/loading.tsx`, 2026-11-10).
  if (!known) return <RoomSkeleton />;

  return (
    <RoomPageContext.Provider value={roomCtx}>
      {/* Десктоп: вікна на рівні з верхом чату, без бічних відступів (власник 2026-11-07); телефон — як було. */}
      <div data-room-page="" className={cn('flex flex-col', s.page)}>
        <RoomWindowsGrid
          data={data}
          known={known}
          now={now}
          minute={minute}
          phone={phone}
          windows={windows}
          player={player}
          schedule={schedule}
          stamps={stamps}
          started={started}
          soundSlot={soundSlot}
          ownSound={ownSound}
          soundLive={soundLive}
          isHost={isHost}
          titleOf={titleOf}
          undo={undo}
          barNotice={barNotice}
          drag={drag}
          foldSlot={foldSlot}
          slotState={slotState}
          passWindows={passWindows}
          onStart={start}
          onUnfold={unfold}
          onUndo={doUndo}
          onUndoReplace={undoReplace}
          onRemove={remove}
          onSound={(slot) => moveSound(slot, { apply: true })}
          onAdd={openPicker}
          onReplace={openWindowPicker}
          endedSlots={endedSlots}
          onAddOther={addOther}
        />
        <RoomInfoBar
          phone={phone}
          count={windows.length}
          limit={limit}
          soundLive={soundLive}
          soundTitle={soundWindow ? titleOf(soundWindow) : ''}
          nextMidnight={nextMidnight}
          nextCities={nextCities}
          timerText={timerText}
          timerVeiled={timerVeiled}
          chatButton={chat.showButton}
          onAdd={openPicker}
          onShare={openShare}
          onMore={toggleMore}
        />
        {/* Смуга тостів — під вікнами й рядком дій кімнати, та сама, що на головній (дошки `Desk-Toast-New`,
            `Phone-Toast-New`, 2026-11-12). */}
        {TOASTS_ON ? <ToastStrip variant={chatColumn ? 'desk' : 'phone'} bare className={s.toastStrip} /> : null}
        {phone && sharedMore !== null && sharedMore > limit && !undo ? (
          // Перевірка дошок 2026-11-14: посилання з 3–4 вікнами на телефоні показувало 2 без пояснення.
          <div className={s.notice} role="status" data-room-notice="shared-phone">
            <Icon name="info" size={18} />
            <span className={s.noticeText}>{t('sharedPhoneNotice', { count: sharedMore, hidden: sharedMore - limit })}</span>
            <IconButton aria-label={tCommon('close')} icon="close" onClick={() => setSharedMore(null)} />
          </div>
        ) : null}
        {phone && undo ? (
          <div className={s.notice} role="status" data-room-notice="">
            <Icon name="check" size={18} />
            <span className={s.noticeText}>{t('removed', { city: cityOf(undo.title) })}</span>
            <Button variant="ghost" compact iconLeft="undo" onClick={doUndo}>
              {tUndo('undo')}
            </Button>
            <span className={cn(s.progress, s.progressGrey)} aria-hidden="true" />
          </div>
        ) : null}
        {stampCities.length ? (
          <p className={s.promise} data-room-promise="">
            <Icon name="stamp" size={18} className="text-text-muted" />
            {t('promise', { cities: stampCities.join(', ') })}
          </p>
        ) : null}
        {/* Порожній контейнер (немає штампа, пропозиції й вікон моменту) не займає місця: раніше лишав ≈70 px порожнечі. */}
        <div className={cn('flex flex-col', s.inflow)}>
          {/* Штамп у кімнаті закривається «×» (постійний — лише на сторінці країни, власник 2026-11-06). */}
          <MomentInflow stamp={<StampBlock eventId={main?.eventId ?? null} roomEventIds={eventIds} />} label={t('heading')} />
        </div>
        <RoomCurrentStreams
          data={data}
          roomZoneId={roomZoneId}
          zoneMidnight={zoneMidnight}
          liveRows={liveRows}
          schedule={schedule}
          hasPass={hasPass}
          filter={currentFilter}
          onFilterChange={setCurrentFilter}
          onToggle={toggleFromCard}
          onAdd={add}
          phone={phone}
          onGetPass={() => getPass()}
          onPassInfo={passWindows.openPassInfoBoard}
        />
        <RoomHowTo className="mt-10" />
        {chatColumn ? chat.column : chat.dock}
      </div>
    </RoomPageContext.Provider>
  );
}
