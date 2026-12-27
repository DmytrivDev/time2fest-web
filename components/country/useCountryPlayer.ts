/**
 * Пульт сторінки країни (сторінки поясу/регіону, SPEC-24): пояс — з адреси сторінки (`/country/<країна>/<пояс>/`), фокус з адреси, ланцюжок плеєра, режим «Відлік», ручний вибір трансляції,
 * «Подивитися північ ще раз», «Головне святкування почалось · Перемкнути». Виокремлено з `CountryLive.tsx` (WP-F);
 * сторінка сама НЕ переходить за ефіром (FR-024) — подія задається лише двічі (див. шапку `CountryLive.tsx`), список її джерел іде за сервером.
 */
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlayingTarget } from '@/components/room/hooks/useRoomToggle';
import { useAddToRoom } from '@/components/room/hooks/useRoomViewport';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { isSceneId, sceneIdOf } from '@/lib/live/sceneId';
import { leadingSource } from '@/lib/live/sourceRank';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import type { Country, Dataset, Ms, ScheduledEvent, StreamChain } from '@/lib/data/types';
import { captionPhase, handoverMoment } from '@time2fest/rules/time';
import { isMainLive, mainLiveLine, mainSourceOf } from '@/lib/engine/mainCelebration';
import { sourceStatus } from '@/lib/engine/sourceStatus';
import type { StreamRowData } from '@/lib/live/countryData';
import { countryPagesOf, mainPage, pageBySlug, pageOfCity, pageOfZone } from '@/lib/pages/countryPages';
import { countryHref } from '@/lib/player/BroadcastController';
import { useOptionalPlayer, useOptionalPlayerActions } from '@/lib/player/PlayerProvider';
import { useTimeSource } from '@/lib/time/TimeProvider';
import type { PlayerSource } from '@/lib/player/types';
import { countryChainInput, countryFocusFrom, isScene, nextAfter, pageEvents, placeOf, scrollToPlayer, type CountryFocus } from './countryHelpers';

interface Args {
  data: Dataset;
  iso: string;
  country: Country;
  now: Ms;
  known: boolean;
  minute: Ms;
  /** Слаг сторінки поясу/регіону з адреси; `null` — сторінка країни з одним поясом. */
  pageSlug?: string | null;
}

export function useCountryPlayer({ data, iso, country, now, known, minute, pageSlug = null }: Args) {
  const player = useOptionalPlayer();
  const actions = useOptionalPlayerActions();
  // Сторінки країни (SPEC-24): пояс сторінки — з адреси, вкладки — посилання на інші сторінки; вибору поясу в стані немає.
  const pages = useMemo(() => countryPagesOf(data, country), [data, country]);
  const page = useMemo(() => pageBySlug(pages, pageSlug) ?? mainPage(pages), [pages, pageSlug]);
  const zoneId = page?.zoneId ?? null;
  const mainEvent = useMemo(() => (page ? pageEvents(data, iso, page)[0] : undefined), [data, iso, page]);

  // Подія, яку людина сама обрала в «Трансляціях у цьому поясі» (інша країна з тією самою північчю).
  const [pickedEventId, setPickedEventId] = useState<string | null>(null);
  // Людина сама обрала трансляцію (дотик до трансляції, `?s=` в адресі) — для «Головне святкування почалось · Перемкнути».
  const [manual, setManual] = useState(false);
  const playing = player?.eventId ? data.eventsById.get(player.eventId) : undefined;
  // Режим «Відлік» (рішення 2026-11-05): сцена Time2Fest на місці відео — точна північ без затримки.
  const [countdown, setCountdown] = useState(false);

  // «Наше» — подія міст цієї сторінки (у США — свого регіону) або обрана людиною на сторінці.
  const playingOurs = !!playing && (!!page?.cityIds.includes(playing.cityId) || playing.id === pickedEventId);

  // Пояс і подія з адреси (`?e=` / `?zone=`, власник 2026-11-10: «щоб перекидало на те, на що клікнув») — важливіші
  // за пояс за замовчуванням і за подію, яку вже грає плеєр.
  // Подія з адреси — лише з міст цієї сторінки; подія чи пояс іншої сторінки країни — заміна адреси (AC-9).
  const readFocus = useCallback(
    (e: string | null, zone: string | null, s: string | null = null) => {
      if (!page) return null;
      const focus = countryFocusFrom(data, iso, [page.zoneId], e, zone, s);
      if (focus?.eventId && !page.cityIds.includes(data.eventsById.get(focus.eventId)?.cityId ?? '')) return null;
      return focus;
    },
    [data, iso, page],
  );
  const router = useRouter();
  /** `?e=` події іншої сторінки країни (чи `?zone=` іншого поясу) → та сторінка, `e` і `s` лишаються; інакше — `false`. */
  const redirectElsewhere = useCallback(
    (e: string | null, zone: string | null, s: string | null): boolean => {
      if (!page) return false;
      const ev = e ? data.eventsById.get(e) : undefined;
      const target =
        ev && ev.countryIso === iso
          ? pageOfCity(pages, ev.cityId)
          : !ev && zone && zone !== page.zoneId
            ? pageOfZone(pages, zone)
            : undefined;
      if (!target || target === page) return false;
      const q = new URLSearchParams();
      if (ev) q.set('e', ev.id);
      if (ev && s && (isScene(s, ev.id) || data.chainsByEventId.get(ev.id)?.sources.some((x) => x.id === s))) q.set('s', s);
      const qs = q.toString();
      router.replace(qs ? `${target.path}?${qs}` : target.path);
      return true;
    },
    [data, iso, page, pages, router],
  );
  const [urlFocus, setUrlFocus] = useState<CountryFocus | null>(null);
  const onUrlFocus = useCallback(
    (e: string | null, zone: string | null, s: string | null) => {
      if (redirectElsewhere(e, zone, s)) return;
      setUrlFocus(readFocus(e, zone, s));
    },
    [readFocus, redirectElsewhere],
  );
  const appliedFocus = useRef<string | null>(null);

  /** Що плеєр отримав від цієї сторінки: подія, вибір людини й список джерел на ту мить. */
  const time = useTimeSource();
  const sentRef = useRef<{ eventId: string; sourceId?: string; chain: StreamChain | undefined } | null>(null);
  const send = useCallback(
    (eventId: string, sourceId?: string) => {
      const chain = data.chainsByEventId.get(eventId);
      const picked = sourceId && (isScene(sourceId, eventId) || chain?.sources.some((x) => x.id === sourceId)) ? sourceId : undefined;
      sentRef.current = { eventId, ...(picked ? { sourceId: picked } : {}), chain };
      actions?.setChain(countryChainInput(data, eventId, picked, time.now()));
    },
    [actions, data, time],
  );
  // Сервер змінив джерела події (свіжий список після відкриття, знайдена чи зупинена трансляція) — плеєр бере новий список;
  // вибір людини лишається, те саме відео не перезапускається (2026-12-25: сторінка лишалася зі списком зі збірки).
  const playerEventId = player?.eventId ?? null;
  useEffect(() => {
    const sent = sentRef.current;
    if (!sent || playerEventId !== sent.eventId || data.chainsByEventId.get(sent.eventId) === sent.chain) return;
    send(sent.eventId, sent.sourceId);
  }, [data, playerEventId, send]);

  // Один раз після того, як час відомий: ланцюжок головної події сторінки, якщо плеєр не грає подію цієї сторінки
  // (прийшли з ефіру — «Лишитися тут ›» — відео не перезапускається). Далі — лише дії людини.
  // Є подія в адресі — її відкриває ефект нижче (адресу читаємо й тут: `FocusFromUrl` може змонтуватися пізніше).
  const initRef = useRef(false);
  useEffect(() => {
    if (!known || !actions || initRef.current) return;
    initRef.current = true;
    const sp = new URLSearchParams(window.location.search);
    if (redirectElsewhere(sp.get('e'), sp.get('zone'), sp.get('s'))) return;
    if (readFocus(sp.get('e'), sp.get('zone'))) return;
    if (playing && page?.cityIds.includes(playing.cityId) && player?.selection) {
      // Прийшли з ефіру: відео грає далі; обране замість головного святкування — вибір людини.
      const main = countryChainInput(data, playing.id).preferredSourceId;
      const now = player.scene ? sceneIdOf(playing.id) : player.selection.kind === 'countdown-scene' ? undefined : player.selection.source.id;
      if (player.scene) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- одноразово: стан сторінки з плеєра, що прийшов із ефіру
        setCountdown(true);
        setManual(true);
      } else if (player.explicit && now) setManual(true);
      sentRef.current = { eventId: playing.id, ...(now && (player.scene || player.explicit || (main && now !== main)) ? { sourceId: now } : {}), chain: data.chainsByEventId.get(playing.id) };
      return;
    }
    if (mainEvent) send(mainEvent.id);
    // Лише перший раз, коли час відомий.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [known, actions]);

  // Адреса з поясом / подією: відкрити саме їх (і при першому показі, і коли адреса змінилася на цій же сторінці).
  useEffect(() => {
    if (!known || !actions) return;
    let focus = urlFocus;
    if (!focus && appliedFocus.current === null) {
      const sp = new URLSearchParams(window.location.search);
      focus = readFocus(sp.get('e'), sp.get('zone'), sp.get('s'));
    }
    if (!focus) return;
    const key = `${focus.zoneId}|${focus.eventId ?? ''}|${focus.sourceId ?? ''}`;
    if (appliedFocus.current === key) return;
    appliedFocus.current = key;
    const main = mainEvent;
    const target = focus.eventId ?? main?.id ?? null;
    // Подія з адреси відома лише після монтування.
    setCountdown(isSceneId(focus.sourceId));
    setPickedEventId(focus.eventId && focus.eventId !== main?.id ? focus.eventId : null);
    setManual(!!focus.sourceId);
    if (target && (player?.eventId !== target || focus.sourceId)) send(target, focus.sourceId ?? undefined);
    // Лише на зміну адреси (і перший раз, коли час відомий).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlFocus, known, actions]);

  const shownEvent: ScheduledEvent | undefined = playingOurs ? playing : mainEvent;
  const current = placeOf(data, shownEvent);
  const selection = player?.selection ?? null;
  const currentSource =
    selection && selection.kind !== 'countdown-scene' && player?.eventId === shownEvent?.id
      ? data.chainsByEventId
          .get(shownEvent?.id ?? '')
          ?.sources.find((s) => s.id === selection.source.id)
      : undefined;
  const currentStreamId = currentSource?.id ?? null;

  const next = useMemo(
    () => (shownEvent ? placeOf(data, nextAfter(data, shownEvent, minute)) : null),
    [data, shownEvent, minute],
  );
  const phase =
    known && shownEvent
      ? captionPhase(now, shownEvent, 'remote', next?.event ?? null, {
          hasReplay: !!currentSource?.replay,
        })
      : null;
  const expected = useMemo(
    () =>
      shownEvent
        ? (data.chainsByEventId.get(shownEvent.id)?.sources ?? []).some(
            (s) => sourceStatus(s, minute) === 'expected',
          )
        : false,
    [data, shownEvent, minute],
  );

  // Дотик до трансляції (правка власника 2026-11-11): своя країна — вмикається тут і сторінка йде вгору до плеєра (ще не
  // почалась — заглушка «Очікуйте трансляцію»); інша країна поясу — перехід на її сторінку з цією трансляцією.
  const select = useCallback(
    (row: StreamRowData) => {
      // Графік («У твоєму графіку») показує найближчу північ: та сама країна в іншому поясі — теж інша сторінка.
      if (row.countryIso !== iso || (mainEvent && data.eventsById.get(row.eventId)?.zoneId !== mainEvent.zoneId)) {
        const other = data.countriesByIso.get(row.countryIso);
        if (other) router.push(countryHref(other, { eventId: row.eventId, sourceId: row.id }));
        return;
      }
      setCountdown(isSceneId(row.id)); // сцена — той самий режим «Відлік», лише для обраного місця
      setPickedEventId(row.eventId);
      setManual(true);
      send(row.eventId, row.id);
      scrollToPlayer();
    },
    [send, data, iso, mainEvent, router, setCountdown],
  );
  // «Відео | Відлік»: «Відлік» — ланцюжок без джерел (плеєр показує сцену); «Відео» — знову головна подія поясу.
  const setMode = useCallback(
    (on: boolean) => {
      setCountdown(on);
      setManual(false);
      if (!mainEvent) return;
      if (!on) return send(mainEvent.id);
      sentRef.current = null;
      actions?.setChain({ eventId: mainEvent.id, sources: [], ...(FULL_SITE_BUILD ? { scene: true } : {}) });
    },
    [actions, send, mainEvent, setCountdown],
  );
  const addRoom = useAddToRoom();
  const onScreen = usePlayingTarget();
  // «+»: трансляція йде в кімнату (`stores/room`), головне вікно — те, що грає зараз; далі відкривається кімната (US3).
  const addToRoom = useCallback(
    (row: StreamRowData) =>
      addRoom(
        { sourceId: row.id, eventId: row.eventId },
        (FULL_SITE_BUILD ? onScreen : null) ?? (currentSource && shownEvent ? { sourceId: currentSource.id, eventId: shownEvent.id } : null),
      ),
    [addRoom, currentSource, shownEvent, onScreen],
  );

  const watchAgain = useCallback(() => {
    const replay = currentSource?.replay;
    if (!replay || !shownEvent) return;
    if (!replay.videoId) {
      window.open(replay.url, '_blank', 'noopener');
      return;
    }
    const src: PlayerSource = {
      id: `${currentSource.id}:replay`,
      platform: 'youtube',
      videoId: replay.videoId,
      url: replay.url,
      order: 0,
      status: 'live',
      embeddable: true,
      isLive: true,
      alwaysOn: true,
    };
    sentRef.current = null;
    actions?.setChain({ eventId: shownEvent.id, sources: [src] });
  }, [actions, currentSource, shownEvent]);

  const mainSource = mainEvent ? mainSourceOf(data.chainsByEventId.get(mainEvent.id)) : null;
  const playingSel = player?.selection;
  // Людина обрала сцену відліку місця, а його трансляція пішла: той самий рядок «почалось · Перемкнути» (2026-12-25).
  // До півночі понад 30 хв сторінка сама ще показує сцену — перемикати нема на що.
  const pinnedScene = manual && countdown && !!player?.scene && !!shownEvent;
  const sceneMain = pinnedScene ? leadingSource(data.chainsByEventId.get(shownEvent.id), now) : null;
  const sceneMainLive = !!sceneMain && isMainLive(sceneMain, now) && now < handoverMoment(shownEvent!.midnightMs);
  const held = sceneAheadOfEvent(mainEvent?.id, now);
  const mainLive =
    known && sceneMainLive && !held
      ? true
      : known && !held && mainEvent && mainSource && playing && playingSel && playingSel.kind !== 'countdown-scene'
      ? mainLiveLine({
          now,
          main: { eventId: mainEvent.id, source: mainSource },
          midnightMs: mainEvent.midnightMs,
          playing: { eventId: playing.id, sourceId: playingSel.source.id, midnightMs: playing.midnightMs },
          manual: manual && !countdown,
          stampHint: false, // рядок підказки про штамп віддає `PlayerBlock` (останні 60 с до півночі)
          handoverAt: handoverMoment(mainEvent.midnightMs),
        })
      : false;
  const sceneMainId = sceneMainLive ? sceneMain!.id : null;
  const shownId = shownEvent?.id;
  const switchToMain = useCallback(() => {
    if (sceneMainId && shownId) {
      setCountdown(false);
      send(shownId, sceneMainId);
      return;
    }
    if (!mainEvent) return;
    setManual(false);
    setPickedEventId(null);
    send(mainEvent.id);
  }, [send, mainEvent, sceneMainId, shownId, setCountdown]);
  const mainPlace = sceneMainId ? shownEvent : mainEvent;
  const mainCity = mainPlace ? (data.citiesById.get(mainPlace.cityId)?.name.uk ?? country.name.uk) : '';

  return {
    player,
    actions,
    pages,
    page,
    zoneId,
    mainEvent,
    pickedEventId,
    manual,
    playing,
    playingOurs,
    countdown,
    shownEvent,
    current,
    currentSource,
    currentStreamId,
    next,
    phase,
    expected,
    select,
    setMode,
    addToRoom,
    watchAgain,
    switchToMain,
    onUrlFocus,
    mainLive,
    mainCity,
  };
}
