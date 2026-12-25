'use client';

/**
 * C19. «Країни й міста» — сам довідник (заголовок, пошук, «Мапа | Список», пояси по черзі, «Питання й відповіді») без
 * чату, вікон паса й входу: їх додає обгортка (`CountryList` — сайт свята; `CountriesPrefest` —
 * передстартовий сайт). Розмітка й класи — ті самі, що були в `CountryList` (розділено 2026-11-18, задача A).
 * Опис сторінки — у шапці `CountryList.tsx`.
 */
import { useBroadcastLabel } from '@/components/prelaunch/useBroadcastLabel';
import { IS_PRELAUNCH_BUILD } from '@/lib/prelaunch/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { PREFEST } from '@/lib/site/status';
import NextLink from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Faq, type FaqItem } from '@/components/live/Faq';
import {
  buildMapModel,
  type MapCountry,
  type MapModel,
  type MapZone,
  type ZoneMapGeometry,
} from '@/lib/map/model';
import { countryCardItems, type CountryCardItem } from '@/lib/map/regions';
import { ZoneMap } from '@/components/map/ZoneMap';
import type { MapPrefest } from '@/components/map/mapPrefest';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { useStreamChains } from '@/lib/api/hooks/live';
import { getData } from '@/lib/data/load';
import { chainTypesKey } from '@/lib/live/chainTypes';
import { localeTag } from '@/lib/i18n/localeTag';
import type { Dataset, Ms } from '@/lib/data/types';
import { isZonePast, type ZoneState } from '@time2fest/rules/time';
import { siteZoneState } from '@/lib/schedule/zoneState';
import { formatClock, formatCountdown, formatDurationShort, formatTimeForViewer } from '@/lib/i18n/time';
import { viewerCityLabel } from '@/lib/i18n/zoneCity';
import {
  fold,
  getSearchIndex,
  matchesCityName,
  matchesCountryName,
  type SearchIndex,
} from '@/lib/search/countrySearch';
import { useNow, useTimeReady } from '@/lib/time/TimeProvider';
import { EventFilter } from '@/components/live/EventFilter';
import { SubtitleSkeleton, ZoneRowsSkeleton } from './CountriesSkeleton';
import { useMidnightPhrase } from '@/components/map/ZoneMapCards';
import { MapScheduleContext, PlayMark, ScheduleButton } from '@/components/map/MapStreamCard';
import { StateBadge } from '@/components/map/ZonePanel';
import { ZoneListView } from '@/components/map/ZoneListView';
import { usePhone } from '@/lib/hooks/useMedia';
import { useDeferAfterClientNav } from '@/lib/hooks/useClientNav';
import { REGION_ORDER, regionOf, type RegionKey } from '@/lib/geo/regions';
import nn from '@/components/live/nowNext.module.css';
import gap from '@/components/site/blockGap.module.css';
import styles from './countryList.module.css';

type Filter = 'all' | 'live' | 'mine';
const NOT_FIRST = new Set(['RU', 'BY']);

/**
 * Порядок країн у поясі й у кожному регіоні (власник 2026-11-15/16, п. 12, 23, Т17): спершу країни з трансляцією, потім ті,
 * де лише відлік; усередині кожної частини — наявний порядок (Росія й Білорусь — наприкінці своєї частини).
 */
export function orderCountries(countries: readonly MapCountry[]): MapCountry[] {
  const rank = (c: MapCountry) => (NOT_FIRST.has(c.iso) ? 1 : 0);
  const withStream = (c: MapCountry) => ((c.streams?.length ?? 0) > 0 ? 0 : 1);
  return [...countries].sort((a, b) => withStream(a) - withStream(b) || rank(a) - rank(b));
}

export interface CountryListProps {
  /** Геометрія мапи (`data/zonemap.json`); без неї підвантажується окремим шматком. */
  geometry?: ZoneMapGeometry;
  /** Набір даних (за замовчуванням — `getData()`); для історій і тестів. */
  data?: Dataset;
  className?: string;
}

// Пошук усіма мовами сайту (uk/en/es/fr), без регістру, діакритики, дефісів і апострофів — `lib/search/countrySearch.ts`
// (рішення власника 2026-11-09): «nepal», «India», «new york», «Kyiv», «Britain», «sao paulo» знаходять потрібне.

interface Hit {
  /** Місто, через яке знайшлася країна (назва країни не збіглася). */
  city?: string;
}

/** Картка країни чи регіону, що лишилась після пошуку й фільтра. */
interface ShownCard {
  item: CountryCardItem;
  hit: Hit;
}

/** Картка підходить під пошук: регіон — ще й за своєю назвою («Техас»), решта — як `matchCountry`. */
function matchCard(item: CountryCardItem, q: string, index: SearchIndex): Hit | null {
  if (item.regionId && fold(item.country.place ?? '').includes(q)) return {};
  return matchCountry(item.country, q, index);
}

/** Країна підходить під пошук: за назвою (будь-якою мовою сайту), головним містом чи містом трансляції. */
export function matchCountry(c: MapCountry, q: string, index: SearchIndex): Hit | null {
  if (!q) return {};
  if (matchesCountryName(c.iso, c.name, q)) return {};
  const cities = [c.city, ...(c.streams ?? []).map((s) => s.city)].filter((x): x is string => !!x);
  const city = cities.find((x) => matchesCityName(index, x, q));
  return city ? { city } : null;
}

// ── Картка країни ──────────────────────────────────────────────────────────

/**
 * Картка країни в розгорнутому поясі: прапор, назва, місто, статус — «▶ Трансляція» (йде; біла залита кнопка, як у «Країнах
 * поясу» на головній), «▶ трансляція о 02:00» з календариком (ще буде), «▶ повтор» (минула), «лише відлік». Клік — сторінка
 * країни. Календарик — поза посиланням (кнопка в посиланні неприпустима), у правому нижньому куті.
 * Країна з регіонами (США) — по картці на регіон: під назвою «Глибокий Південь · Нашвілл», посилання — сторінка регіону.
 */
function CountryCard({
  item,
  state,
  zone,
  hit,
}: {
  item: CountryCardItem;
  state: ZoneState;
  zone: MapZone;
  hit: Hit;
}) {
  const c = item.country;
  const t = useTranslations('countries.card');
  const tp = useTranslations('liveMap.panel');
  const broadcast = useBroadcastLabel();
  const locale = useLocale();
  const now = useNow({ granularity: 'minute' });
  const stream = c.streams?.[0];
  const after = state === 'past' || isZonePast(now, zone.midnightMs);
  const kind = !stream ? 'none' : state === 'live' && !after ? 'live' : after ? 'replay' : 'soon';
  // Подія країни в цьому поясі (головна — та, що з трансляцією; інакше перша — лише відлік).
  const eventId = stream?.eventId ?? c.eventIds?.[0];
  const upcoming = !after && now < zone.midnightMs;
  // Перевірений тип трансляції поясу — про його першу сторінку; решта регіонів — «уточнюється» (як на їхніх сторінках).
  const quietStatus = () => {
    const b = broadcast.of(c.iso, zone.id);
    return b.status === 'expected' && !item.zoneMain ? broadcast.status('tbc') : b.statusText;
  };
  const line = item.regionId ? [c.place, c.city].filter(Boolean).join(' · ') : c.city;
  return (
    <li className={styles.card} data-country-card={c.iso} data-region-card={item.regionId} data-status={kind}>
      <NextLink href={c.href} className={cn('t2f-focus', styles.cardLink)}>
        <Flag code={c.flagCode} diameter={36} decorative />
        <span className={styles.cardName}>{c.name}</span>
        {line ? <span className={styles.cardCity}>{line}</span> : null}
        {hit.city && hit.city !== c.city ? (
          <span className={styles.hit}>{t('cityHit', { city: hit.city })}</span>
        ) : null}
        <span className={styles.cardFoot}>
          {kind === 'live' ? (
            <span className={styles.liveBtn}>
              <PlayMark tone="live" size={14} />
              {tp('streamLiveBtn')}
            </span>
          ) : kind === 'soon' ? (
            <span className={styles.soon}>
              <PlayMark tone="upcoming" size={12} />
              {/* Телефон: коротко «▶ о 05:00» — в один рядок. */}
              <span className={styles.long}>
                {t('streamAt', { time: formatClock(zone.midnightMs, { locale }) })}
              </span>
              <span className={styles.short}>
                {t('streamAtShort', { time: formatClock(zone.midnightMs, { locale }) })}
              </span>
            </span>
          ) : kind === 'replay' ? (
            <span className={styles.replay}>
              <PlayMark tone="replay" size={12} />
              {t('replay')}
            </span>
          ) : (
            <span className={styles.none}>
              {/* Передстарт (6.7): статус трансляції з одного джерела замість масового «лише відлік»; повний сайт — поки північ попереду. */}
              {IS_PRELAUNCH_BUILD || (FULL_SITE_BUILD && !after) ? quietStatus() : tp('streamNo')}
            </span>
          )}
        </span>
      </NextLink>
      {upcoming && eventId ? (
        <span className={styles.cal}>
          <ScheduleButton eventId={eventId} city={stream?.city ?? (item.regionId ? c.city : undefined) ?? c.name} />
        </span>
      ) : null}
    </li>
  );
}

// ── Розгорнутий пояс ───────────────────────────────────────────────────────

/** Один рядок про пояс: стан, відлік (чи скільки тому), о котрій за вашим часом, скільки країн і трансляцій. */
function ZoneSummary({ zone, state, total }: { zone: MapZone; state: ZoneState; total: MapZone }) {
  const t = useTranslations('countries.zone');
  const tp = useTranslations('liveMap.panel');
  const locale = useLocale();
  const now = useNow();
  const when = useMidnightPhrase(zone.midnightMs);
  const after = state === 'past' || isZonePast(now, zone.midnightMs);
  const streams = total.countries.filter((c) => (c.streams?.length ?? 0) > 0).length;
  return (
    <p className={styles.summary} data-zone-summary="">
      <StateBadge state={state} />
      {after ? (
        <span>
          {t('ago', { dur: formatDurationShort(Math.max(0, now - zone.midnightMs), locale) })}
        </span>
      ) : now > 0 && now < zone.midnightMs ? (
        <span>
          {t('until')} <b className={styles.timer}>{formatCountdown(zone.midnightMs - now)}</b>
        </span>
      ) : null}
      <span className={styles.muted}>{when}</span>
      <span className={styles.muted}>
        {total.countries.length} {tp('countriesWord', { count: total.countries.length })} ·{' '}
        {streams} {tp('streamsWord', { count: streams })}
      </span>
    </p>
  );
}

/** Повний список країн поясу за регіонами (картки); у пошуку — лише збіги, без заголовків регіонів, якщо їх мало. */
function ZoneDirectory({
  zone,
  state,
  total,
  cards,
  searching,
}: {
  zone: MapZone;
  state: ZoneState;
  total: MapZone;
  /** Картки країни поясу (`<пояс>:<ISO>`): одна або по одній на регіон. */
  cards: ReadonlyMap<string, readonly ShownCard[]>;
  searching: boolean;
}) {
  const tR = useTranslations('liveMap.regions');
  const groups = new Map<RegionKey | 'other', MapCountry[]>();
  // Росія й Білорусь — не серед перших (рішення власника 2026-11-03): у кінці свого регіону.
  const list = orderCountries(zone.countries);
  for (const c of list) {
    const r = regionOf(c.iso, zone.offsetMinutes) ?? 'other';
    groups.set(r, [...(groups.get(r) ?? []), c]);
  }
  const ordered = [...REGION_ORDER, 'other' as const].filter((r) => groups.has(r));
  // Лічильники лишаються про країни; карток у країни з регіонами — кілька.
  const card = (c: MapCountry) =>
    (cards.get(`${zone.id}:${c.iso}`) ?? []).map(({ item, hit }) => (
      <CountryCard key={item.key} item={item} state={state} zone={zone} hit={hit} />
    ));
  return (
    <div className={styles.dir} data-zone-directory={zone.id}>
      <ZoneSummary zone={zone} state={state} total={total} />
      {searching && zone.countries.length <= 4 ? (
        <ul className={styles.grid}>{list.map(card)}</ul>
      ) : (
        ordered.map((r) => (
          <section key={r} className={styles.region} data-region={r}>
            <h4 className={styles.regionTitle}>
              {tR(r)} · {groups.get(r)!.length}
            </h4>
            <ul className={styles.grid}>{groups.get(r)!.map(card)}</ul>
          </section>
        ))
      )}
    </div>
  );
}

// ── Питання й відповіді ────────────────────────────────────────────────────

function useFaqItems(data: Dataset, now: Ms, ready: boolean): FaqItem[] {
  const t = useTranslations('countries.faq');
  const tNav = useTranslations('nav');
  return useMemo(() => {
    const zones = [...data.zones].sort((a, b) => a.midnightMs - b.midnightMs);
    const firstZone = zones[0];
    const lastZone = zones[zones.length - 1];
    const londonZone =
      data.zonesById.get(data.citiesById.get('london')?.zoneId ?? '') ??
      zones.find((z) => z.offsetMinutes === 0);
    const at = (ms: Ms) => formatTimeForViewer(ms, { now }).text;
    const first =
      ready && firstZone && lastZone
        ? t('firstAnswerTimed', { first: at(firstZone.midnightMs), last: at(lastZone.midnightMs) })
        : t('firstAnswer');
    const london =
      ready && londonZone
        ? t('londonAnswerTimed', { time: at(londonZone.midnightMs) })
        : t('londonAnswer');
    return [
      { id: 'first-country', question: tNav('faqFirstCountry'), answer: first },
      { id: 'london-time', question: t('londonQuestion'), answer: london },
      { id: 'why-different', question: t('whyQuestion'), answer: t('whyAnswer') },
    ];
  }, [data, now, ready, t, tNav]);
}

// ── Сторінка ───────────────────────────────────────────────────────────────

export interface CountriesViewProps extends CountryListProps {
  /** Модель мапи й списку (за замовчуванням — `buildMapModel(data)`). */
  model?: MapModel;
  /** Справа від заголовка (сайт свята — кнопка чату). */
  headerAside?: ReactNode;
  /** Фільтр «Усі · З трансляціями · Мій графік»; без нього (передстартовий сайт) — лише «Мапа | Список». */
  filter?: boolean;
  hasPass?: boolean;
  schedule?: readonly string[];
  /** «Мій графік» без пасу: смуга з діями (сайт свята). */
  lockedBar?: ReactNode;
  /** Додати в графік (календарик картки, мапа). */
  onToggleSchedule?: (eventId: string, next: boolean) => void;
  /** Режим мапи «до свята» (передстартовий сайт). */
  mapPrefest?: MapPrefest;
  /**
   * Список поясів уже в статичному HTML (до того, як відомий час відвідувача): передстартовий сайт, пошуковики. Інакше
   * до гідратації — скелет, як і раніше.
   */
  staticList?: boolean;
  /** Після сторінки (сайт свята — колонка й док чату). */
  children?: ReactNode;
}

const NO_SCHEDULE: readonly string[] = [];

export function CountriesView({
  geometry,
  data: dataProp,
  className,
  model,
  headerAside,
  filter: withFilter = true,
  hasPass = false,
  schedule = NO_SCHEDULE,
  lockedBar,
  onToggleSchedule,
  mapPrefest,
  staticList = false,
  children,
}: CountriesViewProps) {
  const t = useTranslations('countries');
  const tNav = useTranslations('nav');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  // «Усі країни поясу ›» зі сторінки країни: `?zone=utc+0100` — пояс розгорнуто й прокручено до нього.
  const [focusZone, setFocusZone] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- адреса відома лише в браузері (статична сторінка)
    setFocusZone(new URLSearchParams(window.location.search).get('zone'));
  }, []);
  const ready = useTimeReady();
  const now = useNow({ granularity: 'minute' });
  const data = dataProp ?? getData();
  const phone = usePhone();
  // Перехід у браузері: спершу сторінка зі скелетом списку, рядки поясів — наступним кадром (телефони, 2026-12-08).
  const deferList = useDeferAfterClientNav();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [view, setView] = useState<'list' | 'map'>('list');

  // Повний сайт: трансляції - зі знайдених джерел (SPEC-21b); «до свята» й демо - з каталогу, як було.
  const chains = useStreamChains();
  const key = FULL_SITE_BUILD ? chainTypesKey(chains) : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- перебудова лише за зміною переліку джерел (`key`)
  const mapModel = useMemo(() => model ?? buildMapModel(data, FULL_SITE_BUILD ? chains : undefined), [model, data, key]);
  const byId = useMemo(() => new Map(mapModel.zones.map((z) => [z.id, z])), [mapModel]);
  const states = useMemo(() => {
    const m = new Map<string, ZoneState>();
    for (const z of mapModel.zones)
      m.set(z.id, now > 0 ? siteZoneState(now, z, mapModel.zones) : 'future');
    return m;
  }, [mapModel, now]);
  const stateOf = (id: string): ZoneState => states.get(id) ?? 'future';

  // Скільки країн у графіку (для лічильника біля «Мій графік», як у «Зараз і далі»).
  const scheduleCount = useMemo(
    () =>
      mapModel.zones.reduce(
        (n, z) =>
          n +
          z.countries.filter((c) => (c.eventIds ?? []).some((id) => schedule.includes(id))).length,
        0,
      ),
    [mapModel, schedule],
  );
  const q = fold(query);
  const searchIndex = useMemo(() => getSearchIndex(data), [data]);
  const searching = q !== '';
  const locked = filter === 'mine' && !hasPass;
  const narrowing = searching || filter !== 'all';
  // Пояси з картками, що лишаються після пошуку й фільтра; збіги за містом — для позначки на картці. Країна лишається, поки
  // є хоч одна її картка (регіон).
  const { zones, cards } = useMemo(() => {
    const cardMap = new Map<string, ShownCard[]>();
    const out: MapZone[] = [];
    for (const z of mapModel.zones) {
      const countries = z.countries.filter((country) => {
        const shown = countryCardItems(country, locale).flatMap<ShownCard>((item) => {
          const c = item.country;
          if (filter === 'live' && !(c.streams?.length ?? 0)) return [];
          if (filter === 'mine' && hasPass && !(c.eventIds ?? []).some((id) => schedule.includes(id))) return [];
          const hit = matchCard(item, q, searchIndex);
          return hit ? [{ item, hit }] : [];
        });
        if (!shown.length) return false;
        cardMap.set(`${z.id}:${country.iso}`, shown);
        return true;
      });
      if (countries.length || !narrowing) out.push({ ...z, countries });
    }
    return { zones: out, cards: cardMap };
  }, [mapModel, filter, hasPass, schedule, q, narrowing, searchIndex, locale]);

  const subtitle = ready
    ? t('subtitle', {
        zone: viewerCityLabel(),
        date: new Intl.DateTimeFormat(localeTag(locale), { day: 'numeric', month: 'long' }).format(now),
        time: formatClock(now, { locale }),
      })
    : t('subtitleStatic');
  const faqItems = useFaqItems(data, now, ready);
  const empty = (ready || staticList) && narrowing && !locked && zones.length === 0;

  // Той самий фільтр, що в «Зараз і далі» на головній (`EventFilter`, правка власника 2026-11-04).
  const filterControl = (
    <EventFilter
      value={filter}
      onValueChange={(v) => {
        setFilter(v);
        // Фільтр звужує список — з «Мапи» одразу на «Список», де видно результат.
        if (v !== 'all') setView('list');
      }}
      scheduleLocked={!hasPass}
      scheduleCount={scheduleCount}
      label={t('filterLabel')}
      className={cn(styles.filter, styles.filterResp)}
    />
  );

  // «Мапа | Список» — тим самим виглядом, що фільтр. Телефон: над пошуком на всю ширину (правка власника 2026-11-04);
  // місце й ширину задає CSS, а не скрипт, — вигляд правильний із першого кадру (правка 2026-11-05).
  const viewControl = (
    <div
      role="group"
      aria-label={t('viewLabel')}
      className={cn(nn.filter, styles.viewCtl)}
      data-row="view"
    >
      {(['map', 'list'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          data-state={view === v ? 'on' : 'off'}
          className={cn('t2f-focus', nn.seg)}
          onClick={() => {
            setView(v);
            // На «Мапі» фільтр не діє — повертаємо «Усі» (правка власника 2026-11-04).
            if (v === 'map') setFilter('all');
          }}
        >
          {v === 'map' ? tNav('mapShort') : tNav('list')}
        </button>
      ))}
    </div>
  );

  return (
    <MapScheduleContext.Provider value={onToggleSchedule ?? null}>
      <div data-countries-page="" className={cn(styles.page, className)}>
        <header className={styles.head}>
          <div className="min-w-0 flex-1">
            <h1 className="text-headline-md text-text">{t('title')}</h1>
            {ready ? (
              <p className={cn('m-0 text-body text-text-secondary', styles.subtitle)}>{subtitle}</p>
            ) : (
              <SubtitleSkeleton />
            )}
          </div>
          {headerAside}
        </header>

        <div className={styles.toolbar}>
          <div className={styles.search}>
            <Icon name="search" size={18} className={styles.searchIcon} />
            <input
              aria-label={t('searchLabel')}
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                // Пошук показує знайдене в списку: з «Мапи» — одразу на «Список» (правка власника 2026-11-04).
                if (e.target.value.trim()) setView('list');
              }}
              placeholder={t('searchLabel')}
              autoComplete="off"
              enterKeyHint="search"
              className={cn('t2f-focus', styles.searchInput)}
              data-countries-search=""
            />
            {query ? (
              <button
                type="button"
                className={cn('t2f-focus', styles.clear)}
                onClick={() => setQuery('')}
              >
                {t('clear')}
              </button>
            ) : null}
          </div>
          <div className={styles.controls}>
            {withFilter ? filterControl : null}
            {viewControl}
          </div>
        </div>

        {locked ? lockedBar : null}

        {view === 'map' ? (
          <ZoneMap
            {...mapModel}
            {...(geometry ? { geometry } : {})}
            headless
            {...(onToggleSchedule ? { onToggleSchedule } : {})}
            {...(mapPrefest ? { prefest: mapPrefest } : {})}
          />
        ) : (
          <div
            role="region"
            aria-label={t('listLabel')}
            aria-busy={(!ready && !staticList) || deferList || undefined}
            className={styles.list}
          >
            {(!ready && !staticList) || deferList ? (
              <>
                <span className="sr-only">{tCommon('loading')}</span>
                <ZoneRowsSkeleton />
              </>
            ) : empty ? (
              <p
                role="status"
                className="m-0 rounded-md bg-surface p-4 text-body text-text-secondary"
              >
                {searching ? t('empty') : t('emptyFilters')}
              </p>
            ) : locked ? null : (
              <ZoneListView
                // Новий пошук чи фільтр — свіжий список (розгорнуті збіги, нічого не згорнуто вручну).
                key={narrowing ? `n:${q}:${filter}` : 'all'}
                zones={zones}
                stateOf={stateOf}
                phone={phone}
                ahead={Infinity}
                flagsOnly
                allOpen={narrowing}
                allLink={false}
                focusZoneId={focusZone}
                scrollOnOpen
                renderBody={(z, st) => (
                  <ZoneDirectory
                    zone={z}
                    state={st}
                    total={byId.get(z.id) ?? z}
                    cards={cards}
                    searching={narrowing}
                  />
                )}
              />
            )}
          </div>
        )}

        <Faq items={faqItems} columns={phone ? 1 : 2} className={cn(styles.faq, (PREFEST || FULL_SITE_BUILD) && gap.blockInGap)} />

        {children}
      </div>
    </MapScheduleContext.Provider>
  );
}
