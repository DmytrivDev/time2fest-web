'use client';

/**
 * C1. PlayerBlock — блок плеєра: режим `broadcast` (головна, ефір) і `remote` (сторінка країни, пульт).
 *
 * `remote`: сторінка сама не переходить за ефіром (FR-024) — плеєр показує те, що обрала людина (ланцюжок задає сторінка);
 * після півночі відео лишається, у підписі «Запис» і «північ була 40 хв тому», рядок 3 — `met-and-next`;
 * «Подивитися північ ще раз» — лише коли джерело дає повтор (`source.replay`); у рядку дій «Обрати трансляцію» (як на головній).
 *
 * Частини: `VideoArea` (= `PlayerSlot`: хост плеєра з макета сідає над ним; на місці відео — сцена відліку,
 * картка Facebook чи скелетон, ніколи не поверх) · `Caption` (3 рядки за фазою `captionPhase`) · `ActionRow` ·
 * `StatusSlot` («Перемкнули на іншу трансляцію з цього місця») · `ScheduleHint` (FR-014).
 * `InFlowSlot` ставить сторінка одразу після блоку.
 *
 * Повертає фрагмент: слот плеєра має бути прямою дитиною `<main>`, інакше `position: sticky` на телефоні
 * (плеєр закріплений угорі) обмежиться висотою блоку.
 *
 * Дані ефіру — з `useBroadcast()` (`BroadcastController` у макеті); стан відео — з `PlayerProvider`.
 * Без провайдерів (історії) область відео задається пропом `videoArea`.
 *
 * Головне святкування (рішення власника 2026-11-13): поки не почалось — заглушка «Трансляція очікується» (час і відлік —
 * лише коли початок відомий) з кнопкою «Дивитися, що вже йде ↓» (`onWatchLive`), якщо в поясі щось іде наживо. Назва під
 * плеєром — завжди тієї трансляції, що грає (чи на яку чекає заглушка), з її прапором. Людина сама обрала іншу трансляцію
 * поясу, а головне почалось — у тому самому рядку, що й підказка про штамп, «Головне святкування почалось · Перемкнути»
 * (`mainLive`): без нового рядка, висота рядка та сама.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useId, type ReactNode } from 'react';
import { useShareStream } from '@/components/live/useShareStream';
import { ActionRow, type CountdownModeControl, type RemoteStreams } from '@/components/live/ActionRow';
import { Caption, eventTitle } from '@/components/live/Caption';
import home from '@/components/live/home.module.css';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { Link } from '@/components/primitives/Link';
import { Skeleton } from '@/components/primitives/Skeleton';
import { BlockSkeletonTitle } from './BlockSkeleton';
import { StatusMessage } from '@/components/primitives/StatusMessage';
import { useHasStamp } from '@/lib/api/hooks/passport';
import { useStreamChain, useStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { usePatchedData } from '@/lib/api/hooks/site';
import type { ScheduledEvent, StreamSource } from '@/lib/data/types';
import type { CaptionPhase } from '@time2fest/rules/time';
import type { AirView } from '@/lib/engine/currentAirEvent';
import { countryHref } from '@/lib/live/countryHref';
import type { AirPlace } from '@/lib/player/BroadcastController';
import { useOptionalPlayer, useOptionalPlayerActions } from '@/lib/player/PlayerProvider';
import { stampHintActive } from '@/lib/stamp/stampCelebration';
import { useGuestStore } from '@/stores/guest';
import { useCoralWindowOpen } from '@/lib/overlay/coral';
import { useAnnounce } from '@/components/primitives/a11y/LiveAnnouncer';
import { disableSceneSound, enableSceneSound, useSceneSound } from '@/lib/scene/sceneAudio';
import { endSceneMusic } from '@/lib/scene/sceneMusic';
import { CountdownScene } from './CountdownScene';
import type { SceneSoundControl } from './SceneMidnight';
import { eventKitScene, kitArt, kitSceneProps } from './KitArt';
import { VideoLoading } from './VideoLoading';
import { FacebookConsentCard } from './FacebookConsentCard';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { useNow } from '@/lib/time/TimeProvider';
import { farAhead, sceneStatusOf, WAITING_SCREEN_MS } from '@/lib/player/sceneAhead';
import { LiveNow, type LiveNowProps } from './LiveNow';
import { PlayerSlot } from './PlayerSlot';
import { AirStrip, type AirHint } from '@/components/live/AirStrip';
import { AIR_HINT_FROM_MS } from '@/lib/live/airHint';
import { ownCityOf, streamTitleOf } from '@/lib/live/streamTitle';

export type VideoAreaKind = 'video' | 'facebook' | 'loading' | 'countdown-scene' | 'expected-scene' | 'facebook-consent' | 'waiting';

export interface ScheduleHintData {
  /** Місто з графіка гостя (називний відмінок). */
  place: string;
  href: string;
}

export interface PlayerBlockProps {
  mode: 'broadcast' | 'remote';
  /** Сторінка країни до старту трансляцій (повна збірка): ряд дій сторінки — `CountryActions`, як на time2fest.com; свій ряд не малюємо. */
  hideActions?: boolean;
  /** Час відомий (після синхронізації); до того — скелетони. */
  ready: boolean;
  phase: CaptionPhase | null;
  current: AirPlace | null;
  next: AirPlace | null;
  /** Що каже ефір про подію (`currentAirEvent().view`): потрібне, коли ланцюжок вичерпано. */
  airView?: AirView;
  onStayHere?: () => void;
  scheduleHint?: ScheduleHintData | null;
  /** Перевизначення області відео (історії, тести без `PlayerProvider`). */
  videoArea?: VideoAreaKind;
  /** «Перемкнули на іншу трансляцію з цього місця» (історії); у застосунку — з `PlayerProvider.lastSwitch`. */
  switched?: boolean;
  /** Часовий пояс глядача (історії, тести). */
  timeZone?: string;
  /** id заголовка блоку (фокус повертається сюди після закриття вікон). */
  titleId?: string;
  /** Пульт: назва вибраної трансляції в рядку 2 («Париж · Ейфелева вежа»). */
  title?: string;
  /** Пульт, телефон: назви обох режимів «Відео | Відлік» - рядок назви тримає місце під найдовшу (`Caption`). */
  titleReserve?: readonly string[];
  /** Головна, десктоп: «Новий рік у Франції» за країною трансляції; `undefined` - немає форми, лишається рік. */
  yearIn?: (iso: string) => string | undefined;
  /** Пульт: трансляції країни й поясу для «Обрати трансляцію». */
  streams?: RemoteStreams;
  /** Календарик у «Обрати трансляцію» — «Додати в графік». */
  onToggleSchedule?: (eventId: string) => void;
  /** Пульт: перемикач «Відео | Відлік» (без нього перемикача немає — країна без трансляцій). */
  countdownMode?: CountdownModeControl;
  /** Пульт: «Подивитися північ ще раз». */
  onWatchAgain?: () => void;
  /** «Зараз дивляться люди з N країн» у рядку 1 підпису (від 768 px). */
  watchers?: number;
  /**
   * Сторінка нараховує штамп за подію плеєра (ефір, сторінка країни): останні 60 с до півночі — підказка «Будь тут
   * опівночі — отримаєш штамп: …» (дошки `Desk-Stamp-Header` / `Phone-Stamp-Header`, 2026-11-12), якщо штампа ще немає.
   */
  stampHint?: boolean;
  /** Праворуч від таймера (від 768 px): «Показати чат», коли чат сховано (`Desk-Cookies-Wide`). */
  captionAside?: ReactNode;
  /** Телефон, вкладка «Чат» (`Phone-Chat`): підпис одним рядком зі звуком, без рядка дій. */
  bar?: boolean;
  /**
   * Телефон, головна (`Phone-Chat-Dock`): під закріпленим плеєром — липкий рядок «Лондон · до півночі 00:22:15 · Наживо»
   * зі звуком, далі `belowBar`, далі блок назви без таймера й без кнопки звуку.
   */
  dock?: boolean;
  /**
   * Телефон (`dock`): смуга одразу під липким рядком часу. Тут жила смуга «Перший ряд» (прибрано 2026-11-12); сюди ж
   * стане смуга тостів (`TOAST-STRIP-SLOT`). Поки сторінки нічого не передають.
   */
  belowBar?: ReactNode;
  /** Заглушка головного святкування: «Дивитися, що вже йде ↓» — у поясі зараз щось іде наживо (2026-11-13). */
  onWatchLive?: () => void;
  /** «Головне святкування почалось · Перемкнути» (2026-11-13): місто головного святкування й перемикання на нього. */
  mainLive?: { place: string; onSwitch(): void } | null;
  /** Головна: смуга «Наступна північ · Перейти», поки людина дивиться обране нею місце (2026-12-30, `components/live/AirStrip`). */
  airHint?: AirHint | null;
  /** Сторінка країни: «Уже наживо» — трансляції країни, що йдуть, поки на екрані сцена (2026-12-28). */
  liveNow?: LiveNowProps | null;
  /** Рядки під назвою місця в сцені відліку (SPEC-24 AC-14, частина штату в сусідньому поясі). */
  placeNotes?: string[];
  className?: string;
}

/** Від скількох мс до початку трансляції (чи півночі місця) показуємо сцену відліку (святковий стан): `lib/player/sceneAhead`. */
export { WAITING_SCREEN_MS };

function useVideoArea(props: Pick<PlayerBlockProps, 'ready' | 'videoArea' | 'airView'>): {
  kind: VideoAreaKind;
  muted: boolean;
  switched: boolean;
  /** `waiting`: трансляція, на яку чекаємо (назва й початок; `null` — початок невідомий). */
  waiting?: { title: string; startsAt: number | null };
} {
  const player = useOptionalPlayer();
  const chains = useStreamChains();
  const minute = useNow({ granularity: 'minute' });
  if (props.videoArea) return { kind: props.videoArea, muted: player?.muted ?? true, switched: false };
  if (!props.ready || !player || !player.selection) return { kind: 'loading', muted: true, switched: false };
  const sel = player.selection;
  const switched = !!player.lastSwitch && player.lastSwitch.eventId === player.eventId && !player.lastSwitch.exhausted;
  if (sel.kind === 'source' && player.videoId) return { kind: 'video', muted: player.muted, switched };
  if (sel.kind === 'source' && player.facebookUrl) return { kind: 'facebook', muted: true, switched };
  if (sel.kind === 'facebook-consent') return { kind: 'facebook-consent', muted: true, switched };
  if (sel.kind === 'waiting') {
    const src = chains.get(player.eventId ?? '')?.sources.find((s) => s.id === sel.source.id);
    const startsAt = Date.parse(sel.source.startsAt ?? '') || null;
    // Святковий стан (SPEC-22b): за добу й більше до початку — сцена відліку, як на time2fest.com; «Трансляція
    // очікується · Почнеться о …» — лише в останню добу, коли час без дати однозначний.
    if (farAhead(startsAt, minute))
      return { kind: props.airView === 'expected-scene' ? 'expected-scene' : 'countdown-scene', muted: true, switched: false };
    return {
      kind: 'waiting',
      muted: true,
      switched: false,
      waiting: { title: src ? streamTitleOf(src) : '', startsAt },
    };
  }
  return { kind: props.airView === 'expected-scene' ? 'expected-scene' : 'countdown-scene', muted: true, switched: false };
}

function VideoFallback({
  kind,
  current,
  countdownMode = false,
  waiting,
  onWatchLive,
  placeNotes,
  remote = false,
  sound,
  nextMidnightMs,
  aside,
}: {
  kind: VideoAreaKind;
  current: AirPlace | null;
  countdownMode?: boolean;
  waiting?: { title: string; startsAt: number | null };
  onWatchLive?: () => void;
  placeNotes?: string[];
  /** Сторінка країни (пульт): традиції — карткою нижче, не на сцені (повний сайт, як time2fest.com). */
  remote?: boolean;
  /** Кнопка звуку на сцені (сторінка країни). */
  sound?: SceneSoundControl;
  /** Ефір понад 5 хв після півночі: відлік сцени - до наступної півночі. */
  nextMidnightMs?: number;
  /** Поверх сцени праворуч унизу: «Уже наживо». */
  aside?: ReactNode;
}) {
  const setConsent = useGuestStore((s) => s.setConsent);
  const minute = useNow({ granularity: 'minute' });
  const chains = useStreamChains();
  if (kind === 'video' || kind === 'facebook') return null;
  // Сторінка країни (2026-12-23): поки час невідомий (статичний HTML, гідратація) — рамка плеєра: сцена, назва з прапором і
  // заповнювач відліку, а не сірий скелетон; та сама `CountdownScene`, що й після гідратації, тож нічого не перемонтовується.
  // Головна — скелетон: місце ефіру вирішує час, і сцена першого поясу (Кірітіматі) миготіла б щоразу (власник 2026-12-27).
  const frame = FULL_SITE_BUILD && remote && kind === 'loading' ? current : null;
  if (frame?.country) {
    const fz = getData().zonesById.get(frame.event.zoneId);
    return (
      <div data-video-area="loading" className="size-full">
        <CountdownScene
          {...kitSceneProps(eventKitScene(frame.event.id), '100vw', { framed: true })}
          traditions={false}
          country={frame.country}
          cityName={eventTitle(frame.city)}
          midnightMs={frame.event.midnightMs}
          offsetMinutes={fz?.offsetMinutes ?? 0}
          variant="no-stream"
          placeNotes={placeNotes}
          weather={{ iso: frame.event.countryIso, zoneId: frame.event.zoneId, cityId: frame.event.cityId }}
          pending
          {...(sound ? { sound } : {})}
        />
      </div>
    );
  }
  if (kind === 'loading' || !current?.country) {
    return (
      <div data-video-area="loading" className="size-full">
        <Skeleton variant="player" className="size-full" />
      </div>
    );
  }
  if (kind === 'facebook-consent') {
    return (
      <div data-video-area="facebook-consent" className="size-full">
        <FacebookConsentCard onAllow={() => setConsent({ facebookVideo: true })} className="size-full" />
      </div>
    );
  }
  const zone = getData().zonesById.get(current.event.zoneId);
  // Повний сайт (SPEC-22b): сцена набору країни, як на time2fest.com; до першої півночі сезону сцена без трансляції ще й
  // каже «Ближче до святкування тут з’явиться трансляція» (з першої півночі — неправда: «трансляції тут немає»).
  // Рішення 2026-12-22: підпис і рядок - за статусом місця (`broadcastStatus`): `expected` - «трансляції - з 31 грудня» ·
  // «з’явиться»; `tbc` - «уточнюється» · «Якщо трансляція буде…»; `countdown` - «трансляції тут немає» без рядка.
  const kit = kitSceneProps(eventKitScene(current.event.id), '100vw', { framed: true });
  // Токіо (джерело в даних «очікується», `expected-scene`) - так само, як Бразилія: до першої півночі сезону сцена без
  // джерела й «очікується» однакові - підпис за статусом, а не «трансляції тут немає» + «почнеться сама» (2026-12-22).
  // Трансляція вже йде, а її час ще не настав - `held`: «трансляція - ближче до півночі» (`lib/player/sceneAhead`).
  const preStatus = sceneStatusOf(kind, current.event, chains.get(current.event.id), minute, { countdownMode });
  return (
    <div data-video-area={kind} className="size-full">
      <CountdownScene
        {...kit}
        {...(FULL_SITE_BUILD && remote ? { traditions: false } : {})}
        {...(preStatus ? { streamStatus: preStatus } : {})}
        country={current.country}
        cityName={eventTitle(current.city)}
        midnightMs={current.event.midnightMs}
        offsetMinutes={zone?.offsetMinutes ?? 0}
        variant={kind === 'waiting' ? 'waiting' : countdownMode ? 'mode' : kind === 'expected-scene' && !preStatus ? 'expected' : 'no-stream'}
        {...(kind === 'waiting' && waiting ? { waitingFor: waiting, onWatchLive } : {})}
        placeNotes={placeNotes}
        weather={{ iso: current.event.countryIso, zoneId: current.event.zoneId, cityId: current.event.cityId }}
        pending
        music
        {...(sound ? { sound } : {})}
        {...(nextMidnightMs ? { nextMidnightMs } : {})}
        {...(aside ? { aside } : {})}
      />
    </div>
  );
}

/**
 * Сторінка країни (SPEC-22b): сцена набору країни ПІД хостом плеєра (вона ж стоїть до старту) — поки відео вантажиться, коли вбудовування не
 * вдалося чи хост порожній, на місці плеєра сцена, а не чорний прямокутник (дефект 2026-12-22, Бразилія й Австралія).
 */
function SceneUnder({ eventId }: { eventId: string | undefined }) {
  return (
    <div data-video-under="" aria-hidden="true" className="pointer-events-none absolute inset-0">
      {kitArt(eventKitScene(eventId), '100vw')}
    </div>
  );
}

/**
 * Що справді грає в плеєрі (чи на що чекає заглушка): подія й джерело. Підпис під плеєром описує саме це (2026-11-13:
 * після вибору іншої трансляції поясу назва лишалась «Париж · Ейфелева вежа»).
 */
function usePlaying(): { event: ScheduledEvent; source: StreamSource } | null {
  const player = useOptionalPlayer();
  const chains = useStreamChains();
  const data = usePatchedData();
  const sel = player?.selection;
  if (!player?.eventId || !sel || sel.kind === 'countdown-scene') return null;
  const event = data.eventsById.get(player.eventId);
  const source = chains.get(player.eventId)?.sources.find((s) => s.id === sel.source.id);
  return event && source ? { event, source } : null;
}

/** Звук у рядку `Phone-Chat`: ціль 44, видимий квадрат 36, коралова, поки звук вимкнено. */
function BarSound({ muted, available, reason, onUnmute, onMute }: { muted: boolean; available: boolean; reason?: string; onUnmute(): void; onMute(): void }) {
  const t = useTranslations('player');
  const foreignCoral = useCoralWindowOpen();
  const on = available && !muted;
  const variant = !available || on ? 'secondary' : foreignCoral ? 'neutral' : 'coral';
  return (
    <button
      type="button"
      data-variant={variant}
      disabled={!available}
      aria-label={!available ? (reason ?? t('soundUnavailable')) : on ? t('soundIsOn') : t('soundOn')}
      title={available ? undefined : reason}
      data-sound={!available ? 'unavailable' : on ? 'on' : 'off'}
      onClick={() => (on ? onMute() : onUnmute())}
      className={cn('t2f-focus t2f-press rounded-md', home.barSound)}
    >
      <span aria-hidden="true" className={home.barSoundInner}>
        <Icon name={on ? 'speaker' : 'speaker-off'} size={18} strokeWidth={2} />
      </span>
    </button>
  );
}

export function PlayerBlock({
  mode,
  hideActions = false,
  ready,
  phase,
  current,
  next,
  airView,
  onStayHere,
  scheduleHint,
  videoArea,
  switched: switchedProp,
  timeZone,
  titleId: titleIdProp,
  title,
  titleReserve,
  yearIn,
  streams,
  countdownMode,
  onToggleSchedule,
  onWatchAgain,
  watchers,
  stampHint = false,
  captionAside,
  bar = false,
  dock = false,
  belowBar,
  onWatchLive,
  mainLive,
  airHint = null,
  liveNow = null,
  placeNotes,
  className,
}: PlayerBlockProps) {
  const t = useTranslations('player');
  const common = useTranslations('common');
  const autoId = useId();
  const titleId = titleIdProp ?? `${autoId}-title`;
  const actions = useOptionalPlayerActions();
  const area = useVideoArea({ ready, videoArea, airView });
  // «Наживо» — лише коли відео справді грає (святковий стан): не поки вантажиться, не на паузі, не на «грати».
  const playerState = useOptionalPlayer();
  const playerStatus = playerState?.status;
  // Людина обрала сцену відліку в списку — підпис сцени той самий, що в режимі «Відлік».
  const pinnedScene = !!playerState?.scene;
  // Facebook стану не віддає: там «Наживо» — за даними сервера (інакше джерела не було б у плеєрі).
  const videoLive = area.kind === 'facebook' || (area.kind === 'video' && (!FULL_SITE_BUILD || playerStatus === undefined || playerStatus === 'playing'));
  const switched = switchedProp ?? area.switched;
  const chain = useStreamChain(current?.event.id);
  const verified = (area.kind === 'video' || area.kind === 'facebook') && !!chain?.sources.some((s) => s.verified);

  // Ефір (головна): підпис — тієї трансляції, що грає (її місто, прапор і назва), якщо вона тієї самої півночі.
  const playing = usePlaying();
  const playingHere = mode === 'broadcast' && !!playing && !!current && playing.event.midnightMs === current.event.midnightMs;
  const shown = playingHere && playing.event.id !== current?.event.id ? playing.event : null;
  const shownCountry = shown ? getData().countriesByIso.get(shown.countryIso) : undefined;
  // Зсув пояса — для року, що настав опівночі (підпис після півночі: «Новий рік 2027»).
  const offsetOf = (zoneId: string) => getData().zonesById.get(zoneId)?.offsetMinutes;
  const place = current
    ? shown
      ? {
          midnightMs: shown.midnightMs,
          city: getData().citiesById.get(shown.cityId),
          country: shownCountry,
          href: shownCountry ? countryHref(shownCountry, { eventId: shown.id }) : null,
          offsetMinutes: offsetOf(shown.zoneId),
        }
      : { midnightMs: current.event.midnightMs, city: current.city, country: current.country, href: current.href, offsetMinutes: offsetOf(current.event.zoneId) }
    : null;
  const captionTitle = title ?? (playingHere ? streamTitleOf(playing.source) : undefined);
  const nextPlace = next ? { midnightMs: next.event.midnightMs, city: next.city, country: next.country, href: next.href } : null;
  // Без відео (сцена відліку) кнопка звуку керує звуком сцени: куранти й салют опівночі (власник 2026-11-11).
  const sceneSoundOn = useSceneSound();
  const scene = area.kind === 'countdown-scene' || area.kind === 'expected-scene';
  // Повний сайт: на сцені смуги під плеєром немає (вона повторює місто й відлік сцени); демо - як було.
  // Рамка плеєра в статичному HTML (сцена до гідратації) — теж сцена: без смуги, тож після гідратації нічого не зсувається.
  const framed = FULL_SITE_BUILD && mode === 'remote' && area.kind === 'loading' && !!current?.country;
  // Сторінка країни з перемикачем «Відео | Відлік», телефон: смуга часу є в обох режимах - інакше перемикач зсувався б на її
  // висоту (власник 2026-12-27: «перемикання нічого не зсуває»).
  const remote = mode === 'remote';
  const steady = remote && !!countdownMode && !hideActions;
  const sceneNoBar = FULL_SITE_BUILD && (scene || framed) && !steady;
  const onVideo = area.kind === 'video' || area.kind === 'facebook';
  useEffect(() => {
    if (onVideo) endSceneMusic();
  }, [onVideo]);
  const sceneSound = { on: sceneSoundOn, onToggle: sceneSoundOn ? disableSceneSound : enableSceneSound };
  // «Трансляція очікується» - теж наша сцена: музика грає, кнопка нею керує (2026-12-31). Звук відео вимкнули чи ввімкнули -
  // сцена, що стане на його місце, робить так само.
  const sound = scene || area.kind === 'waiting'
    ? { muted: !sceneSoundOn, available: true, onUnmute: enableSceneSound, onMute: disableSceneSound }
    : { muted: area.muted, available: area.kind === 'video', ...(area.kind === 'facebook' ? { reason: t('soundFacebook') } : {}), onUnmute: () => { actions?.unmute(); enableSceneSound(); }, onMute: () => { actions?.mute(); disableSceneSound(); } };
  const barSound = <BarSound {...sound} />;
  // «Поділитися» — іконка в підписі (п. 16): те саме вікно, що в «⋯»; адреса — сторінка країни поточної події.
  const share = useShareStream({ href: current?.href ?? null, place: mode === 'remote' ? (title ?? '') : ((playingHere ? ownCityOf(playing.source) : undefined) ?? current?.city?.name.uk ?? '') });
  // Підказка про штамп — остання хвилина відліку до півночі події плеєра, поки штампа за неї немає.
  const stamped = useHasStamp(current?.event.id);
  const r1 = phase?.row1Right;
  const hintCountry =
    stampHint && current?.country && r1?.kind === 'countdown' && stampHintActive(r1.ms, stamped) ? current.country.name.uk : null;
  // «Головне святкування почалось · Перемкнути»: в останні 60 с до півночі рядок належить підказці про штамп.
  const notice = mainLive && !hintCountry ? mainLive : null;
  const announce = useAnnounce();
  // Читачеві екрана - лише коли ефір ось-ось зустріне Новий рік, а не щойно людина сама щось обрала.
  const airSoon = useNow({ granularity: 'minute' }) >= (airHint?.midnightMs ?? Infinity) - AIR_HINT_FROM_MS;
  const airText = airHint && airSoon ? t('airMeets', { place: airHint.place, many: airHint.many ? 'yes' : 'no' }) : null;
  useEffect(() => {
    if (airText !== null) announce(airText);
  }, [airText, announce]);
  const noticePlace = notice ? notice.place : null;
  useEffect(() => {
    if (noticePlace !== null) announce(t('mainLiveAnnounce', { place: noticePlace }));
  }, [noticePlace, announce, t]);

  return (
    <>
      <PlayerSlot
        id="main"
        under={FULL_SITE_BUILD ? mode === 'remote' ? <SceneUnder eventId={current?.event.id} /> : <VideoLoading /> : undefined}
        fallback={<VideoFallback kind={area.kind} current={current} countdownMode={!!countdownMode?.countdown || pinnedScene} waiting={area.waiting} onWatchLive={onWatchLive} placeNotes={placeNotes} remote={mode === 'remote'} {...(remote ? { sound: sceneSound } : {})} {...(liveNow && !dock ? { aside: <LiveNow {...liveNow} variant="scene" /> } : {})} {...(next && (r1?.kind === 'next-midnight' || r1?.kind === 'handover') ? { nextMidnightMs: next.event.midnightMs } : {})} />}
      />
      {/* Телефон і вузький екран (до 1280 px, `LiveNow.module.css`): «Уже наживо» — рядком під сценою. Стоїть, доки сайт тримає сцену, і в «Відео», і в «Відлік»: перемикач не стрибає. */}
      {liveNow ? <LiveNow {...liveNow} variant={dock ? 'row' : 'narrow'} /> : null}
      {/* Сцена відліку сама показує місто й відлік: смуга під плеєром («Кірітіматі · до півночі 8:20:02») їх лише
          повторювала б (телефон, 2026-12-22; на time2fest.com її на сцені немає). Звук сцени тоді - у ряді дій. */}
      {dock && !sceneNoBar ? (
        <section aria-label={t('barLabel')} data-player-bar="" data-dock-above="" className={home.stickyBar}>
          {place && phase ? (
            <Caption
              phase={phase}
              current={place}
              next={nextPlace}
              live={videoLive}
              timeZone={timeZone}
              mode={mode}
              variant="bar"
              lead={barSound}
              watchers={watchers}
              stampHint={hintCountry}
              notice={notice}
              srRow3={false}
              {...(captionTitle !== undefined ? { title: captionTitle } : {})}
            />
          ) : (
            <div className={home.bar} aria-hidden="true">
              <Skeleton variant="line" className="w-2/3" />
            </div>
          )}
        </section>
      ) : null}
      {dock ? belowBar : null}
      <section
        aria-labelledby={current && phase ? titleId : undefined}
        aria-busy={current && phase ? undefined : true}
        data-player-block={mode}
        data-video-area-kind={area.kind}
        {...(bar ? { 'data-dock-above': '' } : {})}
        className={cn(bar && !dock ? undefined : home.block, className)}
      >
        {current && phase ? (
          <>
            {airHint ? <AirStrip hint={airHint} /> : null}
            <Caption
              phase={phase}
              current={place ?? { midnightMs: current.event.midnightMs, city: current.city, country: current.country, href: current.href }}
              next={next ? { midnightMs: next.event.midnightMs, city: next.city, country: next.country, href: next.href } : null}
              live={videoLive}
              verified={verified}
              timeZone={timeZone}
              titleId={titleId}
              mode={mode}
              watchers={watchers}
              stampHint={hintCountry}
              notice={notice}
              aside={captionAside}
              onShare={bar ? undefined : share}
              shareInTitle={mode === 'remote'}
              titleReserve={titleReserve}
              yearIn={current && yearIn ? yearIn((shown ?? current.event).countryIso) : undefined}
              variant={dock ? 'title' : bar ? 'bar' : 'full'}
              lead={
                bar ? <BarSound {...sound} /> : null
              }
              {...(captionTitle !== undefined ? { title: captionTitle } : {})}
            />
            {bar || hideActions ? null : (
            <ActionRow
              // Телефон, сторінка країни: звук - на сцені (власник 2026-12-27), у трансляції - в рядку часу; тут він то з'являвся,
              // то зникав, і перемикач стрибав. Головна - як була.
              hideSound={dock && (remote || !sceneNoBar)}
              mode={mode}
              button={phase.button}
              streams={streams}
              countdownMode={countdownMode}
              onToggleSchedule={onToggleSchedule}
              sharePlace={title}
              onWatchAgain={onWatchAgain}
              href={current.href}
              onStayHere={onStayHere}
              sound={sound}
            />
            )}
          </>
        ) : dock ? (
          // Скелетон тієї ж висоти, що й справжній рядок назви з рядом дій (`BlockSkeleton.tsx`): нічого під ним не стрибає.
          <BlockSkeletonTitle actions={!bar && !hideActions} />
        ) : (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <Skeleton variant="line" className="w-1/3" />
            <Skeleton variant="line" className="w-2/3" />
            <Skeleton variant="line" className="w-1/2" />
          </div>
        )}
        {switched ? <StatusMessage kind="info">{t('switchedSource')}</StatusMessage> : null}
        {scheduleHint ? (
          <p data-schedule-hint="" className="flex flex-wrap items-center gap-x-2 text-body text-text-secondary">
            <span>{t('scheduleHint', { place: scheduleHint.place })}</span>
            <Link variant="chevron" href={scheduleHint.href}>
              {common('goTo')}
            </Link>
          </p>
        ) : null}
      </section>
    </>
  );
}
