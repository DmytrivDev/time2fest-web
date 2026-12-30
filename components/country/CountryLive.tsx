'use client';

/**
 * Сторінка країни, пульт (S-COUNTRY, ІНВ 4.3; T092).
 *
 * Повний дизайн — дошки `Desk-Country-Full`, `Phone-Country-Full` (погоджено 2026-11-05):
 * рядок країни (CountryHeader; кілька поясів — вибір поясу) · відео й рядок дій («Обрати трансляцію ›», «Відео | Відлік»,
 * кімната, вечірка, «⋯») · штамп (тут — постійно, без «×») · пропозиція пасу · «Трансляції ·
 * <Країна>» картками з мініатюрами й «+» · до півночі «Ще о … · інші країни поясу» (після — «Зараз і далі») ·
 * «Як святкувати» · «Як <Країна> зустрічає Новий рік» · «Питання й відповіді».
 * Каркас — як на головній (рішення 2026-11-05, `as-built-home-countries-2026-11-05.md`):
 * Телефон (зверху вниз): відео · липкий рядок «місто · відлік» зі звуком · назва й рядок дій
 * («Обрати трансляцію ›», «⋯») · штамп, пропозиції, вікна моменту · CountryHeader (крихти, графік) · «Дивляться люди з N
 * країн» · «Міста й трансляції», «Трансляції в цьому поясі» (після півночі — «Зараз і далі»), «Як святкувати», «Питання й
 * відповіді». Чат «Країна» / «Світ» — закріплене вікно внизу (`ChatDock`).
 * Десктоп: CountryHeader · PlayerBlock (рядок дій: «Обрати трансляцію ›», кімната, вечірка, «⋯») · штамп, пропозиції,
 * вікна моменту · ті самі блоки; права колонка макета — чат (sticky); сховано — «Показати чат» біля таймера.
 * «Перший ряд» прибрано (рішення власника 2026-11-12); на його місці — смуга тостів (`ToastStrip`): телефон — під
 * липким рядком часу, десктоп — під рядком дій плеєра, над штампом.
 *
 * Плеєр: сторінка сама НЕ переходить за ефіром (FR-024). Ланцюжок задається лише двічі: один раз після відкриття
 * (якщо вже грає подія цієї країни — після «Лишитися тут ›» — нічого не чіпаємо, відео не перезапускається) і на дію
 * людини (дотик до рядка трансляції, чип поясу, «Подивитися північ ще раз»). Час ланцюжок не змінює.
 *
 * Головне святкування (рішення власника 2026-11-13): поки не почалось — заглушка (час і відлік лише з відомим початком) з
 * кнопкою «Дивитися, що вже йде», якщо в поясі щось іде наживо: відкриває той самий список, що «Обрати трансляцію ›»
 * сторінки (трансляції країни й поясу, `useStreamPicker`), вибір — ручний. Людина сама обрала іншу трансляцію поясу, а головне почалось — «Головне святкування почалось ·
 * Перемкнути» в рядку під відео, без автоматичного перемикання.
 */
import { useTranslations } from 'next-intl';
import { Suspense, useCallback, useMemo, useState } from 'react';
import { useLiveChat } from '@/components/chat/hooks/useLiveChat';
import { CountryHeader } from '@/components/country/CountryHeader';
import { MomentInflow } from '@/components/live/MomentInflow';
import { StampBlock } from '@/components/stamp/StampBlock';
import { ToastStrip } from '@/components/toast/ToastStrip';
import { TOASTS_ON } from '@/lib/toast/enabled';
import { useMomentWindows } from '@/components/live/useMomentWindows';
import { useGetPass } from '@/components/pass/PassWindow';
import { useOfferWindows } from '@/components/offers/useOfferWindows';
import { PlayerBlock } from '@/components/player/PlayerBlock';
import { RoomTray } from '@/components/room/RoomTray';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { useChatColumn } from '@/components/shell/OverlayManager';
import { useLiveData, usePeopleNow } from '@/lib/api/hooks/live';
import { useChatRooms } from '@/lib/api/hooks/chat';
import type { RoomId } from '@/lib/data/types';
import { eventStatus, stampGrantedAt } from '@time2fest/rules/time';
import { zoneHasLive } from '@/lib/engine/mainCelebration';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { scrollToBlock } from './scrollToBlock';
import { useStreamPicker } from '@/components/live/ActionRow';
import { countryZoneEvents } from '@/lib/schedule/countryZone';
import { useRatingBoard } from '@/lib/api/hooks/rating';
import { usePresence } from '@/lib/api/hooks/passport';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import { quietLabel, type QuietLabel } from '@/lib/prelaunch/broadcastStatus';
import { eventTitle } from '@/components/live/Caption';
import home from '@/components/live/home.module.css';
import gap from '@/components/site/blockGap.module.css';
import styles from '@/components/live/live.module.css';
import h from './countryHeader.module.css';
import { useHasPass, useSchedule } from '@/lib/api/hooks/auth';
import { CountryEvents, NOW_NEXT_ID, STREAMS_ID } from './CountryEvents';
import { pageOption } from './countryHelpers';
import { pageTitleOf, regionOf } from '@/lib/pages/countryPages';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { utcLabel } from '@/lib/map/model';
import { FocusFromUrl } from './FocusFromUrl';
import { useCountryPlayer } from './useCountryPlayer';
import { useCountryStreams } from './useCountryStreams';
import { streamTitleOf } from '@/lib/live/streamTitle';
import { headlineSource } from '@/lib/live/headline';
import { countryHeading, prefestCountryState, type CountryKit } from '@/lib/data/countryKit';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { mainPage } from '@/lib/pages/countryPages';
import { useOptionalPlayer } from '@/lib/player/PlayerProvider';
import { sceneAheadOfEvent } from '@/lib/player/sceneAhead';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import { sceneFile } from '@/lib/prelaunch/kits';
import { eventKitScene, preloadKitScene } from '@/components/player/KitArt';
import { KitScheduleArt } from '@/components/schedule/KitScheduleArt';
import { CountryActionsLazy, CountryPrefestCrumbsLazy, ExpectedCardsLazy } from './CountryPrefestLazy';

const QUIET_HEAD: Record<QuietLabel, 'streamExpected' | 'streamTbc' | 'streamNone' | 'countdownOnly'> = {
  expected: 'streamExpected',
  tbc: 'streamTbc',
  none: 'streamNone',
  countdown: 'countdownOnly',
};

const PLAYER_TITLE_ID = 'player-title';

/**
 * `pageSlug` — сторінка поясу/регіону з адреси (SPEC-24, `/country/<країна>/<пояс>/`); без нього — сторінка країни з одним
 * поясом. Вкладки — посилання на сторінки країни (`aria-current` на цій).
 */
export function CountryLive({
  iso,
  pageSlug = null,
  kit,
}: {
  iso: string;
  pageSlug?: string | null;
  /** Набір сторінки (повний сайт, SPEC-22b паритет): розповідь поясу й фото «Як святкувати»; демо — немає. */
  kit?: CountryKit;
}) {
  const tc = useTranslations('country');
  const tHead = useTranslations('country.header');
  const tChat = useTranslations('chat');
  const tPlayer = useTranslations('player');
  const tPl = useTranslations('prelaunch.country');
  const data = useLiveData();
  const country = data.countriesByIso.get(iso)!;
  const chatColumn = useChatColumn();
  const ready = useTimeReady();
  const now = useNow();
  const known = ready && now > 0;
  const minute = Math.floor(now / 60_000) * 60_000;

  const {
    pages, page, zoneId, mainEvent, playing, playingOurs, countdown, shownEvent, current, currentSource, currentStreamId,
    next, phase, expected, select, setMode, addToRoom, watchAgain, switchToMain, mainLive, mainCity, onUrlFocus,
  } = useCountryPlayer({ data, iso, country, now, known, minute, pageSlug });
  // Сцена сторінки (сцена відліку чи сцена під відео, поки воно вантажиться) — `<link rel="preload">` уже в статичному
  // HTML: на холодному відкритті картинка не чекає всього JS (2026-12-22). Демо й передстарт — нічого.
  preloadKitScene(eventKitScene(mainEvent?.id, data), '100vw');

  // Присутність для штампа: подія, яку сторінка показує зараз (FR-060, `presenceSource: 'country'`): трансляція, що грає
  // (своя країна чи обрана вручну), інакше головна подія вибраного поясу. Штамп іде країні того, що дивляться (2026-11-16).
  const presenceIds = useMemo(() => (shownEvent?.id ? [shownEvent.id] : []), [shownEvent]);
  // Штамп цієї сторінки: будь-яка подія її міст (плашка тут — лише за неї).
  const pageEventIds = useMemo(
    () => data.events.filter((e) => e.countryIso === iso && (page?.cityIds.includes(e.cityId) ?? e.zoneId === zoneId)).map((e) => e.id),
    [data, iso, page, zoneId],
  );
  usePresence(presenceIds.length ? { source: 'country', eventIds: presenceIds } : null);
  useChatRooms(useMemo(() => ['world', `country:${iso}`] as RoomId[], [iso]));
  useMomentWindows();
  // Пропозиція пасу (offer:show) і стан введення для рушія пропозицій.
  const passWindows = useOfferWindows();
  const hasPass = useHasPass();
  const getPass = useGetPass();

  const { countryRows, streams, nbFilter, nbRows, nbCountdown, nbScheduleCount, changeNbFilter, pickerRows } =
    useCountryStreams({ data, iso, zoneId, cityIds: page?.cityIds, minute, mainEvent, select, addToRoom, hasPass, passWindows, photos: kit?.zonePhotos });
  const recording = !!shownEvent && known && eventStatus(now, shownEvent) === 'recording';
  const after = !!mainEvent && known && now >= stampGrantedAt(mainEvent.midnightMs);
  // Повний сайт (SPEC-22b паритет): до свята чи поки в країни немає трансляцій — сторінка як на time2fest.com (крихти, ряд
  // дій `CountryActions`, «Трансляції - очікуються»); з трансляціями — живі блоки. Демо (без набору) — як було.
  const firstMidnightMs = useMemo(() => Math.min(...data.zones.map((z) => z.midnightMs)), [data]);
  const prefest = FULL_SITE_BUILD && kit
    ? prefestCountryState({ minute: known ? minute : 0, firstMidnightMs, after, streams: countryRows.length })
    : { on: false, beforeFest: false };

  // Графік: запис «країна + пояс» (той самий, що в календариків головної); без пасу — вікно пасу.
  const scheduleIds = useMemo(
    () => (mainEvent ? countryZoneEvents(mainEvent.id) : []),
    [mainEvent],
  );
  const mySchedule = useSchedule();
  const inSchedule = scheduleIds.some((id) => mySchedule.includes(id));
  const toggleSchedule = useCallback(() => {
    if (mainEvent) passWindows.requestSchedule(mainEvent.id);
  }, [mainEvent, passWindows]);
  const people = usePeopleNow();

  // Назва сторінки: регіон США — мовою збірки (`regions.json`), пояс — головне місто поясу.
  const titleOf = useCallback(
    (p: (typeof pages)[number]) => pageTitleOf(p, SITE_LOCALE, (id) => data.citiesById.get(id)?.name.uk ?? ''),
    [data],
  );
  const zoneOptions = useMemo(() => {
    if (pages.length < 2) return undefined;
    // США (регіони, рішення власника В13): усі регіони в одному ряду, групи за поясом з розділювачем «UTC−5».
    const grouped = pages.some((p) => p.regionId);
    return pages.flatMap((p) => {
      // Без трансляцій у даних: «лише відлік» - лише де її точно не буде; інакше «трансляція очікується / уточнюється»,
      // після півночі - «без трансляції» (`quietLabel`).
      const empty = () => {
        const label = quietLabel(iso, p.zoneId, data.zonesById.get(p.zoneId)?.midnightMs ?? 0, minute);
        return tHead(QUIET_HEAD[label]);
      };
      const o = pageOption(data, iso, p, titleOf(p), minute, (n) => (n ? tHead('streamsCount', { count: n }) : empty()), grouped);
      if (!o) return [];
      // До свята — без «N трансляцій / лише відлік» у вкладці (як на time2fest.com): трансляцій ще немає ніде.
      if (prefest.beforeFest) delete o.note;
      return [o];
    });
  }, [pages, data, iso, minute, tHead, titleOf, prefest.beforeFest]);
  const selectedOption = zoneOptions?.find((o) => o.href === page?.path)?.id;
  // Сторінка неосновного поясу/регіону: у заголовку — «Сідней · Австралія» (той самий вигляд, що в назві дій сторінки).
  const headingName = page && !page.main ? `${titleOf(page)} · ${country.name.uk}` : country.name.uk;
  const region = regionOf(page?.regionId);
  const zone = zoneId ? data.zonesById.get(zoneId) : undefined;
  // Заголовок, як на time2fest.com: «Новий рік у Японії» (рядок країни й H1); демо — назва країни й `pageHeading`.
  const pageTitle = page && !page.main ? titleOf(page) : undefined;
  const title2fest =
    kit && page
      ? countryHeading((k, v) => tPl(k, v), kit, {
          main: page.main,
          countryName: country.name.uk,
          pageTitle: pageTitle ?? country.name.uk,
          season: SEASON_VALUES,
        })
      : null;
  // Чіп рейтингу біля назви — після півночі, якщо головне святкування вже в «Рейтингу святкувань».
  const { state: ratingBoardState } = useRatingBoard(minute);
  const ratingRow = useMemo(
    () => (after && mainEvent ? ratingBoardState.rows.find((r) => r.eventId === mainEvent.id) : undefined),
    [after, mainEvent, ratingBoardState],
  );
  const header = mainEvent ? (
    <CountryHeader
      country={country}
      midnightMs={mainEvent.midnightMs}
      after={after}
      zones={zoneOptions}
      selectedZoneId={selectedOption}
      {...(title2fest ? { displayName: title2fest.heading } : {})}
      inSchedule={inSchedule}
      onToggleSchedule={toggleSchedule}
      rating={ratingRow ? { score: ratingRow.score, place: ratingRow.place } : undefined}
    />
  ) : null;
  const title = (currentSource ? streamTitleOf(currentSource) : undefined) ?? (current ? eventTitle(current.city) : '');
  const noStreams = countryRows.length === 0;
  // Що під «Трансляціями» (концепція, дошка `Desk-Room-Plus`, погоджено 2026-11-05): у країни зараз іде трансляція наживо —
  // сусіди по поясу (та сама північ); ні (лише відлік, ще не почалась чи вже закінчилась) — «Зараз і далі».
  const liveNow = !recording && countryRows.some((r) => r.status === 'live');
  const currentRow = countdown ? null : (pickerRows.find((r) => r.id === currentStreamId) ?? null);

  // Головне святкування поясу (2026-11-13): кнопка «Дивитися, що вже йде ↓» на заглушці й рядок «почалось · Перемкнути».
  const reduced = useReducedMotion();
  const liveInZone = useMemo(
    () => (mainEvent && minute > 0 ? zoneHasLive(data, mainEvent.midnightMs, minute) : false),
    [data, mainEvent, minute],
  );
  // «Дивитися, що вже йде» — той самий список, що «Обрати трансляцію ›» сторінки (трансляції країни й поясу; вибір — ручний,
  // рішення власника 2026-11-13); списку немає — до трансляцій країни чи «Зараз і далі», як раніше.
  const picker = useStreamPicker({ mode: 'remote', streams, onToggleSchedule: passWindows.requestSchedule });
  const scrollToLive = useCallback(() => scrollToBlock(liveNow ? STREAMS_ID : NOW_NEXT_ID, reduced), [liveNow, reduced]);
  // «Уже наживо» (2026-12-28): трансляції країни вже йдуть, а сайт ще тримає сцену, бо їхній час не настав.
  const liveNowRows = useMemo(() => countryRows.filter((r) => r.status === 'live'), [countryRows]);
  const liveNowCards = known && liveNowRows.length > 0 && sceneAheadOfEvent(mainEvent?.id, now) ? { rows: liveNowRows, currentId: countdown ? null : currentStreamId, onPick: select } : null;
  const watchLive = streams.rows.length > 0 ? picker.open : scrollToLive;
  const zoneCountries = useMemo(
    () => (zoneId ? data.countries.filter((c) => c.zoneIds.includes(zoneId)).length : 0),
    [data, zoneId],
  );

  const events = (
    <CountryEvents
      data={data}
      country={country}
      minute={minute}
      chatColumn={chatColumn}
      mainEvent={mainEvent}
      zoneId={zoneId}
      zone={zone}
      zoneOptions={zoneOptions}
      recording={recording}
      liveNow={liveNow}
      countdown={countdown}
      countryRows={countryRows}
      currentStreamId={currentStreamId}
      currentRow={currentRow}
      select={select}
      addToRoom={addToRoom}
      nbRows={nbRows}
      nbCountdown={nbCountdown}
      nbFilter={nbFilter}
      changeNbFilter={changeNbFilter}
      nbScheduleCount={nbScheduleCount}
      zoneCountries={zoneCountries}
      hasPass={hasPass}
      passWindows={passWindows}
      getPass={getPass}
      kit={kit}
      {...(prefest.on && ExpectedCardsLazy && kit && zone && page
        ? {
            expected: (
              <ExpectedCardsLazy
                country={country.name.uk}
                kinds={kit.expectedKinds}
                city={data.citiesById.get(page.cityIds[0] ?? '')?.name.uk ?? country.name.uk}
                photo={kit.photo}
                illustrationId={country.illustrationId}
                midnightMs={zone.midnightMs}
              />
            ),
          }
        : {})}
      hideNowNext={prefest.on && prefest.beforeFest}
    />
  );
  // Крихти — поки на місці відео не трансляція (правило власника 2026-11-18, `showCountryCrumbs`), як на time2fest.com.
  const player = useOptionalPlayer();
  const videoOn = player?.selection?.kind === 'source' && !!(player.videoId || player.facebookUrl);
  // Людина перемкнула «Відео | Відлік»: крихти лишаються, як були до першого перемикання - з появою чи зникненням рядка
  // крихт перемикач з'їжджав би (власник 2026-12-27: «перемикання між сценою і трансляцією нічого не зсуває»).
  const [held, setHeld] = useState<{ crumbs: boolean; title: string } | null>(null);
  const countdownMode = noStreams
    ? undefined
    : {
        countdown,
        onChange: (on: boolean) => {
          setHeld((was) => was ?? { crumbs: !videoOn, title });
          setMode(on);
        },
      };
  // Назви обох режимів: сцена - місто події, відео - її головна трансляція; і та, з якої людина перемкнула вперше.
  const mainStream = mainEvent ? headlineSource(mainEvent.id, data.chainsByEventId.get(mainEvent.id), minute) : null;
  const titleReserve = countdownMode
    ? [
        mainEvent ? eventTitle(data.citiesById.get(mainEvent.cityId)) : '',
        mainStream ? streamTitleOf(mainStream) : '',
        held?.title ?? '',
      ]
    : undefined;
  const crumbs =
    kit && CountryPrefestCrumbsLazy && (held?.crumbs ?? !videoOn) ? (
      <CountryPrefestCrumbsLazy
        countryName={country.name.uk}
        pageTitle={pageTitle}
        mainPath={mainPage(pages)?.path}
        className={cn(styles.pad, h.crumbs)}
      />
    ) : null;
  // Ряд дій time2fest.com під сценою (графік, інші країни поясу, кімната, поділитись) — до трансляцій країни.
  const countryActions =
    prefest.on && CountryActionsLazy && zone ? (
      <CountryActionsLazy
        iso={iso}
        regionId={page?.regionId}
        zoneId={zone.id}
        midnightMs={zone.midnightMs}
        title={pageTitle ? `${pageTitle} · ${country.name.uk}` : country.name.uk}
        sceneSrc={page ? sceneFile(iso, page.zoneId, page.main, page.main || page.zoneMain ? undefined : (page.regionId ?? undefined))?.src : undefined}
        className={styles.pad}
      />
    ) : null;

  const chat = useLiveChat({
    chatColumn,
    room: `country:${iso}`,
    roomLabel: tChat('roomCountryPicker', { country: country.name.uk }),
    panel: { country: { iso, name: country.name.uk } },
  });
  // Штамп (окремий блок) і вікна моменту (оцінка, пропозиції) — одразу під рядком дій плеєра, як на головній.
  const inflow = (
    <MomentInflow stamp={<StampBlock eventId={mainEvent?.id ?? null} pageEventIds={pageEventIds} />} label={tPlayer('inFlowLabel')} />
  );

  return (
    <>
      <Suspense fallback={null}>
        <FocusFromUrl onFocus={onUrlFocus} />
      </Suspense>
      {/* `data-skeleton` — поки час не відомий (статичний HTML до гідратації): той самий маркер, що в `loading.tsx` (2026-11-10). */}
      {FULL_SITE_BUILD && kit ? <KitScheduleArt /> : null}
      {crumbs}
      <h1 className="sr-only" data-skeleton={known ? undefined : 'country'}>
        {title2fest ? title2fest.h1 : tc('pageHeading', { country: headingName })}
      </h1>
      {header}
      {/* Регіон США з частиною штату в сусідньому поясі (AC-14): примітка — у сцені під назвою місця (висота як на master). */}
      <PlayerBlock
        placeNotes={region?.splitStates.map((x) => {
          const z = data.zonesById.get(x.zoneId);
          return tc('zone.splitState', { state: x.names[SITE_LOCALE], zone: z ? utcLabel(z.offsetMinutes) : x.zoneId });
        })}
        mode="remote"
        hideActions={prefest.on}
        ready={known && (!playing || playingOurs)}
        phase={phase}
        current={current}
        next={next}
        airView={expected ? 'expected-scene' : 'countdown-scene'}
        title={title}
        titleReserve={titleReserve}
        streams={streams}
        countdownMode={countdownMode}
        onToggleSchedule={passWindows.requestSchedule}
        onWatchAgain={watchAgain}
        titleId={PLAYER_TITLE_ID}
        watchers={people}
        stampHint
        captionAside={chat.showButton}
        dock={!chatColumn}
        // Смуга тостів (телефон) — під липким рядком часу, та сама, що на головній (дошка `Phone-Toast-New`, 2026-11-12).
        belowBar={TOASTS_ON ? <ToastStrip variant="phone" /> : null}
        onWatchLive={liveInZone ? watchLive : undefined}
        mainLive={mainLive ? { place: mainCity, onSwitch: switchToMain } : null}
        liveNow={liveNowCards}
      />
      {countryActions}

      {chatColumn ? (
        <>
          {/* Смуга тостів над штампом і пропозиціями (дошки `Desk-Toast-New`, `Desk-Country-Full`). */}
          <div className={cn(home.column, 'pt-4')}>
            {TOASTS_ON ? <ToastStrip variant="desk" /> : null}
            {inflow}
          </div>
          <div className={FULL_SITE_BUILD ? gap.afterSlot : home.sectionTop}>{events}</div>
          {chat.column}
          <RoomTray />
        </>
      ) : (
        <>
          <div className={cn('px-4', home.phoneInflow)}>{inflow}</div>
          <div className={cn(styles.pad, 'flex flex-col gap-1.5', countryActions && 'pt-4')}>
            {/* «Будь тут опівночі» - лише поки північ попереду (не до штампа, +15 с): власник 2026-12-27. */}
            {known && mainEvent && now >= mainEvent.midnightMs ? null : (
              <p className={home.watchers} data-stamp-promise="">
                <Icon name="passport" size={14} strokeWidth={2} />
                {tHead('stamp')}
              </p>
            )}
            {/* Чесне число (2026-11-12): без даних присутності (робоча збірка) рядка немає. */}
            {people ? (
              <p className={cn(home.watchers, home.watchersPhone)}>
                <Icon name="globe" size={14} strokeWidth={2} />
                {tPlayer('peopleNowShort', { count: people })}
              </p>
            ) : null}
          </div>
          <div className={FULL_SITE_BUILD ? undefined : home.sectionTop}>{events}</div>
          {chat.dock}
        </>
      )}
    </>
  );
}
