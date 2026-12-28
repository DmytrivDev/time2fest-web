'use client';

/**
 * React-контекст часу: одне джерело (`TimeSource` або «машина часу») і один спільний
 * секундний годинник на весь сайт. Компоненти читають час лише через `useNow()`.
 */
import { NextIntlClientProvider, useLocale, useMessages } from 'next-intl';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ISO } from '@/lib/data/types';
import { seedDemoOnce } from '@/lib/demo/seed';
import { notifyRecordingResync, setRecordingClock } from '@/lib/player/recordingSync';
import { IS_DEMO_BUILD, IS_TEST_BUILD } from '@/lib/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { holdViewerTimeZoneUtc } from '@/lib/i18n/time';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { createClock, type Clock } from './clock';
import { useApplyDeviceSettings } from './deviceSettings';
import { createAppTimeSource } from './params';
import { machineKit } from './machineLoader';
import { installTestApi } from './testApi';
import type { MachineLike, TimeSourceLike } from './types';

export interface TimeOverride {
  at: ISO | number;
  speed?: number;
  /** Заморожений кадр (= `speed: 0`). */
  frozen?: boolean;
}

export interface TimeProviderProps {
  children: ReactNode;
  /** Для Storybook і тестів: віртуальний час замість серверного. */
  override?: TimeOverride;
  /** Для тестів: готове джерело часу. */
  source?: TimeSourceLike;
}

interface TimeContextValue {
  source: TimeSourceLike;
  machine: MachineLike | null;
  clock: Clock;
  /** Повний сайт: формат годин і обраний пояс з кабінету — нове значення перемальовує все, що показує час. */
  settings?: string;
}

const TimeContext = createContext<TimeContextValue | null>(null);

interface Setup {
  source: TimeSourceLike;
  machine: MachineLike | null;
  activate: () => () => void;
}

function setup(props: Pick<TimeProviderProps, 'override' | 'source'>): Setup {
  if (props.source) {
    const source = props.source;
    return {
      source,
      machine: machineKit && source instanceof machineKit.TimeMachine ? source : null,
      activate: () => {
        source.start?.();
        return () => source.stop?.();
      },
    };
  }
  // Віртуальний час (Storybook, тести) — машиною часу; у робочій збірці її немає (`machineLoader`, AC-58).
  if (props.override && machineKit) {
    const { at, speed, frozen } = props.override;
    const machine = new machineKit.TimeMachine({
      at: typeof at === 'number' ? at : Date.parse(at),
      speed: frozen ? 0 : (speed ?? 1),
    });
    return { source: machine, machine, activate: () => () => undefined };
  }
  // Демо: стартовий стан гостя (5 зустрінутих міст) — до першого ефекту, щоб стежач сповіщень побачив штампи як давні.
  if (IS_DEMO_BUILD && typeof window !== 'undefined') seedDemoOnce();
  return createAppTimeSource();
}

export function TimeProvider({ children, override, source }: TimeProviderProps) {
  const [state] = useState(() => {
    const s = setup({ override, source });
    return { ...s, clock: createClock(s.source) };
  });

  useEffect(() => {
    // Записи свят (демо) грають за цим годинником; стрибок машини часу перемотує їх.
    setRecordingClock(() => state.source.now());
    const offJump = state.machine?.subscribe(notifyRecordingResync);
    const deactivate = state.activate();
    // `window.__t2f` — лише там, де є машина часу (`HAS_TIME_MACHINE`: тестова збірка, крім репетиції, SPEC-07 AC-58).
    // Клас — прямим `process.env`: збирач відсікає гілку, а тести підміняють `@/lib/env` двома константами.
    const hasMachine = IS_TEST_BUILD && process.env.NEXT_PUBLIC_SITE_CLASS !== 'rehearsal';
    const uninstall = hasMachine && state.machine ? installTestApi(state.machine) : undefined;
    return () => {
      offJump?.();
      deactivate();
      uninstall?.();
    };
  }, [state]);

  // Повний сайт (SPEC-22b паритет D): налаштування кабінету (12/24 год, «Країна й часовий пояс») — для всього часу сторінки,
  // як на time2fest.com. Тести й Storybook з власним часом (`override`/`source`) — без них.
  if (FULL_SITE_BUILD && !override && !source) return <DeviceSettingsScope state={state}>{children}</DeviceSettingsScope>;

  return (
    <TimeContext.Provider value={{ source: state.source, machine: state.machine, clock: state.clock }}>
      {children}
    </TimeContext.Provider>
  );
}

function DeviceSettingsScope({ state, children }: { state: TimeContextValue; children: ReactNode }) {
  const settings = useApplyDeviceSettings();
  // Як на time2fest.com (`SiteProvider`): новий формат чи пояс — нові тексти (той самий вміст, інший об’єкт), тож наново
  // малюється все з `useTranslations`, а не лише те, що слухає годинник.
  // Без текстів вище (окремі тести збірки) — лише контекст часу.
  const intl = useIntlOrNull();
  const messages = intl?.messages;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const live = useMemo(() => (messages ? { ...messages } : null), [messages, settings]);
  // Значення контексту — те саме, поки не змінились налаштування (2026-12-23): новий об'єкт на кожен рендер (тут —
  // одразу після гідратації, `useApplyDeviceSettings`) — це зміна контексту, а її React доносить і в ще не гідратовані межі
  // `Suspense` (сторінка, чий шматок JS ще вантажиться): він викидав серверний HTML сторінки й показував скелетон
  // `loading.tsx`, доки не прийде весь JS (Fast 3G: сцена й відлік зникали на ~20 с).
  const value = useMemo(
    () => ({ source: state.source, machine: state.machine, clock: state.clock, settings }),
    [state, settings],
  );
  const time = (
    <TimeContext.Provider value={value}>
      {children}
    </TimeContext.Provider>
  );
  return intl && live ? (
    <NextIntlClientProvider locale={intl.locale} messages={live}>
      {time}
    </NextIntlClientProvider>
  ) : (
    time
  );
}

/** Мова й тексти найближчого `NextIntlClientProvider`, або `null`, якщо його немає (хуки викликаються завжди). */
function useIntlOrNull(): IntlNow | null {
  // Обидва хуки лише читають контекст: є провайдер — є завжди (сторінка), немає — ніколи.
  try {
    return useIntlNow();
  } catch {
    return null;
  }
}

type IntlNow = { locale: string; messages: ReturnType<typeof useMessages> };
function useIntlNow(): IntlNow {
  const locale = useLocale();
  const messages = useMessages();
  return { locale, messages };
}

/** Час для вікна, яке стоїть і на сторінках без `TimeProvider` (сповіщення на іграх, документах, 404): є час вище - той самий. */
export function EnsureTime({ children }: { children: ReactNode }) {
  return useContext(TimeContext) ? children : <TimeProvider>{children}</TimeProvider>;
}

function useTimeContext(): TimeContextValue {
  const ctx = useContext(TimeContext);
  if (!ctx) throw new Error('useNow/useTimeSource: потрібен <TimeProvider>');
  return ctx;
}

const serverSnapshot = () => 0;
const noopSubscribe = () => () => undefined;
const notHydrating = () => false;
const isHydrating = () => true;

export interface UseNowOptions {
  /** 'second' (за замовчуванням) — кожен такт; 'minute' — лише при зміні хвилини (значення округлене вниз до хвилини). */
  granularity?: 'second' | 'minute';
}

/**
 * Серверний час у мс, оновлюється раз на секунду від одного спільного годинника.
 * Під час статичного рендерингу й гідратації повертає `0` (час ще невідомий) —
 * див. `useTimeReady()`.
 */
export function useNow(opts?: UseNowOptions): number {
  const { clock } = useTimeContext();
  const minute = opts?.granularity === 'minute';
  const getSnapshot = minute ? () => Math.floor(clock.getSnapshot() / 60_000) * 60_000 : clock.getSnapshot;
  const now = useSyncExternalStore(clock.subscribe, getSnapshot, serverSnapshot);
  // Статичний HTML збирається в UTC (Vercel), а браузер знає пояс глядача. Next гідратує сегменти сторінки окремо, тож
  // «гідратація ще йде» видно лише в самому компоненті: статичний рендер і гідратація беруть серверний знімок. Тоді час форматується за UTC,
  // як у HTML; одразу після — за поясом глядача (помилка гідратації #418, 2026-12-07).
  const hydrating = useSyncExternalStore(noopSubscribe, notHydrating, isHydrating);
  if (!IS_PRELAUNCH_BUILD) holdViewerTimeZoneUtc(hydrating);
  return now;
}

/**
 * Пояс глядача відомий (гідратацію компонента закінчено). Для компонентів, що пишуть час «за твоїм часом» без `useNow`:
 * під час статичного рендеру й гідратації — заповнювач (сайт свята, `lib/i18n/time`), одразу після — перемальовування з
 * часом глядача, навіть якщо батько не перемальовується. Працює й без `<TimeProvider>`.
 */
export function useViewerZoneKnown(): boolean {
  const hydrating = useSyncExternalStore(noopSubscribe, notHydrating, isHydrating);
  if (!IS_PRELAUNCH_BUILD) holdViewerTimeZoneUtc(hydrating);
  return !hydrating;
}

/** Джерело часу (`now()`, `status`, `ready`, `speed`, `subscribe`). */
export function useTimeSource(): TimeSourceLike {
  return useTimeContext().source;
}

/** Спільний годинник (для планувальників, що працюють поза рендерингом). */
export function useClock(): Clock {
  return useTimeContext().clock;
}

/** «Машина часу» (локальна чи серверна), якщо вона діє (тестова збірка або `override`), інакше `null`. */
export function useTimeMachine(): MachineLike | null {
  return useTimeContext().machine;
}

/** Чи є `<TimeProvider>` вище (службові сторінки й сторінки помилок живуть без годинника сайту). */
export function useHasTime(): boolean {
  return useContext(TimeContext) !== null;
}

/** `true`, коли час відомий: після гідратації й першої синхронізації (або резерву). */
export function useTimeReady(): boolean {
  const { source } = useTimeContext();
  const subscribe = useCallback((l: () => void) => source.subscribe(l), [source]);
  return useSyncExternalStore(subscribe, () => source.ready, () => false);
}
