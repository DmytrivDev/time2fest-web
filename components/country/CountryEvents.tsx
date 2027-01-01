'use client';

/**
 * Блоки під плеєром сторінки країни: «Трансляції · <Країна>», «Ще о … · інші країни поясу» (або «Зараз і далі»),
 * «Як святкувати», «Питання й відповіді». Виокремлено з `CountryLive.tsx` (WP-F).
 */
import { useHydrated } from '@/components/auth/session';
import { useTranslations } from 'next-intl';
import { useMemo, type ReactNode } from 'react';
import type { EventFilterValue } from '@/components/live/EventFilter';
import type { CountryZoneOption } from '@/components/country/CountryHeader';
import { Faq, type FaqItem } from '@/components/live/Faq';
import { HowToCard } from '@/components/live/HowToCard';
import { NowNext } from '@/components/live/NowNext';
import { StreamCards, type CountdownCountry } from '@/components/live/StreamCards';
import type { useOfferWindows } from '@/components/offers/useOfferWindows';
import { useGetPass } from '@/components/pass/PassWindow';
import { cn } from '@/components/primitives/cn';
import { Link } from '@/components/primitives/Link';
import { NowNextByScreen } from '@/components/live/NowNextByScreen';
import { faqWhenKey } from '@/components/country/countryHelpers';
import { useSchedule } from '@/lib/api/hooks/auth';
import type { Country, Dataset, LoadedZone, Ms, ScheduledEvent } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import { viewerCityLabel } from '@/lib/i18n/zoneCity';
import { festProgress, nowNextItems } from '@/lib/live/homeData';
import { worldArrived } from '@/lib/live/worldArrived';
import type { StreamRowData } from '@/lib/live/countryData';
import { utcLabel } from '@/lib/map/model';
import styles from '@/components/live/live.module.css';
import blocks from '@/components/site/blockGap.module.css';
import type { CountryKit } from '@/lib/data/countryKit';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { kitIcon } from '@/lib/prelaunch/kits';

/** Якорі блоків «Трансляції · Країна» і «Зараз і далі» (ціль «Дивитися, що вже йде ↓» у `CountryLive`). */
export const STREAMS_ID = 'country-streams';
export const NOW_NEXT_ID = 'now-next';

interface Props {
  data: Dataset;
  country: Country;
  minute: Ms;
  chatColumn: boolean;
  mainEvent: ScheduledEvent | undefined;
  zoneId: string | null;
  zone: LoadedZone | undefined;
  zoneOptions: CountryZoneOption[] | undefined;
  recording: boolean;
  liveNow: boolean;
  countdown: boolean;
  countryRows: StreamRowData[];
  currentStreamId: string | null;
  currentRow: StreamRowData | null;
  select: (row: StreamRowData) => void;
  addToRoom: (row: StreamRowData) => void;
  nbRows: StreamRowData[];
  nbCountdown: CountdownCountry[];
  nbFilter: EventFilterValue;
  changeNbFilter: (next: EventFilterValue) => void;
  nbScheduleCount: number;
  zoneCountries: number;
  hasPass: boolean;
  passWindows: ReturnType<typeof useOfferWindows>;
  getPass: ReturnType<typeof useGetPass>;
  /** Набір сторінки (повний сайт): розповідь поясу й фото. */
  kit?: CountryKit;
  /**
   * Повний сайт до трансляцій (SPEC-22b, як time2fest.com): «Трансляції - очікуються» (`ExpectedCards`) замість карток
   * трансляцій країни. Немає — живі картки, як було.
   */
  expected?: ReactNode;
  /** Повний сайт до свята: без «Зараз і далі» (на time2fest.com його немає; у ніч свята — живий блок). */
  hideNowNext?: boolean;
}

/** Дані «Як святкувати» повного сайту: розповідь поясу (назва блоку — назва сторінки), інакше країни; фото набору. */
export function countryHowTo(country: Pick<Country, 'name' | 'howTo'>, kit: CountryKit | undefined) {
  const story = kit?.zoneStory;
  return {
    name: story?.title ?? country.name.uk,
    traditions: story?.traditions ?? country.howTo.traditions,
    text: story?.text ?? country.howTo.text,
    gallery: kit?.photo ? [kit.photo] : [],
  };
}

export function CountryEvents({
  data, country, minute, chatColumn, mainEvent, zoneId, zone, zoneOptions, recording, liveNow, countdown, countryRows,
  currentStreamId, currentRow, select, addToRoom, nbRows, nbCountdown, nbFilter, changeNbFilter, nbScheduleCount,
  zoneCountries, hasPass, passWindows, getPass, kit, expected, hideNowNext = false,
}: Props) {
  const tc = useTranslations('country');
  const tStreams = useTranslations('country.streams');
  const time = mainEvent ? formatClock(mainEvent.midnightMs) : '';
  const faqItems: FaqItem[] = (['when', 'stamp', 'switch', 'room'] as const).map((id) => ({
    id,
    question: tc(`faq.items.${id}.q`),
    answer: tc(`faq.items.${id}.${id === 'when' ? faqWhenKey(mainEvent?.midnightMs, minute) : 'a'}`, {
      time: mainEvent ? formatClock(mainEvent.midnightMs) : '',
    }),
  }));

  // «Як святкувати» повного сайту (SPEC-22b паритет, як `CountryPage` передстарту): розповідь поясу замість тексту країни,
  // фото й іконки набору; немає ні тексту, ні карток — блоку немає. Демо — як було.
  const howTo = countryHowTo(country, kit);

  const schedule = useSchedule();
  // «Зараз і далі» — і до півночі, і після (правка власника 2026-11-05: на Азорських островах його не було).
  const nowNext = useMemo(() => nowNextItems(data, minute, schedule, { liveOthers: true, mainCards: true }), [data, minute, schedule]);
  const progress = useMemo(() => festProgress(data, minute), [data, minute]);
  // Пояс глядача — лише після гідратації (статичний HTML збирається в UTC; #418, 2026-12-07).
  const zoneLabel = useHydrated() ? viewerCityLabel() : '';

  const nowNextBlock = (layout: 'carousel' | 'stack' | 'grid', primary = true) => (
    <NowNext
      items={nowNext}
      zoneLabel={zoneLabel}
      layout={layout}
      progress={progress}
      mapHref={layout === 'grid' ? '/countries/' : undefined}
      onToggleSchedule={passWindows.requestSchedule}
      scheduleLocked={!hasPass}
      onScheduleLocked={passWindows.openPassInfoBoard}
      onGetPass={() => getPass()}
      id={primary ? NOW_NEXT_ID : undefined}
      className={styles.pad}
    />
  );

  return (
    <div className={FULL_SITE_BUILD ? blocks.blocks : 'flex flex-col gap-8 pb-8'}>
      <div className={cn(styles.pad, FULL_SITE_BUILD ? blocks.group : 'flex flex-col gap-9')}>
        {expected ?? (
        <StreamCards
          id={STREAMS_ID}
          heading={
            zoneOptions && zone
              ? tStreams('cardsHeadingZone', {
                  country: country.name.uk,
                  zone: utcLabel(zone.offsetMinutes),
                })
              : tStreams('cardsHeading', { country: country.name.uk })
          }
          sub={recording ? tStreams('cardsSubAfter', { time }) : tStreams('cardsSub', { time })}
          rows={countryRows}
          currentStreamId={countdown ? null : currentStreamId}
          currentRow={currentRow}
          onSelect={select}
          onAddToRoom={addToRoom}
          {...(FULL_SITE_BUILD ? { phoneLimit: 5, moreStreams: true } : {})}
        />
        )}
        {liveNow ? (
          <StreamCards
            heading={tStreams('othersHeading', { time })}
            sub={tStreams('othersSub')}
            rows={nbRows}
            countdown={nbCountdown}
            filter={{ value: nbFilter, onChange: changeNbFilter, scheduleLocked: !hasPass, scheduleCount: nbScheduleCount }}
            phoneLimit={5}
            // У списку трансляції, а не країни (у Франції їх кілька): «Ще 54 країни» для поясу з 44 - неправда.
            moreStreams={FULL_SITE_BUILD}
            currentStreamId={countdown ? null : currentStreamId}
            currentRow={currentRow}
            onSelect={select}
            onAddToRoom={addToRoom}
            showCountry
            footer={
              <Link
                variant="chevron"
                href={`/countries/?zone=${encodeURIComponent(zoneId ?? '')}`}
                className="self-start"
              >
                {tStreams('othersAll', { count: zoneCountries })}
              </Link>
            }
          />
        ) : null}
      </div>
      {!liveNow && !hideNowNext && nowNext.length && !worldArrived(minute, data) ? (
        chatColumn ? (
          nowNextBlock('carousel')
        ) : (
          // Телефон — список, планшет-портрет — сітка; до гідратації в HTML обидва, видно потрібний (`NowNextByScreen`).
          <NowNextByScreen render={nowNextBlock} />
        )
      ) : null}
      {FULL_SITE_BUILD ? (
        howTo.text || howTo.traditions.length ? (
          <HowToCard
            country={howTo.name}
            traditions={howTo.traditions}
            gallery={howTo.gallery}
            text={howTo.text}
            variant="full"
            iconFor={kitIcon}
            className={styles.pad}
          />
        ) : null
      ) : (
        <HowToCard
          country={country.name.uk}
          traditions={country.howTo.traditions}
          gallery={country.howTo.gallery}
          text={country.howTo.text}
          variant="full"
          className={styles.pad}
        />
      )}
      {/* Повний сайт — вигляд питань time2fest.com (дві незалежні колонки карток); питання про перемикання й кімнату —
          живі функції, лишаються. Демо — як було. */}
      <Faq items={faqItems} columns={2} className={styles.pad} />
    </div>
  );
}
