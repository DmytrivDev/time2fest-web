'use client';

import { PASS_PROMOTED } from '@/lib/pass/sale';
import NextLink from 'next/link';
import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { EventFilter } from './EventFilter';
import { Button } from '@/components/primitives/Button';
import { Carousel, CarouselArrow, useCarousel } from '@/components/primitives/Carousel';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { SectionHeader } from '@/components/primitives/SectionHeader';
import { Skeleton } from '@/components/primitives/Skeleton';
import { formatUsd } from '@/lib/offers/format';
import { useSitePrices } from '@/lib/api/hooks/site';
import { useNow } from '@/lib/time/TimeProvider';
import { EventCard, type EventCardData } from './EventCard';
import { hasStreamNow, isPastStatus, sortForStrip, withStatus } from '@/lib/live/eventCards';
import { FestProgress, type FestProgressProps } from './Progress';
import pend from './nowNextPending.module.css';
import s from './nowNext.module.css';

export interface NowNextProps {
  items: readonly EventCardData[];
  /** Пояс глядача для підпису: «Київ». */
  zoneLabel: string;
  /**
   * `carousel` — десктоп · `stack` — телефон: 4 картки і «Показати ще N» · `grid` — планшет-портрет (дошка `Tab-P-New`,
   * 2026-11-10): картки десктопа сіткою по 3, 6 карток і «Ще N подій», фільтр у рядку заголовка.
   */
  layout?: 'carousel' | 'stack' | 'grid';
  /** Фільтр «Лише з трансляціями»: керований або з початковим значенням. */
  filterLiveOnly?: boolean;
  defaultFilterLiveOnly?: boolean;
  onFilterLiveOnlyChange?: (next: boolean) => void;
  /**
   * Без пасу «Мій графік» із замком (дошка `Desk-NowNext-MineLocked`, варіант C, рішення 2026-11-01): фільтр
   * перемикається, згори — смужка «Мій графік — у Новорічному пасі…» з «Що дає пас», картки притемнені й не натискаються.
   */
  scheduleLocked?: boolean;
  /** «Що ще дає пас» у смужці — вікно на місці чату / шторкою. */
  onScheduleLocked?: () => void;
  /** «Оформити пас · $5» у смужці: під час трансляції — вікно оформлення, інакше — сторінка пасу. */
  onGetPass?: () => void;
  /** Скільки карток на телефоні до «Показати ще». */
  stackLimit?: number;
  /** Скільки минулих подій лишити зліва в каруселі (на телефоні минулих немає). */
  pastLimit?: number;
  progress?: FestProgressProps;
  /** «Країни й пояси ›» під списком (телефон) — сторінка країн. */
  mapHref?: string;
  loading?: boolean;
  /**
   * Час ще невідомий (перезавантаження святкової головної, власник 2026-12-27): картки вже стоять, але їхній вміст сховано -
   * видно скелетони тієї ж висоти, а не «Кірітіматі --:--». Посилання лишаються в HTML.
   */
  pending?: boolean;
  onToggleSchedule?: (id: string, next: boolean) => void;
  /** Подія в плеєрі ефіру: її картка — «В ефірі» (і лишається в стрічці після півночі), перша серед подій тієї самої півночі. */
  airEventId?: string | null;
  /** Головна: дотик до картки ефіру повертає плеєр до ефіру (заглушка чи відео головного святкування), 2026-11-13. */
  onSelectAir?: () => void;
  /** id секції — ціль кнопки «Дивитися, що вже йде» на заглушці плеєра. */
  id?: string;
  /**
   * Кімната перегляду (власник 2026-11-05): «Поточні трансляції» — лише події з трансляцією зараз, без відліку й
   * «Прогресу свята»; фільтр «Усі · Мій графік».
   */
  currentOnly?: boolean;
  /** Заголовок замість «Зараз і далі». */
  title?: string;
  /** Головна повного сайту (власник 2026-12-29): лише графік головної - своя назва, коротка мета, без «З трансляціями». */
  homeSchedule?: boolean;
  className?: string;
}

type Filter = 'all' | 'live' | 'mine';

/**
 * C5. «Зараз і далі»: заголовок, фільтр «Усі · З трансляціями · Мій графік (N)» (сегменти замість перемикача, дошка
 * `Desk-NowNext-Schedule`, рішення 2026-10-31), стрічка (десктоп) або компактний список (телефон: 4 події,
 * «Ще N подій» / «Згорнути», «Країни й пояси ›»), «Прогрес свята».
 */
export function NowNext({
  items,
  zoneLabel,
  layout = 'carousel',
  filterLiveOnly,
  defaultFilterLiveOnly = false,
  onFilterLiveOnlyChange,
  scheduleLocked = false,
  onScheduleLocked,
  onGetPass,
  stackLimit = 4,
  pastLimit,
  progress,
  mapHref,
  loading = false,
  pending = false,
  onToggleSchedule,
  airEventId,
  onSelectAir,
  id,
  currentOnly = false,
  title,
  homeSchedule = false,
  className,
}: NowNextProps) {
  const passPrice = useSitePrices().pass;
  const t = useTranslations('liveCards.nowNext');
  const tNav = useTranslations('nav');
  const tCommon = useTranslations('common');
  const tCarousel = useTranslations('primitives.carousel');
  const titleId = useId();
  const now = useNow({ granularity: 'minute' });
  const [innerFilter, setInnerFilter] = useState<Filter>(defaultFilterLiveOnly ? 'live' : 'all');
  const [expanded, setExpanded] = useState(false);
  const filter: Filter = filterLiveOnly === undefined ? innerFilter : filterLiveOnly ? 'live' : innerFilter === 'mine' ? 'mine' : 'all';
  const liveOnly = filter === 'live';
  const mineOnly = filter === 'mine' && !scheduleLocked;
  const grid = layout === 'grid';
  // Сітка планшета поводиться як стопка телефона (ліміт, «Ще N подій», «Країни й пояси ›»), лише картки — десктопні.
  const stack = layout === 'stack' || grid;
  const limit = grid ? Math.max(stackLimit, 6) : stackLimit;
  // Стрілки стрічки — у рядку заголовка праворуч (рішення власника): видно з початку, ніколи не над картками.
  const strip = useCarousel();
  // Макет `Main`: стрічка починається з події в ефірі (минулі — лише в «Список» мапи й на сторінках країн).
  const keepPast = pastLimit ?? 0;

  const visible = useMemo(() => {
    const every = withStatus(now, items);
    const all = currentOnly ? every.filter((i) => hasStreamNow(i)) : every;
    const filtered = liveOnly ? all.filter((i) => hasStreamNow(i)) : mineOnly ? all.filter((i) => i.inSchedule) : all.filter((i) => !i.mineOnly);
    const sorted = sortForStrip(filtered, airEventId);
    const past = sorted.filter((i) => isPastStatus(i.status) && i.id !== airEventId);
    const rest = sorted.filter((i) => !isPastStatus(i.status) || i.id === airEventId);
    return [...past.slice(Math.max(0, past.length - keepPast)), ...rest];
  }, [now, items, liveOnly, mineOnly, keepPast, airEventId, currentOnly]);

  const shown = stack && !expanded ? visible.slice(0, limit) : visible;
  const hidden = visible.length - shown.length;

  const scheduleCount = useMemo(() => withStatus(now, items).filter((i) => i.inSchedule && !isPastStatus(i.status)).length, [now, items]);
  const setFilter = (next: Filter) => {
    setInnerFilter(next);
    setExpanded(false);
    if (next === 'live' || filter === 'live') onFilterLiveOnlyChange?.(next === 'live');
  };

  const card = (item: (typeof visible)[number]) => (
    <EventCard
      key={item.id}
      {...item}
      layout={stack && !grid ? 'stack' : 'carousel'}
      onAir={item.id === airEventId}
      onSelect={item.id === airEventId ? onSelectAir : undefined}
      onToggleSchedule={onToggleSchedule}
    />
  );

  let body;
  if (loading) {
    body = (
      <div aria-busy="true" className={cn('flex gap-2', stack && 'flex-col')}>
        <span className="sr-only">{tCommon('loading')}</span>
        {Array.from({ length: stack ? 3 : 4 }, (_, i) => (
          <Skeleton key={i} variant="block" className={cn('h-35 rounded-md', stack ? 'w-full' : 'w-58 shrink-0')} />
        ))}
      </div>
    );
  } else if (visible.length === 0) {
    body = (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface p-4">
        <p className="text-body text-text-secondary">{mineOnly ? t('emptyMine') : t('empty')}</p>
        <Button variant="secondary" onClick={() => setFilter('all')}>
          {t('showAll')}
        </Button>
      </div>
    );
  } else if (stack) {
    body = (
      <>
        <ol aria-label={t('listLabel')} className={grid ? s.grid : s.stack}>
          {shown.map((item) => (
            <li key={item.id}>{card(item)}</li>
          ))}
        </ol>
        {hidden > 0 || expanded || mapHref ? (
          <div className={cn('flex-wrap', s.stackFoot)}>
            {hidden > 0 || expanded ? (
              <button type="button" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)} className={cn('t2f-focus t2f-press t2f-transition', s.moreBtn)}>
                {expanded ? t('showLess') : t('showMore', { count: hidden })}
                <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} strokeWidth={2} />
              </button>
            ) : (
              <span />
            )}
            {mapHref ? (
              <NextLink href={mapHref} className={cn('t2f-focus rounded-sm', s.toMap)}>
                {t('toMap')}
                <Icon name="chevron-right" size={16} strokeWidth={2} />
              </NextLink>
            ) : null}
          </div>
        ) : null}
      </>
    );
  } else {
    body = (
      <Carousel label={t('listLabel')} arrows="none" controller={strip}>
        {shown.map(card)}
      </Carousel>
    );
  }

  const lockedMine = filter === 'mine' && scheduleLocked;
  // Той самий фільтр, що на сторінці «Країни й міста» (`EventFilter`).
  const filterControl = (
    <EventFilter
      value={filter}
      onValueChange={setFilter}
      scheduleLocked={scheduleLocked}
      scheduleCount={scheduleCount}
      hideLive={currentOnly || homeSchedule}
      className={cn(stack && !grid && s.filterFull)}
    />
  );

  return (
    // `tabIndex={-1}` — сюди веде фокус кнопка «Дивитися, що вже йде» на заглушці плеєра.
    <section id={id} tabIndex={id ? -1 : undefined} aria-labelledby={titleId} data-now-next="" aria-busy={pending || undefined} data-layout={layout} className={cn(s.section, pending && pend.pending, 'focus:outline-none', className)}>
      <SectionHeader
        id={titleId}
        className={s.head}
        title={title ?? (homeSchedule ? t('homeTitle') : tNav('nowAndNext'))}
        meta={currentOnly || !zoneLabel ? undefined : t(homeSchedule ? 'homeMeta' : 'meta', { zone: zoneLabel })}
        action={
          <div className="flex items-center gap-4">
            {/* Обгортка без власного блока (`display: contents`); у планшеті-альбомі — окремий рядок під заголовком (T2). */}
            {stack && !grid ? null : <span className={s.filterSlot}>{filterControl}</span>}
            {!stack && !loading && visible.length > 0 ? (
              <span className="flex items-center gap-1">
                <CarouselArrow dir="prev" size="md" label={tCarousel('prevEvents')} disabled={!strip.canPrev} onClick={strip.prev} />
                <CarouselArrow dir="next" size="md" label={tCarousel('nextEvents')} disabled={!strip.canNext} onClick={strip.next} />
              </span>
            ) : null}
          </div>
        }
      />
      {stack && !grid ? filterControl : null}
      {lockedMine ? (
        <div role="status" data-row="mine-locked" className={cn(s.lockedBar, stack && s.lockedBarStack)}>
          <Icon name="lock" size={18} className="mt-0.5 shrink-0 text-highlight" />
          <p className={s.lockedText}>{t.rich('mineLockedText', { b: (c) => <b className="font-bold">{c}</b> })}</p>
          <span className={s.lockedActions}>
            {onGetPass ? (
              <Button disabled={!PASS_PROMOTED} variant="coral" compact iconLeft="ticket" data-action="get-pass" onClick={onGetPass}>
                {t('mineLockedGet', { price: formatUsd(passPrice) })}
              </Button>
            ) : null}
            <Button variant="tonal" compact data-action="pass-info" onClick={onScheduleLocked}>
              {t('mineLockedButton')}
            </Button>
          </span>
        </div>
      ) : null}
      {lockedMine ? (
        // Чужі картки — лише тло для пояснення: притемнені й поза Tab / зчитувачем.
        <div inert aria-hidden="true" data-row="mine-locked-cards" className={s.lockedCards}>
          {body}
        </div>
      ) : (
        body
      )}
      {progress ? <FestProgress {...progress} /> : null}
    </section>
  );
}
