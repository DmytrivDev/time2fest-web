'use client';

/**
 * TvScreen (S-TV, C22, дошка `TV-Party-New`): склад сторінки `/tv` — ліворуч відео 16:9, «Прогрес свята» і таймлайн
 * (завжди відкритий), праворуч `TvSidebar`. Хедера, футера й чату немає; на відео нічого немає.
 * На телефоні режиму вечірки немає — перехід на інформаційну сторінку сайту `/tv-info/` (`TvPhoneInfo`, рішення 2026-11-06):
 * там шапка, чат і решта сайту, а відео не вантажиться.
 *
 * Дані ефіру — з `useBroadcast()` (один `BroadcastController` у макеті `app/tv/layout.tsx`): «Усе свято» — той самий ефір,
 * що головна; «Мій графік» — ефір бере події графіка (`setPrefer`); обрана з таймлайну чи «Змінити трансляцію» трансляція
 * грає до наступної передачі ефіру (`watch`). Плеєр — один `PlayerHost` макета над `PlayerSlot` цієї сторінки.
 * Сторінка реєструє присутність для штампа (`useStampGrant`, джерело `tv`): штамп з’являється в колонці сам.
 * Керування: стрілки, OK (Enter), «Назад»/Esc — спершу закриває список трансляцій чи картку пасу, потім вихід на головну.
 *
 * Пропорційний масштаб (власник 2026-11-06): екран зверстано під 1920 × 1080 (дошка `TV-Party-New`) і масштабується цілим
 * під будь-яке вікно (`useTvScale`): менший ноутбук чи 4K-телевізор бачать те саме. Зайве місце ширшого екрана дістається
 * правій колонці, вищого — таймлайну (без чорних смуг).
 *
 * Компактний таймлайн (власник 2026-11-06): коли вікно ширше за 16:9 і відео на всю ширину колонки не влазить по висоті
 * (`data-roomy`), картки таймлайну — лише місто й календарик, а відео більше; ліва колонка тоді рівно такої ширини, як
 * відео (`tvLeftWidth`), — відео на рівні із заголовком і фільтром таймлайну, решту ширини бере права колонка. Людина перейшла до таймлайну (`data-tl-active`) —
 * картки повні, відео нижче й вужче, стоїть по центру місця для відео (сіра рамка на всю ширину). Сцена відліку не звужується,
 * лише стає нижчою. На екрані 16:9 відео й повний таймлайн влазять і так — нічого не змінюється.
 *
 * «На весь екран» (власник 2026-11-06): лише відео чи сцена відліку на весь екран — без колонки й таймлайну; повноекранний
 * режим браузера вмикаємо разом (якщо браузер дозволив). «Назад» / Esc — назад до звичайного вигляду.
 */
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { eventTitle } from '@/components/live/Caption';
import { PHONE_QUERY, useMedia } from '@/lib/hooks/useMedia';
import { FacebookConsentCard } from '@/components/player/FacebookConsentCard';
import { PlayerSlot } from '@/components/player/PlayerSlot';
import { cn } from '@/components/primitives/cn';
import { Skeleton } from '@/components/primitives/Skeleton';
import { useLiveData, useStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { isPastStatus } from '@/lib/live/eventCards';
import { ownCityOf } from '@/lib/live/streamTitle';
import { festProgress } from '@/lib/live/homeData';
import { useBroadcast, type AirPlace } from '@/lib/player/BroadcastController';
import { useOptionalPlayer } from '@/lib/player/PlayerProvider';
import { usePresence } from '@/lib/api/hooks/passport';
import { useNow } from '@/lib/time/TimeProvider';
import { quietLabel } from '@/lib/prelaunch/broadcastStatus';
import { farAheadOfEvent, preStartSceneStatus, sceneAheadOfEvent, sceneStatusOf } from '@/lib/player/sceneAhead';
import { tvTimeline, type TvTimelineItem } from '@/lib/tv/tvData';
import { useRemoteKeys } from '@/lib/tv/useRemoteKeys';
import { useTvScale } from '@/lib/tv/useTvScale';
import { TV_MEDIA, tvScaleScript } from '@/lib/tv/tvScale';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { firstFrame, type FirstFrame } from '@/lib/scene/firstFace';
import { useGuestStore } from '@/stores/guest';
import { useTvPrefs } from '@/stores/tv';
import { TvKeyHints } from './TvKeyHints';
import { TvScene } from './TvScene';
import { eventKitScene, kitSceneProps } from '@/components/player/KitArt';
import { TvSidebar, type TvPanel } from './TvSidebar';
import { TvTimeline } from './TvTimeline';
import type { TvCardAction } from './TvTimelineCard';
import styles from './tv.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';

/** Телефон: інформаційна сторінка замість режиму вечірки. `null` — ще невідомо (статичний рендер і гідратація). */
function useIsPhone(): boolean | null {
  return useMedia(PHONE_QUERY, null);
}

export { TV_DESIGN_H, TV_DESIGN_W, tvLeftWidth, tvRoomy, tvScale } from '@/lib/tv/tvScale';

/** `sizes` сцени набору (повний сайт; як у режимі вечірки передстарту). */
const TV_SCENE_SIZES = '(max-width: 768px) 100vw, 70vw';
const TV_SCALE_JS = tvScaleScript();

/** Що стоїть на місці плеєра, поки хост не показує відео; повний сайт — зі сценою набору країни, як time2fest.com. */
export function PlayerFallback({
  ready,
  current,
  view,
  frameFirst = null,
}: {
  ready: boolean;
  current: AirPlace | null;
  view: string | undefined;
  /** Святковий стан: рамка в статичному HTML, поки час невідомий — обличчя першого поясу (`firstFrame`). */
  frameFirst?: FirstFrame | null;
}) {
  const setConsent = useGuestStore((s) => s.setConsent);
  const player = useOptionalPlayer();
  const minute = useNow({ granularity: 'minute' });
  const chains = useStreamChains();
  // Рамка (2026-12-23): сцена першого поясу з назвою, прапором і відліком без цифр — та сама `TvScene`, що й після часу.
  const first = !ready && FULL_SITE_BUILD && frameFirst?.place.country ? frameFirst : null;
  if (first?.place.country) {
    const fz = getData().zonesById.get(first.place.event.zoneId);
    return (
      <TvScene
        country={first.place.country}
        cityName={eventTitle(first.place.city)}
        midnightMs={first.place.event.midnightMs}
        offsetMinutes={fz?.offsetMinutes ?? 0}
        variant="no-stream"
        broadcastOf={{ iso: first.place.event.countryIso, zoneId: first.place.event.zoneId, cityId: first.place.event.cityId }}
        art={kitSceneProps(eventKitScene(first.place.event.id), TV_SCENE_SIZES, { framed: true, first: { before: first.before, media: TV_MEDIA } }).artNode}
      />
    );
  }
  if (!ready || !current?.country) return <Skeleton variant="player" className="size-full" />;
  if (player?.selection?.kind === 'facebook-consent') {
    return <FacebookConsentCard onAllow={() => setConsent({ facebookVideo: true })} className="size-full" />;
  }
  const zone = getData().zonesById.get(current.event.zoneId);
  return (
    <TvScene
      country={current.country}
      cityName={eventTitle(current.city)}
      midnightMs={current.event.midnightMs}
      offsetMinutes={zone?.offsetMinutes ?? 0}
      // До першої півночі «почнеться сама» - неправда за дні до свята (Токіо, 2026-12-22): як сцена без джерела.
      variant={view === 'expected-scene' && !preStartSceneStatus('expected-scene', current.event, minute) ? 'expected' : 'no-stream'}
      held={sceneStatusOf('countdown-scene', current.event, chains.get(current.event.id), minute) === 'held'}
      broadcastOf={{ iso: current.event.countryIso, zoneId: current.event.zoneId, cityId: current.event.cityId }}
      art={kitSceneProps(eventKitScene(current.event.id), TV_SCENE_SIZES, { framed: true }).artNode}
    />
  );
}

export interface TvScreenProps {
  /** Примусово задати стан мережі (історії). */
  online?: boolean;
  /** Почати з «на весь екран» (історії). */
  full?: boolean;
}

export function TvScreen(props: TvScreenProps = {}) {
  const phone = useIsPhone();
  const { suspend } = useBroadcast();
  const router = useRouter();
  // Плеєр на `/tv` стоїть на паузі, поки не відомо, що це не телефон (`BroadcastController`).
  useEffect(() => {
    if (phone !== null) suspend(phone);
    // Машина часу (`?t=`) переходить разом зі сторінкою.
    if (phone) router.replace(`/tv-info/${window.location.search}`);
  }, [phone, suspend, router]);
  // Демо й передстартова збірка — як раніше: екран лише після JS, коли відомо, що це не телефон (HTML і стилі демо не міняються).
  if (!FULL_SITE_BUILD) return phone === false ? <TvParty {...props} /> : null;
  // Святковий стан, статичний HTML (2026-12-23): екран вечірки вже в HTML (сцена першого поясу видно до JS); телефон його не
  // бачить (правило нижче) і після JS іде на `/tv-info/`.
  if (phone === true) return null;
  return (
    <>
      <style>{`@media ${PHONE_QUERY}{[data-tv-stage]{display:none}}`}</style>
      <TvParty {...props} />
    </>
  );
}

/** OK на картці таймлайну: дивитися наживо. До півночі місця доба й більше — плеєр показує сцену, вмикати нічого (2026-12-25). */
export function tvCardAction(it: Pick<TvTimelineItem, 'id' | 'stream' | 'status'>, onAirId: string | null, now: number): TvCardAction {
  return it.stream === 'live' && it.id !== onAirId && !isPastStatus(it.status) && !farAheadOfEvent(it.id, now) ? 'watch' : 'none';
}

function TvParty({ online, full: fullProp = false }: TvScreenProps) {
  const t = useTranslations('tv');
  const tBroadcast = useTranslations('prelaunch.broadcast');
  const router = useRouter();
  const { ready, current, air, watching, watch, setPrefer } = useBroadcast();
  const now = useNow();
  const schedule = useSchedule();
  const hasPass = useHasPass();
  const show = useTvPrefs((s) => s.show);
  const rootRef = useRef<HTMLDivElement>(null);
  useTvScale(rootRef);
  const changeRef = useRef<HTMLButtonElement>(null);
  const [panel, setPanel] = useState<TvPanel>('tabs');
  const [full, setFull] = useState(fullProp);
  const [timelineActive, setTimelineActive] = useState(false);

  const enterFull = useCallback(() => {
    setFull(true);
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);
  const leaveFull = useCallback(() => {
    setFull(false);
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>('[data-action="fullscreen"]')?.focus());
  }, []);
  // Браузер сам вийшов із повного екрана (Esc) — повертаємо звичайний вигляд.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const mineReady = hasPass && schedule.length > 0;
  // «Мій графік»: ефір бере подію слота з графіка (поза графіком — головна трансляція).
  useEffect(() => {
    setPrefer(show === 'mine' && mineReady ? schedule : null);
  }, [show, mineReady, schedule, setPrefer]);

  // Присутність для штампа: подія того, що на екрані — обраної вручну трансляції, інакше слота ефіру
  // (2026-11-09: опівночі Парижа з обраним Лондоном штамп Парижа не нараховується).
  const eventId = current?.event.id ?? null;
  const shownId = watching?.event.id ?? eventId;
  usePresence(shownId ? { source: 'tv', eventIds: [shownId] } : null);

  const exit = useCallback(() => router.push('/'), [router]);
  const back = useCallback(() => {
    if (full) {
      leaveFull();
      return true;
    }
    if (panel === 'streams') {
      setPanel('tabs');
      requestAnimationFrame(() => changeRef.current?.focus());
      return true;
    }
    return false;
  }, [full, leaveFull, panel]);
  useRemoteKeys({ rootRef, onExit: exit, onBack: back, ready });

  const data = useLiveData();
  const frameFirst = useMemo(() => (FULL_SITE_BUILD ? firstFrame(data) : null), [data]);
  const minute = Math.floor(now / 60_000) * 60_000;
  // Програма — за тим самим вибором, що й автопілот режиму вечірки (`lib/tv/partyAir`).
  const facebookConsent = useGuestStore((s) => s.consent.facebookVideo);
  const items = useMemo(() => tvTimeline(data, minute, schedule, FULL_SITE_BUILD ? { facebookConsent } : null), [data, minute, schedule, facebookConsent]);
  const fest = useMemo(() => festProgress(data, minute), [data, minute]);
  const onAirId = watching?.event.id ?? eventId;

  // Графік у режимі вечірки лише показується: додають і прибирають на телефоні чи комп’ютері (рішення власника
  // 2026-11-06). OK на картці наживо — дивитися; на решті — нічого.
  const actionFor = useCallback(
    (it: TvTimelineItem): TvCardAction => tvCardAction(it, onAirId, minute),
    [onAirId, minute],
  );
  const onActivate = useCallback(
    (it: TvTimelineItem) => {
      if (actionFor(it) !== 'watch') return;
      watch(it.id === eventId ? null : { eventId: it.id, sourceId: it.liveSourceId });
    },
    [actionFor, watch, eventId],
  );

  const headPlace = watching ?? current;
  const selection = useOptionalPlayer()?.selection;
  const playingId = selection && selection.kind !== 'countdown-scene' ? selection.source.id : watching?.sourceId;
  const city = ownCityOf(data.chainsByEventId.get(headPlace?.event.id ?? '')?.sources.find((x) => x.id === playingId)) ?? headPlace?.city?.name.uk;
  // Обране людиною грає одразу; автопілот вмикає трансляцію за 30 хв до півночі місця.
  const stream = !!watching || (air?.view === 'stream' && !sceneAheadOfEvent(headPlace?.event.id, now));
  const headLabel = !stream && headPlace ? quietLabel(headPlace.event.countryIso, headPlace.event.zoneId, headPlace.event.midnightMs, now) : 'countdown';
  const heading = !city
    ? t('pageHeadingNone')
    : stream
      ? t('pageHeading', { place: city })
      : headLabel !== 'countdown'
        ? t('pageHeadingSceneStatus', { place: city, status: tBroadcast(headLabel) })
        : t('pageHeadingScene', { place: city });

  return (
    <div className={styles.stage} data-tv-stage="">
      <div ref={rootRef} suppressHydrationWarning data-surface="tv" data-full={full ? '' : undefined} data-tl-active={timelineActive ? '' : undefined} data-video={stream ? '' : undefined} className={cn(styles.root)} data-tv-root="">
        <main id="main" tabIndex={-1} className={cn(styles.left, 'outline-none')}>
          <h1 className="sr-only">{heading}</h1>
          <div className={styles.playerArea}>
            <PlayerSlot id="main" className={styles.playerSlot} fallback={<PlayerFallback ready={ready} current={headPlace} view={watching ? undefined : air?.view} frameFirst={frameFirst} />} />
          </div>
          <TvTimeline
            items={items}
            onAirId={onAirId}
            dimOutside={show === 'mine' && mineReady}
            zonesDone={fest.zonesDone}
            zonesTotal={fest.zonesTotal}
            actionFor={actionFor}
            onActivate={onActivate}
            hints={<TvKeyHints />}
            onActiveChange={setTimelineActive}
          />
        </main>
        <TvSidebar online={online} onFullscreen={enterFull} panel={panel} onPanelChange={setPanel} changeRef={changeRef} />
      </div>
      {/* Масштаб вікна ще до JS (статичний HTML): ті самі змінні, що ставить `useTvScale`. */}
      <script dangerouslySetInnerHTML={{ __html: TV_SCALE_JS }} />
    </div>
  );
}
