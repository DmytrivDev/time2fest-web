'use client';

/**
 * Режим вечірки передстартового сайту (пакет 3.4, рішення власника 2026-12-02): той самий екран, що `/tv` сайту свята
 * (`components/tv/TvScreen`, дошка `TV-Party-New`), до свята — з його ж частин, але без ефіру: трансляцій до 31 грудня
 * немає, тож без `BroadcastController`, `PlayerHost` і YouTube (у пакет не йдуть — перевірка `scripts/prelaunch/check.mjs`).
 *
 * - Ліворуч — сцена відліку (`TvScene`) першої півночі програми: Кірітіматі; під нею «Свято по поясах» (`TvTimeline`):
 *   прогрес свята 0 з 38 поясів і програма всіх поясів; картки — «Трансляція очікується» за дослідженням
 *   `content/prelaunch/expected-streams.json`, решта — «Лише відлік».
 * - Праворуч — колонка `TvSidebar` без ефіру: логотип, «Про режим» (сторінка `/tv-info/` мовою сторінки), годинник;
 *   «Зараз: Кірибаті · Лише відлік» без «Змінити трансляцію»; привітання режиму (раз), далі вкладки «Як святкувати ·
 *   Рейтинг»; «Що показувати»: «Усе свято» / «Мій графік» (без паса чи з порожнім графіком — картка паса з QR);
 *   «Звук · На весь екран · Вийти» (на головну мови сторінки).
 * - Телефон: режиму вечірки немає — перехід на `/tv-info/` мовою сторінки, як на сайті свята.
 * Масштаб під 1920 × 1080, «На весь екран», пульт (стрілки, OK, «Назад») — як у `TvScreen`.
 */
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { HowToCard } from '@/components/live/HowToCard';
import type { EventCardStream } from '@/components/live/EventCard';
import { usePrefest, usePrefestSite } from '@/components/prefest/PrefestContext';
import { KitScene, kitSceneFor } from './KitScene';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { Logo } from '@/components/primitives/Logo';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/primitives/Tabs';
import { TvControlBar } from '@/components/tv/TvControlBar';
import { TvKeyHints } from '@/components/tv/TvKeyHints';
import { TvNoPass, TvNow, TvShowSwitch, TvWelcome } from '@/components/tv/TvPanels';
import { TvRatingTab } from '@/components/tv/TvRatingTab';
import { TvScene } from '@/components/tv/TvScene';
import { TvTimeline } from '@/components/tv/TvTimeline';
import styles from '@/components/tv/tv.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';
import { useLiveData } from '@/lib/api/hooks/live';
import { formatClock } from '@/lib/i18n/time';
import { festProgress } from '@/lib/live/homeData';
import { PHONE_QUERY, useMedia } from '@/lib/hooks/useMedia';
import type { AirPlace } from '@/lib/player/BroadcastController';
import type { Locale } from '@/i18n/locales';
import { localeHref } from '@/lib/prelaunch/href';
import { useNow } from '@/lib/time/TimeProvider';
import { quietLabel } from '@/lib/prelaunch/broadcastStatus';
import { tvTimeline, type TvTimelineItem } from '@/lib/tv/tvData';
import { tvLeftWidth, tvRoomy, tvScale } from '@/lib/tv/tvScale';
import { withoutRuByRepresentatives } from '@/lib/prelaunch/zoneRepresentative';
import { useRemoteKeys } from '@/lib/tv/useRemoteKeys';
import { useOnline } from '@/lib/tv/useTvEnv';
import { useTvPrefs } from '@/stores/tv';
import '@/app/tv/tv-focus.css';
import type { SiteData } from '@/lib/prelaunch/site';
import { SiteProvider } from './SiteProvider';

/** Масштаб макета 1920 × 1080 під вікно — та сама логіка, що `useTvScale` у `TvScreen`. */
function useTvScale(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const { scale, width, height } = tvScale(window.innerWidth, window.innerHeight);
      el.style.setProperty('--tv-s', String(scale));
      el.style.setProperty('--tv-w', `${width}px`);
      el.style.setProperty('--tv-h', `${height}px`);
      const roomy = tvRoomy(width, height);
      el.toggleAttribute('data-roomy', roomy);
      el.style.setProperty('--tv-cols', roomy ? `${tvLeftWidth(height)}px minmax(0, 1fr)` : '65fr 35fr');
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [ref]);
}

/** Стан картки до свята: очікувана трансляція за дослідженням, інакше — як порахував каталог (без джерел — «Лише відлік»). */
function expectedStream(kinds: readonly string[] | undefined, fallback: EventCardStream): EventCardStream {
  if (!kinds?.length) return fallback;
  if (kinds.some((k) => k === 'celebration' || k === 'tv' || k === 'webcam')) return 'expected';
  if (kinds.includes('address')) return 'possible';
  return 'countdown-only';
}

export function TvPrelaunch() {
  const t = useTranslations('tv');
  const phone = useMedia(PHONE_QUERY, null);
  const router = useRouter();
  const locale = useLocale() as Locale;
  useEffect(() => {
    if (phone) router.replace(`${localeHref(locale, '/tv-info/')}${window.location.search}`);
  }, [phone, router, locale]);
  // Статичний HTML і телефон до переходу: екрана ще немає, заголовок сторінки — один (перевірка збірки).
  if (phone !== false) return <h1 className="sr-only">{t('pageHeadingNone')}</h1>;
  return <TvParty />;
}

function TvParty() {
  const t = useTranslations('tv');
  const tBroadcast = useTranslations('prelaunch.broadcast');
  const th = useTranslations('header');
  const tFlash = useTranslations('states');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const site = usePrefestSite();
  const { model } = usePrefest();
  const now = useNow();
  const clock = useNow({ granularity: 'minute' });
  const schedule = useSchedule();
  const hasPass = useHasPass();
  const show = useTvPrefs((s) => s.show);
  const setShow = useTvPrefs((s) => s.setShow);
  const welcomed = useTvPrefs((s) => s.welcomed);
  const setWelcomed = useTvPrefs((s) => s.setWelcomed);
  const online = useOnline();
  const rootRef = useRef<HTMLDivElement>(null);
  useTvScale(rootRef);
  const [full, setFull] = useState(false);
  const [timelineActive, setTimelineActive] = useState(false);
  const [tab, setTab] = useState('how');
  const home = localeHref(locale, '/');

  const enterFull = useCallback(() => {
    setFull(true);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);
  const leaveFull = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>('[data-action="fullscreen"]')?.focus());
  }, []);
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const exit = useCallback(() => router.push(home), [router, home]);
  const back = useCallback(() => {
    if (!full) return false;
    leaveFull();
    return true;
  }, [full, leaveFull]);
  useRemoteKeys({ rootRef, onExit: exit, onBack: back, ready: true });

  const live = useLiveData();
  // Росія й Білорусь не представляють пояс (правило власника): програма таймлайну — без них, де є інші країни.
  const data = useMemo(() => withoutRuByRepresentatives(live), [live]);
  const minute = Math.floor(now / 60_000) * 60_000;
  const items = useMemo<TvTimelineItem[]>(
    () =>
      tvTimeline(data, minute, schedule).map((it) => {
        const ev = data.eventsById.get(it.id);
        const kinds = ev && site?.expectedKinds ? site.expectedKinds(ev.countryIso, ev.zoneId) : undefined;
        return { ...it, stream: expectedStream(kinds, it.stream) };
      }),
    [data, minute, schedule, site],
  );
  const fest = useMemo(() => festProgress(data, minute), [data, minute]);

  // На екрані — перша північ, що ще попереду (до свята — Кірітіматі).
  const focusItem = items.find((it) => it.midnightMs > now) ?? items[items.length - 1] ?? null;
  const place = useMemo<AirPlace | null>(() => {
    const event = focusItem ? data.eventsById.get(focusItem.id) : undefined;
    if (!event) return null;
    return { event, city: data.citiesById.get(event.cityId), country: data.countriesByIso.get(event.countryIso), href: null };
  }, [focusItem, data]);
  const onAirId = place?.event.id ?? null;
  const city = place?.city?.name.uk ?? place?.country?.name.uk ?? '';
  // «Лише відлік» у заголовку - лише там, де трансляції точно не буде (рішення 2026-12-22).
  const headLabel = place ? quietLabel(place.event.countryIso, place.event.zoneId, place.event.midnightMs, now) : 'countdown';
  const mineReady = hasPass && schedule.length > 0;

  const tabs = (
    <Tabs value={tab} onValueChange={setTab} variant="tv" className={styles.tabs}>
      <TabsList aria-label={t('tabsLabel')}>
        <TabsTrigger value="how">
          <Icon name="party" size={22} />
          {t('howTo')}
        </TabsTrigger>
        <TabsTrigger value="rating">
          <Icon name="star" size={22} />
          {t('rating')}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="how" className={styles.panel} data-tv-panel="how">
        {place?.country && place.country.howTo.traditions.length ? (
          <HowToCard country={place.country.name.uk} traditions={place.country.howTo.traditions.slice(0, 3)} variant="tv" headingLevel="h2" className={styles.how} />
        ) : (
          <p className="text-text-secondary">{t('howToEmpty')}</p>
        )}
      </TabsContent>
      <TabsContent value="rating" className={styles.panel} data-tv-panel="rating">
        <TvRatingTab now={now} />
      </TabsContent>
    </Tabs>
  );

  let content;
  if (!welcomed) content = <TvWelcome onDone={() => setWelcomed(true)} />;
  else if (show === 'mine' && !mineReady) content = <TvNoPass hasPass={hasPass} />;
  else content = tabs;

  return (
    <div className={styles.stage}>
      <div
        ref={rootRef}
        data-surface="tv"
        data-full={full ? '' : undefined}
        data-tl-active={timelineActive ? '' : undefined}
        className={styles.root}
        data-tv-root=""
        data-tv-prelaunch=""
      >
        <main id="main" tabIndex={-1} className={cn(styles.left, 'outline-none')}>
          <h1 className="sr-only">
            {!city
              ? t('pageHeadingNone')
              : headLabel !== 'countdown'
                ? t('pageHeadingSceneStatus', { place: city, status: tBroadcast(headLabel) })
                : t('pageHeadingScene', { place: city })}
          </h1>
          <div className={styles.playerArea}>
            <div className={styles.playerSlot}>
              {place?.country ? (
                <TvScene
                  country={place.country}
                  cityName={city}
                  midnightMs={place.event.midnightMs}
                  offsetMinutes={data.zonesById.get(place.event.zoneId)?.offsetMinutes ?? 0}
                  broadcastOf={{ iso: place.event.countryIso, zoneId: place.event.zoneId }}
                  className="size-full"
                  art={<KitScene scene={kitSceneFor(model, place.event.countryIso, place.event.zoneId)} sizes="(max-width: 768px) 100vw, 70vw" />}
                />
              ) : null}
            </div>
          </div>
          <TvTimeline
            items={items}
            onAirId={onAirId}
            dimOutside={show === 'mine' && mineReady}
            zonesDone={fest.zonesDone}
            zonesTotal={fest.zonesTotal}
            actionFor={() => 'none'}
            onActivate={() => undefined}
            hints={<TvKeyHints />}
            onActiveChange={setTimelineActive}
          />
        </main>
        <aside aria-label={t('sidebarLabel')} data-tv-sidebar="" data-tv-mode="scene" className={styles.sidebar}>
          <div className="flex items-center gap-3">
            <Logo variant="tv" label={th('logoLabel')} />
            <span className="flex-1" />
            <NextLink
              href={localeHref(locale, '/tv-info/')}
              aria-label={t('infoLinkLabel')}
              data-action="tv-info"
              className={cn('t2f-focus t2f-transition', styles.infoChip)}
            >
              <Icon name="info" size={16} />
              {t('infoLink')}
            </NextLink>
            <span className={styles.clock} data-tv-clock="">
              {clock > 0 ? t('clock', { time: formatClock(clock, { locale }) }) : null}
            </span>
          </div>
          <div className={styles.sidebarBody}>
            {place ? <TvNow place={place} stream={false} canChange={false} /> : null}
            <div className={styles.content}>{content}</div>
          </div>
          <div className="flex flex-col gap-3">
            {online ? null : (
              <p role="status" data-tv-offline="" className="text-highlight">
                {tFlash('offline')}
              </p>
            )}
            <TvShowSwitch show={show} onChange={setShow} />
            {show === 'mine' && mineReady ? (
              <p className={styles.note} data-tv-mine-note="">
                {t('mineNote', { count: schedule.length })}
              </p>
            ) : null}
            <TvControlBar muted available={false} onFullscreen={enterFull} exitHref={home} />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** Екран вечірки до свята з даними сторінки; без шапки й підвалу. */
export function TvPrefest({ site }: { site: SiteData }) {
  return (
    <SiteProvider site={site}>
      <div className="bg-background text-text" data-page="S-PL-TV" data-locale={site.locale}>
        <TvPrelaunch />
      </div>
    </SiteProvider>
  );
}
