'use client';

/**
 * PlayerProvider (ІНВ 4.1, research.md 3): тримає один екземпляр YouTube IFrame API на весь сеанс
 * `(live)`-макета, поточне джерело ланцюжка, `muted` і «людина вмикала звук у цьому сеансі».
 * Сторінки не рендерять плеєр: вони ставлять `PlayerSlot`, а `PlayerHost` сідає над ним.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { emit } from '@/lib/events/bus';
import { useNow, useTimeSource } from '@/lib/time/TimeProvider';
import type { SourceErrorCode } from '@time2fest/contracts';
import { getService } from '@/lib/api/services';
import { advanceChain, consentEventFor, facebookSelected, isPlayable, retryStarted, selectPreferred, type ChainCause } from './chain';
import type { ChainSelection, PlayerSlotId, PlayerSource, PlayerSourceSwitched } from './types';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { closedSourceIds, sceneAheadOfEvent } from './sceneAhead';
import { awaitsStart } from '@/lib/engine/startedFirst';
import { createStallWatch, type StallWatch } from './stall';
import { shouldReport } from './sourceErrors';
import { createYouTubePlayer, YTState, type YouTubePlayerHandle } from './youtubeApi';
import { useStoreValue, useValueStore, type ValueStore } from './valueStore';

const SOUND_KEY = 't2f:session:soundEnabled';

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'autoplay-blocked';

export interface PlayerChainInput {
  eventId: string;
  sources: readonly PlayerSource[];
  /**
   * Вибране людиною джерело (сторінка країни, дотик до рядка трансляції): береться першим, якщо придатне
   * й не позначене недоступним; інакше — звичайний порядок ланцюжка.
   */
  preferredSourceId?: string;
  /**
   * Головне святкування за замовчуванням (головна, сторінка країни; 2026-11-13): поки бажане джерело не почалось — і коли
   * час початку невідомий чи вже минув, — на місці відео заглушка «Трансляція очікується», а не інша трансляція.
   */
  waitForPreferred?: boolean;
  /** Трансляцію обрала людина: грає одразу, а не за 30 хв до півночі місця (`lib/player/sceneAhead`). */
  explicit?: boolean;
  /** Людина обрала сцену відліку місця: сцена лишається, хоч би яка трансляція з'явилась. */
  scene?: boolean;
}

export interface PlayerState {
  eventId: string | null;
  /** `null` — ланцюжок ще не задано (сторінка без ефіру або дані не завантажені). */
  selection: ChainSelection | null;
  /** Відео, яке зараз має грати хост (YouTube); `null` — хост схований. */
  videoId: string | null;
  /** Адреса відео Facebook, яке зараз стоїть у слоті (`FacebookPlayer`, згода є); стану, помилок і звуку воно не віддає. */
  facebookUrl?: string | null;
  status: PlayerStatus;
  muted: boolean;
  soundEnabledInSession: boolean;
  lastSwitch: PlayerSourceSwitched | null;
  /** На місці відео — сцена, яку обрала людина (`PlayerChainInput.scene`). */
  scene?: boolean;
  /** Ланцюжок обрала людина (`PlayerChainInput.explicit`). */
  explicit?: boolean;
  /** Трансляція, що стане на місце сцени за 30 хв до півночі (зараз на екрані сцена). */
  heldSourceId?: string | null;
}

export interface PlayerActions {
  /** Задати ланцюжок події. Той самий `eventId` і ті самі джерела — нічого не змінює. */
  setChain(input: PlayerChainInput | null): void;
  /** `GuestState.consent.facebookVideo` (пише стор гостя; тут лише перерахунок вибору). */
  setFacebookConsent(granted: boolean): void;
  /** Лише в обробнику жесту користувача. */
  unmute(): void;
  mute(): void;
  /** Кімната: чи звук належить вікну цього плеєра. `false` — новий плеєр стартує без звуку, навіть коли звук уже вмикали. */
  allowSound(allowed: boolean): void;
  /** Кнопка «Грати» після `onAutoplayBlocked`. */
  play(): void;
  pause(): void;
  /** Фактичний стан звуку плеєра (кнопка звуку YouTube теж його змінює); кімната стежить, щоб звук був в одному вікні. */
  isMuted(): boolean;
  /** Фактично чути (не mute, гучність > 0, плеєр готовий) — для плашки «Звук тут» у кімнаті. */
  isAudible(): boolean;
}

interface PlayerInternals {
  slotElement: HTMLElement | null;
  /** Повертає функцію зняття реєстрації (лише свого елемента). */
  registerSlot(id: PlayerSlotId, el: HTMLElement): () => void;
  /** Хост віддає свій контейнер; повертає функцію від’єднання (Strict Mode-безпечну). */
  attachHost(host: HTMLElement): () => void;
}

// Стан і внутрішнє плеєра — сховищами (`valueStore`, 2026-12-23): ланцюжок і слот ставляться одразу після гідратації, і
// нове значення контексту змусило б React викинути серверний HTML ще не гідратованих меж `Suspense` нижче (сторінка країни,
// блоки time2fest.com — CLS 0.4–0.8 на повільній мережі). Зі сховищем оновлення термінові (відео не чекає гідратації
// решти сторінки), а межі не чіпаються. Історії й тести можуть класти в контекст і просте значення.
const StateContext = createContext<ValueStore<PlayerState> | PlayerState | null>(null);
const ActionsContext = createContext<PlayerActions | null>(null);
const InternalsContext = createContext<ValueStore<PlayerInternals> | PlayerInternals | null>(null);

/** Людина вмикала звук у цьому сеансі (sessionStorage); спільне з звуком сцени відліку. */
export function readSoundFlag(): boolean {
  try {
    return sessionStorage.getItem(SOUND_KEY) === '1';
  } catch {
    return false;
  }
}

const noopSubscribe = () => () => {};

export function writeSoundFlag(): void {
  try {
    sessionStorage.setItem(SOUND_KEY, '1');
  } catch {
    // без збереження
  }
}

const SCENE: ChainSelection = { kind: 'countdown-scene' };

const youtubeSelected = (sel: ChainSelection | null) => sel?.kind === 'source' && sel.source.platform === 'youtube';

function sameSources(a: readonly PlayerSource[], b: readonly PlayerSource[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const o = b[i];
    return !!o && s.id === o.id && s.videoId === o.videoId && s.order === o.order && s.embeddable === o.embeddable && s.isLive === o.isLive && s.status === o.status && s.startsAt === o.startsAt && (s.platform !== 'facebook' || s.url === o.url);
  });
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const time = useTimeSource();
  const timeRef = useRef(time);
  useLayoutEffect(() => {
    timeRef.current = time;
  }, [time]);
  const now = useCallback(() => timeRef.current.now(), []);

  const [chain, setChainState] = useState<PlayerChainInput | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [facebookConsent, setFacebookConsentState] = useState(false);
  const [status, setStatus] = useState<PlayerStatus>('idle');
  const [muted, setMuted] = useState(true);
  const [unmutedHere, setUnmutedHere] = useState(false);
  // sessionStorage читаємо без розбіжності гідратації: на сервері й під час гідратації — false.
  const soundFlag = useSyncExternalStore(noopSubscribe, readSoundFlag, () => false);
  const soundEnabledInSession = soundFlag || unmutedHere;
  const [lastSwitch, setLastSwitch] = useState<PlayerSourceSwitched | null>(null);
  const [slotElement, setSlotElement] = useState<HTMLElement | null>(null);
  const [hostElement, setHostElement] = useState<HTMLElement | null>(null);
  /** Пауза Facebook — лише зняти iframe (згорнуте вікно кімнати); інакше його не зупинити. */
  const [facebookPaused, setFacebookPaused] = useState(false);

  const handleRef = useRef<YouTubePlayerHandle | null>(null);
  const creatingRef = useRef(false);
  const destroyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slotsRef = useRef(new Map<PlayerSlotId, HTMLElement>());
  /** Плеєр поставлено на паузу, бо на сторінці немає слоту (див. ефект нижче). */
  const pausedForNoSlot = useRef(false);

  const chainRef = useRef<PlayerChainInput | null>(null);
  const soundAllowed = useRef(true);

  // Очікувані джерела (`startsAt`) стають придатними самі: ключ змінюється, щойно настає `startsAt` котрогось із них,
  // і вибір перераховується без перезавантаження (US2 acc.2). Провайдер перерендерюється щосекунди, але значення
  // контекстів мемоізовані — діти не перерендерюються.
  const clockNow = useNow();
  const startedKey = useMemo(() => {
    if (!chain) return '';
    return chain.sources
      .filter((s) => s.startsAt !== undefined && Date.parse(s.startsAt) <= clockNow)
      .map((s) => (awaitsStart(s, clockNow) ? `${s.id}?` : s.id))
      .join('|');
  }, [chain, clockNow]);
  // Чий час ще не настав (60 / 30 / 10 хв до півночі): сайт сам цього не вмикає; обране людиною — поза межею.
  const closedKey = chain && !chain.scene && !chain.explicit ? closedSourceIds(chain.eventId, clockNow > 0 ? clockNow : time.now()).join('|') : '';

  // Вибір джерела: зміна ланцюжка, згоди, списку недоступних чи початок очікуваного джерела.
  const picked = useMemo<ChainSelection | null>(() => {
    void startedKey;
    if (!chain) return null;
    if (chain.scene) return SCENE;
    const ctx = { slot: 'main' as const, eventId: chain.eventId, sources: chain.sources, failed, facebookConsent, now: time.now() };
    if (!FULL_SITE_BUILD || chain.explicit) return selectPreferred(ctx, chain);
    // Грає найкраще з того, що вже йде й чий час настав; на святкування, що ще не почалось, телеефір не чекає — воно саме
    // стане на його місце (власник 2026-12-28). Нічого такого — як раніше: заглушка головного чи сцена.
    const closed = new Set(closedKey.split('|'));
    const running = chain.sources.filter((s) => !closed.has(s.id) && isPlayable(s, ctx.now));
    const now = running.length ? selectPreferred({ ...ctx, sources: running }, chain) : null;
    return now && now.kind !== 'countdown-scene' ? now : selectPreferred(ctx, chain);
  }, [chain, failed, facebookConsent, time, startedKey, closedKey]);
  // Святковий стан: час трансляції ще не настав (`lib/player/sceneAhead`) — сцена відліку, навіть коли вона вже йде; відео не
  // вантажимо. Обране людиною показуємо одразу (і трансляцію, і сцену). Під час гідратації
  // (годинник ще 0) — за часом джерела.
  const pickedId = picked && picked.kind !== 'countdown-scene' ? picked.source.id : undefined;
  const sceneAhead = !!chain?.scene || (!chain?.explicit && sceneAheadOfEvent(chain?.eventId, clockNow > 0 ? clockNow : time.now(), FULL_SITE_BUILD, pickedId));
  const selection = picked && sceneAhead ? SCENE : picked;
  const heldSourceId = sceneAhead && picked?.kind === 'source' ? picked.source.id : null;

  // Стан для обробників IFrame API (вони створюються один раз).
  const live = useRef({ chain, failed, facebookConsent, selection });
  useLayoutEffect(() => {
    live.current = { chain, failed, facebookConsent, selection };
  }, [chain, failed, facebookConsent, selection]);

  // Facebook — єдине придатне джерело, згоди немає → подія для PlayerBlock (картка на місці плеєра).
  useEffect(() => {
    if (!chain || !selection) return;
    const consent = consentEventFor({ slot: 'main', eventId: chain.eventId, now: now() }, selection);
    if (consent) emit('player:facebook-consent-required', consent);
  }, [chain, selection, now]);

  const lastErrorReport = useRef(new Map<string, number>());

  /** Звіт власнику про помилку джерела (AC-41): fire-and-forget, ≤1 на 30 с на джерело. */
  const reportError = useCallback(
    (code: number) => {
      const { chain: c, selection: sel } = live.current;
      if (!c || !sel || sel.kind !== 'source') return;
      const t = Date.now(); // стіна, не годинник сайту: машина часу не скидає ліміт
      if (!shouldReport(code, sel.source.id, t, lastErrorReport.current)) return;
      lastErrorReport.current.set(sel.source.id, t);
      void getService('live')
        .reportSourceError({ eventId: c.eventId, sourceId: sel.source.id, code: code as SourceErrorCode })
        .catch(() => undefined);
    },
    [],
  );

  const handleBreak = useCallback(
    (cause: ChainCause) => {
      const { chain: c, failed: f, facebookConsent: fbc, selection: sel } = live.current;
      if (!c || !sel || sel.kind !== 'source') return;
      const t = advanceChain(
        { slot: 'main', eventId: c.eventId, sources: c.sources, failed: f, facebookConsent: fbc, now: now() },
        { currentSourceId: sel.source.id, cause },
      );
      if (t.type === 'config-error') {
        console.error(
          '[player] YouTube помилка 153: немає Referer. Перевір Referrer-Policy (strict-origin-when-cross-origin у public/_headers). Джерело не перемикаємо.',
        );
        return;
      }
      if (t.type === 'ignored') return;
      setFailed(t.failed);
      setLastSwitch(t.switched);
      emit('player:source-switched', t.switched);
      // consentRequired емітує ефект перерахунку вибору вище.
    },
    [now],
  );

  const videoId = selection?.kind === 'source' && selection.source.platform === 'youtube' ? (selection.source.videoId ?? null) : null;
  // Facebook зі згодою — iframe у самому слоті (`PlayerSlot`), хост YouTube тоді схований і на паузі.
  const facebookUrl =
    FULL_SITE_BUILD && !facebookPaused && selection?.kind === 'source' && selection.source.platform === 'facebook' ? selection.source.url : null;

  // Святковий стан: відео задано, а за 12 с ні PLAYING, ні BUFFERING і без помилки — джерело недоступне (`lib/player/stall`).
  // Сторож живе в ref і створюється в ефекті (до ефекту плеєра нижче); обробники IFrame API беруть його звідти.
  const stallRef = useRef<StallWatch | null>(null);
  useEffect(() => {
    const w = createStallWatch(() => handleBreak({ type: 'not-live' }), { canFail: () => slotsRef.current.has('main') });
    stallRef.current = w;
    return () => {
      w.clear();
      if (stallRef.current === w) stallRef.current = null;
    };
  }, [handleBreak]);
  const stall = useMemo<StallWatch>(
    () => ({ arm: () => stallRef.current?.arm(), clear: () => stallRef.current?.clear(), buffering: () => stallRef.current?.buffering(), paused: () => stallRef.current?.paused() }),
    [],
  );

  // Створення одного плеєра й зміна відео через loadVideoById.
  useEffect(() => {
    if (!hostElement) return;
    const handle = handleRef.current;
    if (!videoId) {
      stall.clear();
      handle?.pause();
      if (handle) setStatus('paused');
      return;
    }
    if (handle) {
      handle.load(videoId);
      handle.play();
      if (FULL_SITE_BUILD) stall.arm();
      return;
    }
    if (creatingRef.current) return;
    creatingRef.current = true;
    setStatus('loading');
    const mount = document.createElement('div');
    hostElement.appendChild(mount);
    createYouTubePlayer(mount, {
      videoId,
      handlers: {
        onReady: () => {
          const h = handleRef.current;
          if (!h) return;
          // Новий плеєр зі звуком лише якщо людина вже вмикала звук у цьому сеансі; блокування → без звуку.
          if (readSoundFlag() && soundAllowed.current) {
            h.unMute();
            setMuted(h.isMuted());
          }
        },
        onStateChange: (state) => {
          // Заграло там, де плеєра немає (нове відео ефіру, перший запуск на сторінці без слоту) — одразу пауза.
          if (state === YTState.PLAYING && !slotsRef.current.has('main')) {
            handleRef.current?.pause();
            pausedForNoSlot.current = true;
            return;
          }
          // Поки плеєр створювався, на місце відео стала сцена чи Facebook — схований YouTube не грає.
          if (FULL_SITE_BUILD && state === YTState.PLAYING && !youtubeSelected(live.current.selection)) {
            handleRef.current?.pause();
            return;
          }
          if (state === YTState.PLAYING || state === YTState.ENDED) stall.clear();
          else if (state === YTState.BUFFERING) stall.buffering();
          else if (state === YTState.PAUSED) stall.paused();
          if (state === YTState.PLAYING) setStatus('playing');
          else if (state === YTState.PAUSED) setStatus('paused');
          else if (state === YTState.ENDED) handleBreak({ type: 'ended' });
        },
        onError: (code) => {
          stall.clear();
          reportError(code);
          handleBreak({ type: 'error', code });
        },
        onAutoplayBlocked: () => {
          const h = handleRef.current;
          if (h && !h.isMuted()) {
            h.mute();
            setMuted(true);
            h.play();
            return;
          }
          // Не провал: людина натисне «грати» сама (кнопка YouTube у видимому плеєрі).
          stall.clear();
          setStatus('autoplay-blocked');
        },
      },
    })
      .then((h) => {
        handleRef.current = h;
        // Поки вантажився API, ланцюжок міг змінитись.
        const sel = live.current.selection;
        const wanted = sel?.kind === 'source' ? sel.source.videoId : undefined;
        if (wanted) h.load(wanted);
        if (FULL_SITE_BUILD && wanted) stall.arm();
      })
      .catch((err: unknown) => {
        console.error('[player]', err);
        setStatus('idle');
        // API YouTube не завантажився (ні копія, ні оригінал) — як сторож зависання: наступне джерело або сцена.
        // Відмова API запам’ятована, тож решта YouTube-джерел ланцюжка відпадає одразу, без нового очікування.
        creatingRef.current = false;
        if (FULL_SITE_BUILD) handleBreak({ type: 'not-live' });
      })
      .finally(() => {
        creatingRef.current = false;
      });
  }, [hostElement, videoId, handleBreak, reportError, stall]);

  // Сторінка без плеєра (графік, паспорт, рейтинг, кабінет, «Підтримати», «Країни й міста»): слоту `main` немає, хост
  // схований — але iframe жив і грав зі звуком (правка власника 2026-11-10). Без слоту — пауза; слот повернувся
  // (перехід на сторінку з плеєром) — відтворення далі, лише якщо паузу поставили саме ми. Відкладено на кадр:
  // при переході зі сторінки на сторінку з плеєром старий слот іде, новий приходить у тому самому оновленні.
  useEffect(() => {
    const h = handleRef.current;
    if (slotElement) {
      if (pausedForNoSlot.current && h && videoId) h.play();
      pausedForNoSlot.current = false;
      return;
    }
    if (!h) return;
    const timer = setTimeout(() => {
      const cur = handleRef.current;
      if (!cur) return;
      cur.pause();
      pausedForNoSlot.current = true;
    }, 0);
    return () => clearTimeout(timer);
  }, [slotElement, videoId]);

  // Розмонтування всього макета — єдине місце, де плеєр знищується.
  useEffect(
    () => () => {
      if (destroyTimer.current) clearTimeout(destroyTimer.current);
      handleRef.current?.destroy();
      handleRef.current = null;
    },
    [],
  );

  const setChainNow = useCallback((input: PlayerChainInput | null) => {
      const prev = chainRef.current;
      if (!input) {
        if (prev) {
          chainRef.current = null;
          setChainState(null);
        }
        return;
      }
      if (
        prev &&
        prev.eventId === input.eventId &&
        prev.preferredSourceId === input.preferredSourceId &&
        !!prev.waitForPreferred === !!input.waitForPreferred &&
        !!prev.explicit === !!input.explicit &&
        !!prev.scene === !!input.scene &&
        sameSources(prev.sources, input.sources)
      )
        return;
      if (!prev || prev.eventId !== input.eventId) {
        setFailed([]);
        setLastSwitch(null);
      } else if (input.preferredSourceId && input.preferredSourceId !== prev.preferredSourceId) {
        // Людина сама обрала джерело: даємо йому ще одну спробу й прибираємо повідомлення про автоперемикання.
        const id = input.preferredSourceId;
        setFailed((f) => (f.includes(id) ? f.filter((x) => x !== id) : f));
        setLastSwitch(null);
      }
      if (prev && prev.eventId === input.eventId) setFailed((f) => retryStarted(f, prev.sources, input.sources));
      chainRef.current = input;
      setChainState(input);
  }, []);

  // На місці відео сцена чи Facebook — схований плеєр не грає.
  const onScreen = useCallback(() => live.current.selection?.kind !== 'countdown-scene' && !facebookSelected(live.current.selection), []);

  const actions = useMemo<PlayerActions>(
    () => ({
      setChain(input) {
        setChainNow(input);
      },
      setFacebookConsent(granted) {
        setFacebookConsentState(granted);
      },
      unmute() {
        const h = handleRef.current;
        // Звуком Facebook керує сам Facebook: нічого не вмикаємо й не вдаємо, що ввімкнули.
        if (!h || facebookSelected(live.current.selection)) return;
        h.unMute();
        if (onScreen()) h.play();
        setMuted(false);
        setUnmutedHere(true);
        writeSoundFlag();
      },
      mute() {
        handleRef.current?.mute();
        setMuted(true);
      },
      allowSound(allowed) {
        soundAllowed.current = allowed;
      },
      play() {
        setFacebookPaused(false);
        if (onScreen()) handleRef.current?.play();
      },
      pause() {
        setFacebookPaused(true);
        handleRef.current?.pause();
      },
      isMuted() {
        return facebookSelected(live.current.selection) || (handleRef.current?.isMuted() ?? true);
      },
      isAudible() {
        return !facebookSelected(live.current.selection) && (handleRef.current?.isAudible() ?? false);
      },
    }),
    [setChainNow, onScreen],
  );

  const registerSlot = useCallback((id: PlayerSlotId, el: HTMLElement) => {
    slotsRef.current.set(id, el);
    if (id === 'main') setFacebookPaused(false); // нова сторінка: пауза згорнутого вікна кімнати її не стосується
    // Хост сидить над слотом `main` (кімната — та сама позиція іншим місцем, US3).
    setSlotElement(slotsRef.current.get('main') ?? null);
    return () => {
      if (slotsRef.current.get(id) === el) slotsRef.current.delete(id);
      setSlotElement(slotsRef.current.get('main') ?? null);
    };
  }, []);

  const attachHost = useCallback((host: HTMLElement) => {
    if (destroyTimer.current) {
      clearTimeout(destroyTimer.current);
      destroyTimer.current = null;
    }
    setHostElement(host);
    return () => {
      // Strict Mode викликає cleanup і одразу знову effect: відкладаємо, щоб не перестворювати iframe.
      destroyTimer.current = setTimeout(() => {
        destroyTimer.current = null;
        handleRef.current?.destroy();
        handleRef.current = null;
        setHostElement(null);
      }, 0);
    };
  }, []);

  const internals = useMemo<PlayerInternals>(
    () => ({ slotElement, registerSlot, attachHost }),
    [slotElement, registerSlot, attachHost],
  );

  const state = useMemo<PlayerState>(
    () => ({ eventId: chain?.eventId ?? null, selection, videoId, facebookUrl, status, muted, soundEnabledInSession, lastSwitch, scene: !!chain?.scene, explicit: !!chain?.explicit, heldSourceId }),
    [chain, selection, videoId, facebookUrl, status, muted, soundEnabledInSession, lastSwitch, heldSourceId],
  );

  const stateStore = useValueStore(state);
  const internalsStore = useValueStore(internals);

  return (
    <ActionsContext.Provider value={actions}>
      <InternalsContext.Provider value={internalsStore}>
        <StateContext.Provider value={stateStore}>{children}</StateContext.Provider>
      </InternalsContext.Provider>
    </ActionsContext.Provider>
  );
}

function need<T>(v: T | null, name: string): T {
  if (!v) throw new Error(`${name}: потрібен <PlayerProvider> (app/(live)/layout.tsx)`);
  return v;
}

export function usePlayer(): PlayerState {
  return need(useStoreValue(useContext(StateContext)), 'usePlayer');
}

export function usePlayerActions(): PlayerActions {
  return need(useContext(ActionsContext), 'usePlayerActions');
}

/** Лише для PlayerSlot і PlayerHost. */
export function usePlayerInternals(): PlayerInternals {
  return need(useStoreValue(useContext(InternalsContext)), 'usePlayerInternals');
}

/** Без провайдера — `null` (історії Storybook, сторінки поза `(live)`): слот показує лише fallback. */
export function useOptionalPlayer(): PlayerState | null {
  return useStoreValue(useContext(StateContext));
}

export function useOptionalPlayerInternals(): PlayerInternals | null {
  return useStoreValue(useContext(InternalsContext));
}

/** Без провайдера — `null` (історії Storybook): кнопки плеєра нічого не роблять. */
export function useOptionalPlayerActions(): PlayerActions | null {
  return useContext(ActionsContext);
}
