'use client';

/**
 * Головна, ефір (S-HOME-LIVE, ІНВ 4.3; T081) — за макетами `Main`, `Desk-Home-Handover`, `Desk-Moment`, `Desk-Rate`,
 * `Desk-Cookies-Design` і телефонними `Phone-Home-Live`, `Phone-Home-Handover`, `Phone-Moment`,
 * `Phone-Rate`, `Phone-Cookies`, `Phone-Chat`, `Phone-Map-Card`.
 *
 * Десктоп: основна колонка — PlayerBlock (плеєр, підпис, рядок дій) · InFlowSlot (штамп, оцінка) · «Зараз і далі» + «Прогрес свята»; права колонка макета — чат «Світ»
 * (sticky); мапа поясів — на всю ширину під обома колонками (портал у `#page-wide`). Під відео при прокрутці нічого не плаває.
 * Телефон (зверху вниз): PlayerBlock (плеєр закріплений угорі) · InFlowSlot · вміст сторінки, що прокручується:
 * «Дивляться люди з N країн», «Зараз і далі» + прогрес, мапа поясів. Чат «Світ» — вікно
 * внизу (`ChatDock`): згорнуте «Розгорнути чат N нових» або розгорнуте під рядком часу.
 * «Перший ряд» прибрано (рішення власника 2026-11-12); на його місці — смуга тостів (`ToastStrip`): телефон — під липким
 * рядком часу, десктоп — під рядком дій плеєра, над штампом.
 *
 * Дані ефіру лише читаються з `useBroadcast()` (один `BroadcastController` на макет). Сторінка реєструє присутність
 * для штампа (`useStampGrant`), запускає імітатор чату й відкриває вікна моменту (`useMomentWindows`).
 * Чат сховано (FR-053): десктоп — колонки немає, пілюля «Показати чат N» в рядку назви поруч із таймером; на телефоні
 * «сховати» = згорнути вікно.
 *
 * Головне святкування (рішення власника 2026-11-13): поки воно не почалось — заглушка з кнопкою «Дивитися, що вже йде»,
 * якщо в поясі щось іде наживо: відкриває той самий список, що «Обрати трансляцію» (`useStreamPicker`; десктоп — на місці
 * чату, телефон — шторкою), вибір — ручний; у «Зараз і далі» його картка перша («Очікується»), дотик до неї
 * повертає плеєр до ефіру. Людина сама обрала іншу трансляцію поясу, а головне почалось — «Головне святкування почалось ·
 * Перемкнути» в рядку під відео (без автоматичного перемикання).
 */
import { useHydrated } from '@/components/auth/session';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { localeTag } from '@/lib/i18n/localeTag';
import { useTranslations } from 'next-intl';
import { useCallback, useMemo, type ReactNode } from 'react';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { createPortal } from 'react-dom';
import { useChatLookup } from '@/components/chat/hooks/useChatLookup';
import { useLiveChat } from '@/components/chat/hooks/useLiveChat';
import { buildMapModel } from '@/lib/map/model';
import { NowNext } from '@/components/live/NowNext';
import { MomentInflow } from '@/components/live/MomentInflow';
import { StampBlock } from '@/components/stamp/StampBlock';
import { ToastStrip } from '@/components/toast/ToastStrip';
import { TOASTS_ON } from '@/lib/toast/enabled';
import { useMomentWindows } from '@/components/live/useMomentWindows';
import { ZoneMap } from '@/components/map/ZoneMap';
import { useGetPass } from '@/components/pass/PassWindow';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { RoomTray } from '@/components/room/RoomTray';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { WIDE_SLOT_ID } from '@/components/primitives/Panel';
import { useStreamPicker } from '@/components/live/ActionRow';
import { useChatColumn } from '@/components/shell/OverlayManager';
import { OnAirNowLazy } from '@/components/live/OnAirNowLazy';
import { worldArrived, worldArrivedScript } from '@/lib/live/worldArrived';
import { WorldScene } from '@/components/player/WorldScene';
import { PlayerSlot } from '@/components/player/PlayerSlot';
import { NowNextByScreen } from '@/components/live/NowNextByScreen';
import { useLiveData, usePeopleNow, useStreamChains } from '@/lib/api/hooks/live';
import { chainTypesKey } from '@/lib/live/chainTypes';
import { useChatRooms } from '@/lib/api/hooks/chat';
import { getData } from '@/lib/data/load';
import type { Dataset, Ms, RoomId } from '@/lib/data/types';
import { formatClock, formatViewerDate } from '@/lib/i18n/time';
import { viewerCityLabel } from '@/lib/i18n/zoneCity';
import { festProgress, nowNextItems, scheduleNow } from '@/lib/live/homeData';
import { isMainLive, mainLiveLine, mainSourceOf, zoneHasLive } from '@/lib/engine/mainCelebration';
import { isSceneId } from '@/lib/live/sceneId';
import { leadingSource } from '@/lib/live/sourceRank';
import { airAway, pluralPlace } from '@/lib/live/airHint';
import { captionPhase } from '@time2fest/rules/time';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { useBroadcast } from '@/lib/player/BroadcastController';
import { useOptionalPlayer } from '@/lib/player/PlayerProvider';
import { usePresence } from '@/lib/api/hooks/passport';
import { useNow } from '@/lib/time/TimeProvider';
import home from '@/components/live/home.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';
import { FESTIVE_HERO_ON, homeAirStarted, useHeroAtMount } from '@/lib/live/festiveHome';
import { inCountryOf, type SiteData } from '@/lib/prelaunch/site';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import { zoneRepresentative } from '@/lib/prelaunch/zoneRepresentative';
import { OwnerOnline } from './OwnerOnline';
import { FestiveHeroLazy, FestiveSectionsLazy } from './FestiveHomeLazy';

const CHAT_ROOMS = ['world'] as const;
const PLAYER_TITLE_ID = 'player-title';
/** «Зараз і далі» (ціль посилань-пропусків). */
const NOW_NEXT_ID = 'now-next';

export { useChatLookup };

/** Краї «Прогресу свята»: «12:00 · Кірибаті» і «14:00 · 1 січня» за часом глядача. */
function progressEdges(data: Dataset): { startLabel?: string; endLabel?: string } {
  const first = data.zones[0];
  const last = data.zones[data.zones.length - 1];
  if (!first || !last) return {};
  // Обличчя першого поясу — одне джерело (`zoneRepresentative`).
  const firstFace = zoneRepresentative(data, first.id);
  const firstCountry = firstFace ? data.countriesByIso.get(firstFace.countryIso) : undefined;
  let date = '';
  try {
    // Пояс глядача ще невідомий (сайт свята, гідратація) — порожнє місце тієї ж ширини, не дата за UTC.
    date = formatViewerDate(last.midnightMs, { locale: localeTag(SITE_LOCALE) });
  } catch {
    date = '';
  }
  return {
    startLabel: `${formatClock(first.midnightMs)}${firstCountry ? ` · ${firstCountry.name.uk}` : ''}`,
    endLabel: `${formatClock(last.midnightMs)}${date ? ` · ${date}` : ''}`,
  };
}

const NEW_YEAR = Number(SEASON_VALUES.year);

/** Краї «Прогресу свята», поки пояс глядача невідомий: нерозривні пробіли — рядок тієї ж висоти без тексту. */
const EDGES_PENDING = { startLabel: '\u00a0', endLabel: '\u00a0' } as const;

function useNowNextData(now: Ms) {
  const schedule = useSchedule();
  const minute = Math.floor(now / 60_000) * 60_000;
  const data = useLiveData();
  const items = useMemo(() => nowNextItems(data, minute, schedule, FULL_SITE_BUILD ? { scheduled: true, mainCards: true } : { liveOthers: true, mainCards: true }), [data, minute, schedule]);
  // Пояс глядача відомий лише в браузері: статичний HTML збирається в UTC, і «(UTC)» замість «(Kyiv)» давало помилку гідратації #418
  // (2026-12-07). До гідратації — без підпису поясу й країв прогресу.
  const hydrated = useHydrated();
  // Краї — за часом глядача, тож лише після гідратації; до неї (повний сайт) — порожні підписи: рядок країв уже є і має
  // ту саму висоту, тож «Прогрес свята» й усе під ним не з'їжджають на 21 px (2026-12-23). Демо — як було.
  const progress = useMemo(
    () => ({ ...festProgress(data, minute), ...(hydrated ? progressEdges(data) : FULL_SITE_BUILD ? EDGES_PENDING : {}) }),
    [data, minute, hydrated],
  );
  const zoneLabel = hydrated ? viewerCityLabel() : '';
  return { items, progress, zoneLabel };
}

function useMapData() {
  // Повний сайт: трансляції на мапі - зі знайдених джерел (SPEC-21b); демо - з каталогу, як було.
  const chains = useStreamChains();
  const key = FULL_SITE_BUILD ? chainTypesKey(chains) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- перебудова лише за зміною переліку джерел (`key`)
  const mapModel = useMemo(() => buildMapModel(getData(), FULL_SITE_BUILD ? chains : undefined), [key]);
  const people = usePeopleNow();
  return { mapModel, people };
}

/**
 * `festive` — мовні дані time2fest.com (`siteData`): святкова головна повного сайту — під живою частиною блоки головної
 * time2fest.com (`FestiveHome`), жива мапа поясів — на місці їхньої мапи. Демо — без нього, як і було.
 */
export function HomeLive({ festive = null, games = null }: { festive?: SiteData | null; games?: ReactNode } = {}) {
  const t = useTranslations('a11y');
  const tPlayer = useTranslations('player');
  const broadcast = useBroadcast();
  const { ready, phase, current, next, air, stayHere, watching, watch } = broadcast;
  const now = useNow();
  const chatColumn = useChatColumn();
  // Десктоп після півночі: «Новий рік у Франції» - форма «у країні» з наявного словника, немає її - «Новий рік 2027».
  const tCountry = useTranslations('prelaunch.country');
  const yearIn = useCallback(
    (iso: string) => {
      const inCountry = festive ? inCountryOf(festive, iso) : undefined;
      return inCountry ? tCountry('titleIn', { ...SEASON_VALUES, inCountry }) : undefined;
    },
    [festive, tCountry],
  );
  // Планшет-портрет (`Tab-P-New`, 2026-11-10): структура телефона, «Зараз і далі» — сіткою карток.
  const schedule = useSchedule();
  const eventId = current?.event.id ?? null;

  // Присутність для штампа: подія того, що на екрані — обраної вручну трансляції («Обрати трансляцію»), інакше слота ефіру
  // (2026-11-16: обрано Берлін — штамп Берліна, а не Парижа).
  const shownId = watching?.event.id ?? eventId;
  usePresence(shownId ? { source: 'air', eventIds: [shownId] } : null);
  // Кімната «Країна» на головній — країна ефіру, що йде зараз (змінюється разом зі зміною ефіру).
  const airCountry = current?.event.countryIso ? getData().countriesByIso.get(current.event.countryIso) : undefined;
  const chatRooms = useMemo<RoomId[]>(
    () => (airCountry ? ['world', `country:${airCountry.iso}`] : [...CHAT_ROOMS]),
    [airCountry],
  );
  useChatRooms(chatRooms);
  useMomentWindows();
  // Пропозиція пасу (offer:show), «Потрібен пас» для кнопки графіка, стан введення для рушія.
  const passWindows = useOfferWindows();
  const hasPass = useHasPass();
  const getPass = useGetPass();

  // Головне святкування ефіру (2026-11-13): кнопка на заглушці й рядок «почалось · Перемкнути».
  const player = useOptionalPlayer();
  const reduced = useReducedMotion();
  const data = useLiveData();
  // Підказка графіка читає моменти подій — з даними з поправками (AC-53), не з `getData()`.
  const hint = useMemo(() => scheduleNow(data, schedule, current?.event ?? null), [data, schedule, current]);
  const minute = Math.floor(now / 60_000) * 60_000;
  const airMidnight = current?.event.midnightMs ?? null;
  const liveInZone = useMemo(() => (airMidnight !== null && minute > 0 ? zoneHasLive(data, airMidnight, minute) : false), [data, airMidnight, minute]);
  // «Дивитися, що вже йде» — список трансляцій цієї півночі, як «Обрати трансляцію» (рішення власника 2026-11-13).
  const picker = useStreamPicker({ onToggleSchedule: passWindows.requestSchedule });
  const watchLive = picker.open;
  const mainSource = eventId ? mainSourceOf(data.chainsByEventId.get(eventId)) : null;
  const sel = player?.selection;
  const playingEvent = player?.eventId ? data.eventsById.get(player.eventId) : undefined;
  // Обрана сцена відліку (2026-12-25): блок плеєра показує те місце; головна трансляція саме того місця пішла — той самий
  // рядок «почалось · Перемкнути» пропонує її, інакше — головне святкування ефіру.
  const scene = watching && isSceneId(watching.sourceId) ? watching : null;
  const sceneMain = scene ? leadingSource(data.chainsByEventId.get(scene.event.id), now) : null;
  const ownMain = scene && sceneMain && isMainLive(sceneMain, now) ? sceneMain : null;
  // До півночі понад 30 хв ефір сам ще показує сцену — перемикати нема на що.
  const airHeld = sceneAheadOfEvent(eventId, now);
  const mainLive =
    ownMain && !airHeld
      ? true
      : current && mainSource && air?.handoverAt != null && !airHeld
      ? mainLiveLine({
          now,
          main: { eventId: current.event.id, source: mainSource },
          midnightMs: current.event.midnightMs,
          playing: playingEvent && sel && sel.kind !== 'countdown-scene' ? { eventId: playingEvent.id, sourceId: sel.source.id, midnightMs: playingEvent.midnightMs }
            : scene ? { eventId: scene.event.id, sourceId: scene.sourceId!, midnightMs: scene.event.midnightMs } : null,
          manual: !!watching,
          stampHint: false, // рядок підказки про штамп віддає `PlayerBlock` (останні 60 с до півночі)
          handoverAt: air.handoverAt,
        })
      : false;
  const sceneEvent = scene?.event.id;
  const ownMainId = ownMain?.id;
  const backToAir = useCallback(
    () => watch(sceneEvent && ownMainId ? { eventId: sceneEvent, sourceId: ownMainId } : null),
    [watch, sceneEvent, ownMainId],
  );
  const mainPlace = ownMain ? scene?.city?.name.uk : current?.city?.name.uk;
  // Людина чекає на свято, яке ще попереду (обрала Нью-Йорк, а ефір — у Лондоні): підпис, відлік і назва — обраного місця.
  const away = watching && current && watching.event.midnightMs !== current.event.midnightMs ? watching : null;
  const awayPhase = away ? captionPhase(now, away.event, 'broadcast', null) : null;
  const airHint =
    watching && current && watching.event.id !== current.event.id && airAway(current.event.midnightMs, air?.handoverAt ?? null, now)
      ? {
          place: current.city?.name.uk ?? current.country?.name.uk ?? '',
          many: pluralPlace(current.event.cityId),
          flagCode: current.country?.flagCode,
          midnightMs: current.event.midnightMs,
          onSwitch: () => watch(null),
        }
      : null;
  const city = current?.city?.name.uk;
  const { items, progress, zoneLabel } = useNowNextData(now);
  const { mapModel, people } = useMapData();
  const wideSlot = chatColumn && typeof document !== 'undefined' ? document.getElementById(WIDE_SLOT_ID) : null;
  const tChat = useTranslations('chat');
  const chat = useLiveChat({
    chatColumn,
    room: 'world',
    roomLabel: tChat('roomWorld'),
    panel: { country: airCountry ? { iso: airCountry.iso, name: airCountry.name.uk } : undefined, startInWorld: true },
  });
  const zoneMap = (
    // `id` — ціль «Перейти до мапи» і посилання-пропуску.
    <div id="zone-map">
      <ZoneMap {...mapModel} onToggleSchedule={passWindows.requestSchedule} />
    </div>
  );
  // Святкова головна (повний сайт): під живою частиною — блоки time2fest.com, мапа поясів — серед них, на своєму місці.
  const Sections = festive ? FestiveSectionsLazy : null;
  const map = Sections && festive ? <Sections site={festive} map={zoneMap} games={games} /> : zoneMap;
  // Заголовок над плеєром (рішення 2026-12-22): лише до першої трансляції ефіру; вирішується раз на монтуванні (без
  // стрибка під час перегляду). Рядок над заголовком з червоною крапкою - поки ефір справді показує трансляцію.
  const airStarted = ready && homeAirStarted(air, data);
  const heroAtMount = useHeroAtMount(ready, airStarted);
  const FestiveHero = festive && FESTIVE_HERO_ON && heroAtMount ? FestiveHeroLazy : null;
  const airOn = ready && air?.view === 'stream';
  // Остання північ минула (власник 2027-01-01): на місці плеєра «Весь світ у 2027», рядів «Зараз в ефірі» й «Зараз і далі» немає.
  const arrived = ready && worldArrived(now, data);
  const world = arrived && !watching;
  const worldScript = FULL_SITE_BUILD ? <script dangerouslySetInnerHTML={{ __html: worldArrivedScript(getData()) }} /> : null;
  const nowNext = (layout: 'carousel' | 'stack' | 'grid', primary = true) => (
    <NowNext
      items={items}
      pending={FULL_SITE_BUILD && !ready}
      zoneLabel={zoneLabel}
      layout={layout}
      progress={progress}
      mapHref={layout === 'carousel' ? undefined : '/countries/'}
      onToggleSchedule={passWindows.requestSchedule}
      scheduleLocked={!hasPass}
      onScheduleLocked={passWindows.openPassInfoBoard}
      onGetPass={() => getPass()}
      airEventId={eventId}
      homeSchedule={FULL_SITE_BUILD}
      id={primary ? NOW_NEXT_ID : undefined}
      onSelectAir={() => {
        // Картка головного святкування: плеєр — знову ефір (заглушка чи відео), сторінка — вгору до плеєра.
        watch(null);
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      }}
    />
  );
  // «Зараз в ефірі» (власник 2026-12-29): усе, що йде, - над графіком головної; вибір повертає сторінку до плеєра.
  const toPlayer = () => window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  const onAirNow = OnAirNowLazy ? (
    <OnAirNowLazy
      pending={!ready}
      airEventId={eventId}
      scheduleLocked={!hasPass}
      onScheduleLocked={passWindows.openPassInfoBoard}
      onGetPass={() => getPass()}
      onShowAll={(tab) => picker.openAll(tab, toPlayer)}
      onPick={(row) => {
        picker.pick(row);
        toPlayer();
      }}
    />
  ) : null;
  // Штамп (окремий блок) і вікна моменту (оцінка, пропозиції) — одразу під рядком дій плеєра.
  const inflow = <MomentInflow stamp={<StampBlock eventId={eventId} />} label={tPlayer('inFlowLabel')} />;

  return (
    <>
      <h1 className="sr-only">{world ? tPlayer('scene.worldTitle', { year: NEW_YEAR }) : city ? t('pageHeadingLive', { place: city }) : t('pageHeadingLive', { place: 'Time2Fest' })}</h1>
      {/* Заголовок і пас time2fest.com — над блоком плеєра, не поверх нього (перемикач `FESTIVE_HERO_ON`). */}
      {FestiveHero ? <FestiveHero live={airOn} /> : null}
      {worldScript}
      {world ? (
        <>
          <PlayerSlot id="main" fallback={<WorldScene year={NEW_YEAR} sizes="(max-width: 1199px) 100vw, 70vw" />} />
          <OwnerOnline />
          {chat.showButton ? <div className="flex justify-end pt-4">{chat.showButton}</div> : null}
        </>
      ) : (
      <PlayerBlock
        mode="broadcast"
        ready={ready}
        phase={awayPhase ?? phase}
        current={scene ?? away ?? current}
        next={away ? null : next}
        airView={scene ? 'countdown-scene' : air?.view}
        onStayHere={stayHere}
        onToggleSchedule={passWindows.requestSchedule}
        scheduleHint={hint}
        titleId={PLAYER_TITLE_ID}
        watchers={people}
        stampHint
        yearIn={yearIn}
        captionAside={chat.showButton}
        dock={!chatColumn}
        // Смуга тостів (телефон) — під липким рядком часу (дошка `Phone-Toast-New`, 2026-11-12).
        belowBar={TOASTS_ON ? <ToastStrip variant="phone" /> : null}
        onWatchLive={liveInZone ? watchLive : undefined}
        // Смуга вже веде до ефіру; рядок «почалось · Перемкнути» лишається для святкування обраного місця.
        mainLive={mainLive && mainPlace && (ownMain || !airHint) ? { place: mainPlace, onSwitch: backToAir } : null}
        airHint={airHint}
      />
      )}

      {chatColumn ? (
        <div className={cn(home.column, 'pt-4')}>
          {/* Смуга тостів — одразу під рядком дій плеєра, над штампом і пропозиціями (дошка `Desk-Toast-New`). */}
          {TOASTS_ON ? <ToastStrip variant="desk" /> : null}
          {inflow}
          {arrived ? null : (
            <div data-fest-rows="">
              {onAirNow ? <div className="mt-2" style={{ marginBottom: 32 }}>{onAirNow}</div> : null}
              <div className="mt-2">{nowNext('carousel')}</div>
            </div>
          )}
          {chat.column}
          {wideSlot ? createPortal(map, wideSlot) : null}
          <RoomTray />
        </div>
      ) : (
        <>
          <div className={cn("px-4", home.phoneInflow)}>{inflow}</div>
          <div className={home.events}>
            {/* Чесне число (2026-11-12): без даних присутності (робоча збірка) рядка немає. */}
            {people && !world ? (
              <p className={home.watchers}>
                <Icon name="globe" size={14} strokeWidth={2} />
                {tPlayer('peopleNowShort', { count: people })}
              </p>
            ) : null}
            {arrived ? null : (
              <div data-fest-rows="" className="contents">
                {onAirNow}
                <NowNextByScreen render={nowNext} />
              </div>
            )}
            {Sections ? null : map}
          </div>
          {Sections ? map : null}
          {chat.dock}
        </>
      )}
    </>
  );
}
