'use client';

/**
 * Спільне для блоків головної «до свята»: модель даних (`lib/prefest/model`), «сторінка вже в браузері» (час
 * відвідувача відомий лише після гідратації — статичний експорт збирається в UTC) і тост для заглушок.
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Dataset } from '@/lib/data/types';
import { getData } from '@/lib/data/load';
import type { PrefestModel } from '@/lib/prefest/model';
import { cn } from '@/components/primitives/cn';
import type { ExpectedKind } from '@/components/map/mapPrefest';
import type { CountryStory } from '@/lib/prelaunch/site';
import s from './prefest.module.css';
import { CalendarMenuHost } from './CalendarMenuHost';

/** Фото чи відео на місці заглушки (`data/prelaunch/media.json`). */
export interface MediaItem {
  src: string;
  /** Підпис для незрячих: рядок або мовами (`{ "en": …, "uk": … }`). */
  alt?: string | Record<string, string>;
  /** Автор, ліцензія й сторінка джерела — підпис під фото (обов’язковий для Wikimedia). */
  author?: string;
  license?: string;
  sourceUrl?: string;
  /** Для відео: кадр до запуску. */
  poster?: string;
  /** Для відео: тривалість у секундах (обкладинка показує «2:31»). */
  duration?: number;
  /** Точка фокусу фото у % (`object-position`) — картка трансляції й блок розповіді; типово — центр. */
  position?: { x: number; y: number };
  /** Для відео: джерела по черзі (браузер бере перше, яке вміє й під яке підходить `media`); `src` — запасне. */
  sources?: readonly { src: string; type: string; media?: string }[];
  kind?: 'image' | 'video';
}

/** `alt` фото мовою сторінки. */
export function mediaAlt(
  item: MediaItem | undefined,
  locale: string | undefined,
  fallback: string,
): string {
  const alt = item?.alt;
  if (!alt) return fallback;
  return typeof alt === 'string' ? alt : (alt[locale ?? ''] ?? alt.en ?? fallback);
}

/**
 * Сайт (мова — збірка; до свята й на свято). Блоки головної, отримавши `site`, показують правки плану
 * передстартового сайту (розділ 9); без нього (`/before`) — усе як було.
 */
export interface PrefestSite {
  locale: string;
  /** Адреса сторінки мовного дерева за шляхом без мови (`/countries/`). */
  href: (path: string) => string;
  /** Сторінка країни саме в цьому поясі (Аляска, а не Нью-Йорк); є один пояс - основна сторінка. */
  countryAt?: (country: { iso: string; slug: string }, zoneId: string) => string;
  media: Readonly<Record<string, MediaItem>>;
  /** Місто пояса відвідувача мовою сторінки («Київ») або порожньо. */
  zoneCity: (timeZone: string) => string;
  /** Форма «у країні» мовою сторінки, якщо вона є в даних. */
  inCountry: (iso: string) => string | undefined;
  /** Типи очікуваних трансляцій країни в поясі (`content/prelaunch/expected-streams.json`); порожньо — нейтрально. */
  expectedKinds?: (iso: string, zoneId: string) => readonly ExpectedKind[];
  /** Тексти набору для неголовного поясу країни (`ISO@пояс`); немає — тексти країни. */
  zoneStory?: (iso: string, zoneId: string, regionId?: string) => CountryStory | undefined;
  /** Країна й пояс, обрані в кабінеті («Налаштування» → «Країна й часовий пояс»); `null` — пояс пристрою. */
  home?: { iso: string; zoneId: string } | null;
  /**
   * Святкова головна повного сайту (ніч свята): рядки, правдиві лише до свята, сховані (`PrefestFaq`: «31 грудня трансляції
   * будуть…»). Передстартовий сайт — без нього.
   */
  festive?: boolean;
  /** Святкова головна: номер найближчої півночі (0…37) - на ній стоїть «Пройдися святом». До свята - без нього, з першої. */
  nightIndex?: number;
}

interface PrefestContextValue {
  model: PrefestModel;
  toast: (text: string) => void;
  /** Каталог, з якого збудовано модель (у мовному дереві — мовою сторінки). */
  data: Dataset;
  site: PrefestSite | null;
}

const Ctx = createContext<PrefestContextValue | null>(null);

/** Мовне дерево сторінки, якщо компонент усередині `PrefestProvider` мовного дерева; інакше `null` (сайт свята). */
export function usePrefestSite(): PrefestSite | null {
  return useContext(Ctx)?.site ?? null;
}

/** Каталог мовою сторінки (мовне дерево: назви країн і міст з `data/prelaunch/names`); поза `PrefestProvider` — `null`. */
export function usePrefestData(): Dataset | null {
  return useContext(Ctx)?.data ?? null;
}

export function usePrefest(): PrefestContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePrefest: потрібен <PrefestProvider>');
  return v;
}

const noop = () => () => undefined;
/** `true` лише в браузері після гідратації: до того час і пояс відвідувача невідомі — показуємо нейтральну заглушку. */
export function useClientReady(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

export function PrefestProvider({
  model,
  data,
  site = null,
  children,
}: {
  model: PrefestModel;
  data?: Dataset;
  site?: PrefestSite | null;
  children: ReactNode;
}) {
  const [text, setText] = useState('');
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((t: string) => {
    setText(t);
    setOn(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOn(false), 2600);
  }, []);
  // Те саме значення, поки не змінились дані (2026-12-23): новий об'єкт на кожен рендер — це зміна контексту, і React
  // доносив її в ще не гідратовані межі `Suspense` сторінки (повільна мережа), викидаючи їхній серверний HTML.
  const value = useMemo(() => ({ model, toast, data: data ?? getData(), site }), [model, toast, data, site]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <CalendarMenuHost />
      <div className={cn(s.toast, on && s.toastOn)} role="status" aria-live="polite">
        {text}
      </div>
    </Ctx.Provider>
  );
}
