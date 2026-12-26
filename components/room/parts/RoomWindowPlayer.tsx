'use client';

/**
 * Плеєр вікна кімнати (S-ROOM, T097).
 *
 * - Вікно 1 (головне) — НЕ цей компонент: там стоїть `PlayerSlot id="main"`, і над ним сідає єдиний `PlayerHost`
 *   макета (перехід «країна → кімната» не перезапускає відео, FR-042). Лише воно має автозапуск (FR-040).
 * - Вікна 2–4 — окремі `YT.Player` (`lib/player/youtubeApi.ts`), створені БЕЗ автозапуску (політика YouTube: автозапуск
 *   лише в одного плеєра на сторінці, 2026-11-13) і з кадром наготові (`cueVideoById`). Поки людина не натиснула
 *   (`started`: «+», вибір для заміни, «Грати» на фасаді, «Звук сюди», клавіші 1–4 — кліки людини; повернене undo, відновлене зі збереження й `?w=` вікно лишається на фасаді), над ними — `ResumeCard` (фасад із мініатюрою).
 *   Грають без звуку, `playsinline`; звук перемикає кімната через `mute/unMute` з реєстру `roomPlayers`.
 * - Ланцюжок запасних джерел — `lib/player/chain.ts`: помилка → наступне джерело, `player:source-switched`
 *   для слота `room:N`. Вибране людиною джерело йде першим, як у головного плеєра.
 * - iframe живе у вузлі, яким не керує React (API замінює його); поверх відео нічого немає.
 * - Додана трансляція ще не почалась (`startsAt` попереду; 2026-11-11) — у вікні заглушка «Трансляція очікується» з
 *   відліком (без iframe — отже й без «на весь екран»); о `startsAt` вікно переходить у «готове» (фасад), само не грає.
 * - Святковий стан (SPEC-22b, як сторінка країни): вікно-місце (`auto`) до півночі понад 30 хв — сцена відліку замість відео;
 *   поки відео вантажиться — сцена ПІД плеєром (iframe прозорий, нічого поверх нього); не заграло за 12 с без помилки
 *   (`lib/player/stall`) — наступне джерело; усі відмовили — сцена на місці плеєра.
 */
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { emit } from '@/lib/events/bus';
import { advanceChain, facebookSelected, retryStarted, selectSource, type ChainCause } from '@/lib/player/chain';
import type { ChainSelection, PlayerSlotId, PlayerSource } from '@/lib/player/types';
import { createYouTubePlayer, YTState, type YouTubePlayerHandle } from '@/lib/player/youtubeApi';
import { useNow, useTimeSource } from '@/lib/time/TimeProvider';
import { getData } from '@/lib/data/load';
import { WaitingScene } from '@/components/player/CountdownScene';
import { eventKitScene, kitArt, kitSceneProps } from '@/components/player/KitArt';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { farAhead, sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import { createStallWatch, type StallWatch } from '@/lib/player/stall';
import { useGuestStore } from '@/stores/guest';
import { FacebookConsentCard } from '@/components/player/FacebookConsentCard';
import { FacebookPlayer } from '@/components/player/FacebookPlayer';
import { useFacebookSlots } from '@/components/room/hooks/useFacebookSlots';
import { ResumeCard } from './RoomGrid';
import { ROOM_SCENE_SIZES, RoomScene } from './RoomScene';

// ── Реєстр плеєрів вікон 2–4 (для перемикання звуку з кімнати) ─────────────

const players = new Map<number, YouTubePlayerHandle>();

export const roomPlayers = {
  get(slot: number): YouTubePlayerHandle | undefined {
    return players.get(slot);
  },
  entries(): [number, YouTubePlayerHandle][] {
    return [...players.entries()];
  },
};

const FRAME = 'relative aspect-video w-full min-h-player-min-height min-w-player-min-height overflow-hidden bg-surface';
/** Святковий стан: вузол iframe без тла — під ним сцена набору. */
const HOST_FRAME = FULL_SITE_BUILD ? 'relative aspect-video w-full min-h-player-min-height min-w-player-min-height overflow-hidden' : FRAME;

export interface RoomWindowPlayerProps {
  slot: number;
  eventId: string;
  sources: readonly PlayerSource[];
  /** Джерело, яке людина додала в кімнату. */
  preferredSourceId: string;
  /** Вікно додали як місце: до півночі понад 30 хв — сцена, далі трансляція сама. */
  auto?: boolean;
  title: string;
  /** Людина запустила вікно в цьому сеансі. */
  started: boolean;
  /** Це вікно зі звуком: після готовності вмикаємо звук, якщо людина вже вмикала його в сеансі. */
  hasSound: boolean;
  soundAllowed: boolean;
  /** Вікно згорнуте (телефон, розгорнутий чат): Facebook не має паузи, тож його iframe знімаємо. */
  folded?: boolean;
  onStart(slot: number): void;
}

export function RoomWindowPlayer({
  slot,
  eventId,
  sources,
  preferredSourceId,
  auto = false,
  title,
  started,
  hasSound,
  soundAllowed,
  folded = false,
  onStart,
}: RoomWindowPlayerProps) {
  const t = useTranslations('room.page');
  const time = useTimeSource();
  const slotId: PlayerSlotId = `room:${slot}`;
  const facebookConsent = useGuestStore((s) => s.consent.facebookVideo);
  const [failed, setFailed] = useState<string[]>([]);

  // Інше джерело чи подія у вікні (заміна) → новий ланцюжок, без старих недоступних.
  const [chainKey, setChainKey] = useState(`${eventId}|${preferredSourceId}`);
  const key = `${eventId}|${preferredSourceId}`;
  if (key !== chainKey) {
    setChainKey(key);
    setFailed([]);
  }

  // Трансляція, що запізнилась і щойно почалась, повертається на місце запасної (SPEC-21b).
  const [seenSources, setSeenSources] = useState(sources);
  if (sources !== seenSources) {
    setSeenSources(sources);
    setFailed((f) => retryStarted(f, seenSources, sources));
  }

  // Очікувана трансляція: заглушка до `startsAt`, далі вибір перераховується (ключ змінюється раз — о початку).
  const now = useNow();
  const preferredSrc = sources.find((s) => s.id === preferredSourceId);
  const startsAt = preferredSrc?.startsAt ? Date.parse(preferredSrc.startsAt) : NaN;
  const waiting = Number.isFinite(startsAt) && startsAt > now;
  // Святковий стан: вікно-місце до півночі понад 30 хв — сцена відліку, відео не вантажимо (як сторінка країни); обрана
  // людиною трансляція грає одразу, а коли до її початку доба й більше — теж сцена.
  const at = now > 0 ? now : time.now();
  const selection = useMemo<ChainSelection>(() => {
    void waiting;
    const ctx = { slot: slotId, eventId, sources, failed, facebookConsent, now: time.now() };
    const preferred = sources.find((s) => s.id === preferredSourceId);
    if (preferred && !failed.includes(preferred.id)) {
      const picked = selectSource({ ...ctx, sources: [preferred] });
      // Обрана людиною трансляція з Facebook без згоди — картка згоди, а не інша трансляція (як у головному плеєрі).
      if (picked.kind === 'source' || (FULL_SITE_BUILD && !auto && picked.kind === 'facebook-consent')) return picked;
    }
    return selectSource(ctx);
  }, [slotId, eventId, sources, failed, facebookConsent, time, preferredSourceId, waiting, auto]);
  const selectedId = selection.kind === 'source' ? selection.source.id : undefined;
  const sceneAhead = (auto && sceneAheadOfEvent(eventId, at, FULL_SITE_BUILD, selectedId)) || (waiting && farAhead(startsAt, at));

  const videoId = selection.kind === 'source' && selection.source.platform === 'youtube' ? (selection.source.videoId ?? null) : null;

  const run = started && videoId !== null && !waiting && !sceneAhead;
  const ready = videoId !== null && !waiting && !sceneAhead;
  // Facebook: картка згоди або його власний iframe; нашого плеєра у вікні тоді немає.
  const facebook = FULL_SITE_BUILD && !waiting && !sceneAhead && facebookSelected(selection);
  const live = useRef({ selection, failed, sources, eventId, facebookConsent, hasSound, soundAllowed, started, videoId, ready });
  useLayoutEffect(() => {
    live.current = { selection, failed, sources, eventId, facebookConsent, hasSound, soundAllowed, started, videoId, ready };
  });
  /** Відео, що справді заграло (чи чекає на «грати» людини) — iframe видно; інакше прозорий над сценою. */
  const [shownId, setShownId] = useState<string | null>(null);

  const handleBreak = useCallback(
    (cause: ChainCause) => {
      const c = live.current;
      if (c.selection.kind !== 'source') return;
      const tr = advanceChain(
        { slot: slotId, eventId: c.eventId, sources: c.sources, failed: c.failed, facebookConsent: c.facebookConsent, now: time.now() },
        { currentSourceId: c.selection.source.id, cause },
      );
      if (tr.type !== 'switched') return;
      setFailed(tr.failed);
      emit('player:source-switched', tr.switched);
    },
    [slotId, time],
  );

  const hostRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<YouTubePlayerHandle | null>(null);
  const creating = useRef(false);
  const unmounted = useRef(false);
  /** На місце відео стала сцена чи Facebook: плеєр YouTube на паузі, без звуку й поза реєстром кімнати. */
  const parked = useRef(false);
  const veiled = FULL_SITE_BUILD && run && shownId !== videoId;

  // Запущене вікно: не заграло за 12 с і без помилки — наступне джерело (`lib/player/stall`).
  const stallRef = useRef<StallWatch | null>(null);
  useEffect(() => {
    const w = createStallWatch(() => handleBreak({ type: 'not-live' }));
    stallRef.current = w;
    return () => {
      w.clear();
      if (stallRef.current === w) stallRef.current = null;
    };
  }, [handleBreak]);
  const stall = useMemo<StallWatch>(() => ({ arm: () => stallRef.current?.arm(), clear: () => stallRef.current?.clear(), buffering: () => stallRef.current?.buffering(), paused: () => stallRef.current?.paused() }), []);

  /** Старт відтворення — лише після дії людини (`started`): грає без звуку, звук — якщо це вікно зі звуком. */
  const startPlayback = useCallback(
    (handle: YouTubePlayerHandle) => {
      if (FULL_SITE_BUILD && !live.current.ready) return;
      handle.play();
      if (live.current.hasSound && live.current.soundAllowed) handle.unMute();
      if (FULL_SITE_BUILD) stall.arm();
    },
    [stall],
  );

  // Створення плеєра (один раз на вікно) — БЕЗ автозапуску, з кадром наготові (cue). Зміна відео: людина вже
  // запустила вікно → loadVideoById, ні → cueVideoById (кадр змінюється, але не грає).
  useEffect(() => {
    const h = handleRef.current;
    if (!ready || !videoId) {
      if (FULL_SITE_BUILD && h) {
        stall.clear();
        h.mute();
        h.pause();
        parked.current = true;
        if (players.get(slot) === h) players.delete(slot);
      }
      return;
    }
    if (h) {
      if (parked.current) {
        parked.current = false;
        players.set(slot, h);
        if (live.current.started && live.current.hasSound && live.current.soundAllowed) h.unMute();
      }
      if (live.current.started) {
        h.load(videoId);
        h.play();
        if (FULL_SITE_BUILD) stall.arm();
      } else h.cue(videoId);
      return;
    }
    const host = hostRef.current;
    if (!host || creating.current) return;
    creating.current = true;
    const mount = document.createElement('div');
    host.appendChild(mount);
    createYouTubePlayer(mount, {
      videoId,
      autoplay: false,
      handlers: {
        onReady: () => {
          const handle = handleRef.current;
          if (handle && live.current.started) startPlayback(handle);
        },
        onStateChange: (state) => {
          if (state === YTState.PLAYING || state === YTState.ENDED) stall.clear();
          else if (state === YTState.BUFFERING) stall.buffering();
          else if (state === YTState.PAUSED) stall.paused();
          if (state === YTState.PLAYING) setShownId(live.current.videoId);
          if (state === YTState.ENDED) handleBreak({ type: 'ended' });
        },
        onError: (code) => {
          stall.clear();
          handleBreak({ type: 'error', code });
        },
        onAutoplayBlocked: () => {
          const handle = handleRef.current;
          if (handle && live.current.started && !handle.isMuted()) {
            handle.mute();
            handle.play();
            return;
          }
          // Не провал: людина натисне «грати» в самому плеєрі — його видно.
          stall.clear();
          setShownId(live.current.videoId);
        },
      },
    })
      .then((handle) => {
        if (unmounted.current) {
          handle.destroy();
          return;
        }
        handleRef.current = handle;
        if (FULL_SITE_BUILD && !live.current.ready) {
          // Поки створювався, на місце відео стала сцена чи Facebook.
          handle.pause();
          parked.current = true;
          return;
        }
        players.set(slot, handle);
        const sel = live.current.selection;
        const wanted = sel.kind === 'source' ? sel.source.videoId : undefined;
        if (wanted) {
          if (live.current.started) {
            handle.load(wanted);
            if (FULL_SITE_BUILD) stall.arm();
          } else handle.cue(wanted);
        }
      })
      .catch((err: unknown) => console.error('[room player]', err))
      .finally(() => {
        creating.current = false;
      });
  }, [ready, videoId, slot, handleBreak, startPlayback, stall]);

  // Людина запустила вікно («Грати», «Звук сюди», «+» не рахується) → відтворення; скинула (заміна) → пауза.
  useEffect(() => {
    const h = handleRef.current;
    if (!h) return; // ще створюється: `onReady` запустить, якщо `started`
    if (started) startPlayback(h);
    else {
      stall.clear();
      h.pause();
    }
  }, [started, startPlayback, stall]);

  // Розмонтування вікна (прибрали, вікно стало головним, вихід з кімнати) — знищення плеєра.
  useEffect(() => {
    // Strict Mode: cleanup і одразу знову effect — плеєр, що ще створюється, лишається.
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      const h = handleRef.current;
      handleRef.current = null;
      if (players.get(slot) === h) players.delete(slot);
      h?.destroy();
    };
  }, [slot]);

  const markFacebook = useFacebookSlots((s) => s.mark);
  useEffect(() => {
    markFacebook(slot, facebook);
    return () => markFacebook(slot, false);
  }, [markFacebook, slot, facebook]);

  let fallback = null;
  const event = getData().eventsById.get(eventId);
  const country = getData().countriesByIso.get(event?.countryIso ?? '');
  /** Сцена відліку набору на місці плеєра (святковий стан). */
  const scene = (note?: string) => (
    <div className={FRAME} data-room-scene="">
      <RoomScene eventId={eventId} kind={waiting ? 'expected-scene' : 'countdown-scene'} className="absolute inset-0" {...(note ? { note } : {})} />
    </div>
  );
  if (FULL_SITE_BUILD && sceneAhead) {
    // Підпис і рядок сцени - за статусом місця чи «трансляція - за 30 хв до півночі» (`sceneStatusOf`).
    fallback = scene();
  } else if (waiting && country) {
    fallback = (
      <div className={FRAME}>
        <WaitingScene compact country={country} waitingFor={{ title, startsAt }} className="absolute inset-0" artNode={kitSceneProps(eventKitScene(eventId), ROOM_SCENE_SIZES).artNode} />
      </div>
    );
  } else if (facebook && selection.kind === 'facebook-consent') {
    // «Дозволити» — жест людини саме в цьому вікні: воно одразу й запускається.
    fallback = (
      <div className={FRAME} data-video-area="facebook-consent">
        <FacebookConsentCard onAllow={() => onStart(slot)} className="absolute inset-0" />
      </div>
    );
  } else if (facebook && started && selection.kind === 'source') {
    fallback = <div className={FRAME}>{folded ? null : <FacebookPlayer url={selection.source.url} />}</div>;
  } else if (!started) {
    const thumb = selection.kind === 'source' ? selection.source.videoId : undefined;
    fallback = <ResumeCard title={title} videoId={thumb} onActivate={() => onStart(slot)} />;
  } else if (!videoId && FULL_SITE_BUILD && event && country) {
    fallback = scene(t('unavailable'));
  } else if (!videoId) {
    fallback = (
      <div className={`${FRAME} flex items-center justify-center p-4`} role="status">
        <p className="text-body text-text-secondary">{t('unavailable')}</p>
      </div>
    );
  }

  return (
    <div data-player-slot={slotId} data-player-state={run || (facebook && started && selection.kind === 'source') ? 'video' : 'fallback'} className={FULL_SITE_BUILD ? 'relative w-full' : 'w-full'}>
      {fallback}
      {/* Святковий стан: сцена набору під iframe — видно, поки відео вантажиться; нічого поверх плеєра. */}
      {FULL_SITE_BUILD && run ? (
        <div data-video-under="" aria-hidden="true" className="pointer-events-none absolute inset-0">
          {kitArt(eventKitScene(eventId), ROOM_SCENE_SIZES)}
        </div>
      ) : null}
      {/* Вузол для iframe: без React-дітей. Схований, поки вікно показує фасад. */}
      <div
        ref={hostRef}
        hidden={!run}
        className={HOST_FRAME}
        {...(veiled ? { 'data-veiled': '', style: { opacity: 0, pointerEvents: 'none' as const } } : {})}
      />
    </div>
  );
}
