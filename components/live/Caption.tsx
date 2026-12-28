'use client';

/**
 * Підпис під плеєром (C1: CaptionRow1–3) — три рядки за фазою з `lib/engine/captionPhase`:
 * 1) позначка «Наживо» + таймер («до півночі 00:22:15» / «далі через 0:59»); після півночі на місці таймера — рік, що
 *    настав («Новий рік 2027», рішення власника 2026-11-14), той самий рядок і той самий кегль — без стрибка; ефір — не довше
 *    5 хв, далі «до наступної півночі 00:55:00»; десктоп, головна — «Новий рік у Франції» (рішення власника 2026-12-27);
 * 2) назва події-посилання «Лондон · Біг-Бен ›» (на сторінку країни);
 * 3) «Велика Британія · північ о 02:00 за вашим часом» → «Велика Британія зустріла Новий рік» (`metPhrase`, рід країни)
 *    → «Далі: Азорські острови».
 * Нових смуг між фазами немає: змінюються лише таймер і рядок 3. Назви — лише в називному відмінку.
 * Остання хвилина до півночі зі штампом (дошки `Desk-Stamp-Header` / `Phone-Stamp-Header`, 2026-11-12): десктоп — у рядку 1
 * замість «Зараз дивляться…» золота підказка «Будь тут опівночі — отримаєш штамп: Франція»; телефон — у рядку під відео
 * два рядки «Будь тут опівночі —» / «отримаєш штамп: Франція» і відлік праворуч. Опівночі підказка зникає.
 * Той самий рядок (рішення власника 2026-11-13): людина сама обрала іншу трансляцію поясу, а головне святкування почалось —
 * «Головне святкування почалось · Перемкнути» (`notice`). Десктоп — у рядку 1 на місці «Зараз дивляться…»; телефон — два
 * рядки «Головне святкування» / «почалось · Перемкнути» в рядку часу тієї самої висоти, увесь блок — одна кнопка.
 */
import NextLink from 'next/link';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/primitives/Badge';
import { cn } from '@/components/primitives/cn';
import { Flag } from '@/components/primitives/Flag';
import type { City, Country, Ms } from '@/lib/data/types';
import { arrivedYear, type CaptionMode, type CaptionPhase } from '@time2fest/rules/time';
import { joinNamesUk, metPhrase } from '@/lib/engine/metPhrase';
import { formatAgo, formatClock, formatCountdown, formatShortCountdown } from '@/lib/i18n/time';
import { Icon } from '@/components/primitives/Icon';
import { Tooltip } from '@/components/primitives/Tooltip';
import air from './airHint.module.css';
import home from './home.module.css';

export interface CaptionPlace {
  /** Північ події, мс epoch UTC. */
  midnightMs: Ms;
  city: Pick<City, 'name' | 'landmark'> | undefined;
  country: Pick<Country, 'name' | 'gender'> & Partial<Pick<Country, 'flagCode'>> | undefined;
  /** Сторінка країни. */
  href: string | null;
  /** Зсув пояса події від UTC, хв — рік, що настав опівночі («Новий рік 2027»). */
  offsetMinutes?: number;
}

/** «Лондон зустрічає Новий рік · Перемкнути»: `many` — назва місця в множині. */
export interface AirHint {
  place: string;
  many: boolean;
  onSwitch(): void;
}

export interface CaptionProps {
  phase: CaptionPhase;
  current: CaptionPlace;
  next?: CaptionPlace | null;
  /** Позначка «Наживо» (є відео в ефірі). */
  live?: boolean;
  /** «Перевірено» (десктоп): джерело перевірене власником. */
  verified?: boolean;
  /** Часовий пояс глядача (тести, історії); типово — пояс браузера. */
  timeZone?: string;
  /** id заголовка блоку плеєра (сюди повертається фокус після закриття вікон). */
  titleId?: string;
  /**
   * `remote` — сторінка країни (пульт): сама не переходить; після півночі «Запис» і «північ була 40 хв тому»
   * на місці таймера, рядок 3 — «Франція зустріла Новий рік · далі: Велика Британія о 02:00».
   */
  mode?: CaptionMode;
  /** Назва рядка 2 замість «Місто · пам’ятка» (пульт: назва вибраної трансляції). */
  title?: string;
  /** Десктоп, головна: «Новий рік у Франції» замість «Новий рік 2027»; без форми «у країні» — рік, як і був. */
  yearIn?: string | undefined;
  /**
   * Назви, для яких тримати місце в рядку назви (сторінка країни, телефон): «Відео | Відлік» міняє назву, а рядок дій під нею
   * не зсувається, хоч би одна з назв була на два рядки.
   */
  titleReserve?: readonly string[];
  /** «Зараз на Time2Fest N людей» (рядок 1, від 768 px); без числа рядка немає. */
  watchers?: number;
  /** Остання хвилина до півночі зі штампом: країна для підказки «Будь тут опівночі — отримаєш штамп: …». */
  stampHint?: string | null;
  /** «Головне святкування почалось · Перемкнути» (2026-11-13); підказка про штамп старша — сторінка не передає обидва. */
  notice?: { place: string; onSwitch(): void } | null;
  /** Підказка ефіру: комп'ютер — у рядку статусу біля «Поділитися», телефон — на місці рядка 3 (висота та сама). */
  airHint?: AirHint | null;
  /** Від 768 px праворуч від таймера (`Desk-Cookies-Wide`: «Показати чат», коли чат сховано). */
  aside?: ReactNode;
  /** «Поділитися» — іконка в рядку статусу над назвою (десктоп) чи біля назви (телефон, сторінка країни). */
  onShare?: () => void;
  /** Телефон: іконка біля назви — лише сторінка країни (на головній вона в рядку дій). */
  shareInTitle?: boolean;
  /** `bar` — один рядок над вкладкою «Чат» на телефоні (`Phone-Chat`); `lead` — що стоїть ліворуч (кнопка звуку). */
  variant?: 'full' | 'bar' | 'title';
  lead?: ReactNode;
  /** Рядок 3 для зчитувача в `bar` (вимкнено, коли блок назви з тим самим рядком стоїть поруч). */
  srRow3?: boolean;
  className?: string;
}

/** Остання хвилина до півночі, поки йде відео: цифри розмиті (відео відстає — нуль таймера випередив би північ на відео). */
export const BLUR_FROM_MS = 60_000;

/**
 * Цифри таймера. Коли `veiled` — розмиті, поверх них пігулка «Показати», і підказка про затримку відео (правка власника
 * 2026-10-31: лише коли трансляція справді йде; відлік без відео не розмивається). Натискання показує таймер до кінця події.
 */
export function TimerDigits({ digits, veiled, className, hint }: { digits: string; veiled: boolean; className?: string; hint: boolean }) {
  const t = useTranslations('player');
  const [shown, setShown] = useState(false);
  const plain = (
    <span aria-hidden="true" className={className}>
      {digits}
    </span>
  );
  if (!veiled) return plain;
  // Після натискання підказка гасне (правка власника 2026-10-31).
  return (
    <span className={home.veilWrap}>
      {shown ? (
        // та сама будова, що й у кнопки, — інакше висота рядка міняється на пару пікселів
        <span className={home.veilBtn}>
          <span aria-hidden="true" className={cn(className, home.veiled, home.unveiled)}>
            {digits}
          </span>
        </span>
      ) : (
        // ліворуч від таймера: видно без прокрутки й ніколи не лягає на відео (ІНВ 5.6, правила YouTube)
        <Tooltip content={t('timerVeilTip')} side="left" align="start" avoidCollisions={false}>
          <button type="button" aria-label={t('timerReveal')} data-timer-veiled="" onClick={() => setShown(true)} className={cn('t2f-focus', home.veilBtn)}>
            <span aria-hidden="true" className={cn(className, home.veiled)}>
              {digits}
            </span>
          </button>
        </Tooltip>
      )}
      {hint ? (
        <span aria-hidden="true" data-veil-hint={shown ? 'gone' : 'on'} className={cn(home.veilHint, shown && home.veilHintGone)}>
          <span className={home.veilPill}>
            <Icon name="eye" size={14} />
            {t('timerVeilHint')}
          </span>
        </span>
      ) : null}
    </span>
  );
}

/** Кругла іконка «Поділитися» (п. 16): 28 px, зона дотику 44 px — через `::before` у стилі. */
function ShareIcon({ onShare, className }: { onShare: () => void; className: string }) {
  const t = useTranslations('player');
  return (
    <button type="button" aria-label={t('shareStream')} data-action="share-stream" onClick={onShare} className={cn('t2f-focus t2f-transition', className)}>
      <Icon name="share" size={16} strokeWidth={2} />
    </button>
  );
}

/** «Лондон · Біг-Бен» або просто «Азорські острови». */
export function eventTitle(city: CaptionPlace['city']): string {
  if (!city) return '';
  return city.landmark?.uk ? `${city.name.uk} · ${city.landmark.uk}` : city.name.uk;
}

function useSpoken() {
  const t = useTranslations('primitives.countdown');
  const tp = useTranslations('player');
  return (ms: number) => {
    const totalSec = Math.max(0, Math.ceil(ms / 1_000));
    if (totalSec === 0) return t('spokenZero');
    // Остання хвилина — секундами; далі — до хвилини вгору (зчитувач не читає щосекунди: `role="timer"` без live).
    if (totalSec < 60) return tp('secondsSpoken', { seconds: totalSec });
    const totalMinutes = Math.ceil(totalSec / 60);
    return t('spoken', {
      days: Math.floor(totalMinutes / 1440),
      hours: Math.floor((totalMinutes % 1440) / 60),
      minutes: totalMinutes % 60,
    });
  };
}

export function Caption({
  phase,
  current,
  next,
  live = false,
  verified = false,
  timeZone,
  titleId,
  mode = 'broadcast',
  title: titleProp,
  yearIn,
  titleReserve,
  watchers,
  stampHint = null,
  notice = null,
  airHint = null,
  aside,
  onShare,
  shareInTitle = false,
  variant = 'full',
  lead,
  srRow3 = true,
  className,
}: CaptionProps) {
  const t = useTranslations('player');
  const tc = useTranslations('country.caption');
  const tMet = useTranslations('met');
  const tBadge = useTranslations('primitives.badge');
  const spoken = useSpoken();

  const r1 = phase.row1Right;
  const timer =
    r1.kind === 'countdown' || r1.kind === 'handover' || r1.kind === 'next-midnight'
      ? {
          label: r1.kind === 'countdown' ? t('timerUntil') : r1.kind === 'next-midnight' ? t('timerUntilNext') : t('timerNext'),
          digits: r1.kind === 'handover' ? formatShortCountdown(r1.ms) : formatCountdown(r1.ms),
          ms: r1.ms,
        }
      : null;

  // Після півночі — рік, що настав, на місці таймера (рішення 2026-11-14).
  const year = r1.kind === 'year' ? arrivedYear(current.midnightMs, current.offsetMinutes) : null;

  // Розмиття — лише відлік до півночі, поки грає відео; ключ — північ події (нова подія — знову розмито).
  const veiled = live && r1.kind === 'countdown' && r1.ms > 0 && r1.ms <= BLUR_FROM_MS;
  const veilKey = current.midnightMs;
  const ago = r1.kind === 'ago' ? r1.ms : null;
  const tzOpts = timeZone ? { timeZone } : {};

  const countryName = current.country?.name.uk ?? '';
  let row3: string;
  switch (phase.row3.kind) {
    case 'midnight-at':
      row3 = t('lineBefore', { country: countryName, time: formatClock(current.midnightMs, tzOpts) });
      break;
    case 'met':
    case 'met-and-next': {
      if (!current.country) {
        row3 = '';
        break;
      }
      const p = metPhrase(current.country);
      row3 = p.kind === 'single' ? tMet('single', p.params) : p.kind === 'multi' ? tMet('multi', { names: joinNamesUk(p.params.names) }) : tMet('fallback', p.params);
      if (phase.row3.kind === 'met-and-next' && next) {
        const place = next.country?.name.uk ?? next.city?.name.uk ?? '';
        row3 = tc('metAndNext', { met: row3, place, time: formatClock(next.midnightMs, tzOpts) });
      }
      break;
    }
    case 'next':
      row3 = t('lineNext', { place: next?.city?.name.uk ?? '' });
      break;
  }

  const title = titleProp ?? eventTitle(current.city);
  // Прапор країни перед назвою трансляції (правка власника 2026-11-05): видно, де саме йде трансляція; висоту рядка не змінює.
  const flag = current.country?.flagCode ? (
    <span className={home.titleFlag}>
      <Flag code={current.country.flagCode} size="md" decorative />
    </span>
  ) : null;
  // Пульт: ми вже на сторінці країни — назва не посилання.
  const href = mode === 'remote' ? null : current.href;

  // Телефон, вкладка «Чат» (`Phone-Chat`): один рядок 48 px — звук · «Лондон · до півночі 00:22:15» · «Наживо».
  if (variant === 'bar') {
    // Підказка про штамп чи «Головне святкування почалось» займає місце назви: висота рядка та сама.
    const hinted = !!stampHint || !!notice;
    return (
      <div data-caption="" data-phase={phase.id} data-caption-variant="bar" className={cn(home.bar, className)}>
        {lead}
        {stampHint ? (
          // Підказка двома рядками на місці «Париж · до півночі»; назва лишається для зчитувача.
          <p data-stamp-hint="" className={home.barHint}>
            <span className={home.barHintLead}>{t('stampHintLead')}</span>{' '}
            <span className={home.barHintTail}>{t('stampHintTail', { country: stampHint })}</span>
          </p>
        ) : notice ? (
          // Увесь блок двох рядків — одна кнопка на всю висоту рядка (ціль ≥ 44 px), назва лишається для зчитувача.
          <button type="button" data-main-live="" onClick={notice.onSwitch} className={cn('t2f-focus t2f-press', home.barHint, home.barNotice)}>
            <span className={home.barHintLead}>{t('mainLiveLead')}</span>
            <span className={home.barHintTail}>
              {t('mainLiveTail')} <span aria-hidden="true">›</span>
            </span>
          </button>
        ) : null}
        <div className={cn(home.barText, hinted && home.barTextHint)}>
          <h2 id={titleId} tabIndex={-1} className={cn(home.barTitle, hinted && 'sr-only', 'focus:outline-none')}>
            {current.country?.flagCode ? (
              <span className={home.titleFlag}>
                <Flag code={current.country.flagCode} size="sm" decorative />
              </span>
            ) : null}
            {/* Місто тієї трансляції, що грає («Гамбург · порт» → «Гамбург»), інакше місто події. */}
            {(titleProp ? titleProp.split(' · ')[0] : undefined) || current.city?.name.uk || title} <span className={home.barDot}>·</span>
          </h2>
          {timer ? (
            // Цифри не стискаються ніколи: на вузькому рядку першим скорочується підпис «до півночі», потім назва
            // міста (перевірка сайту 2026-11-09, B01). Обгортка `display: contents` — підпис і цифри лишаються одним
            // таймером для тестів і зчитувача, а в рядку стоять окремими елементами.
            <span role="timer" aria-live="off" aria-label={`${timer.label}: ${veiled ? t('timerVeilSpoken') : spoken(timer.ms)}`} data-caption-timer={r1.kind} className={home.barTimerWrap}>
              <span aria-hidden="true" className={cn(home.barLabel, hinted && 'sr-only')}>
                {r1.kind === 'next-midnight' ? t('timerUntilNextShort') : timer.label}
              </span>
              <span className={home.barClock}>
                <TimerDigits key={veilKey} digits={timer.digits} veiled={veiled} className={cn(home.barDigits, stampHint && home.barDigitsHint)} hint={false} />
              </span>
            </span>
          ) : year !== null ? (
            // Після півночі — рік на місці таймера: ті самі підпис і цифри, висота рядка та сама.
            <span data-caption-year={year} className={home.barTimerWrap}>
              <span className={cn(home.barLabel, hinted && 'sr-only')}>{t('timerYear')}</span>
              <span className={home.barClock}>
                <span className={home.barDigits}>{year}</span>
              </span>
            </span>
          ) : (
            <span aria-hidden="true" className={home.barTimer}>
              {row3}
            </span>
          )}
        </div>
        {/* Рядок 3 лишається для зчитувача (і подій ефіру), навіть коли видно таймер. */}
        {srRow3 ? (
          <p data-caption-row3={phase.row3.kind} role={phase.row3.kind === 'next' ? 'status' : undefined} className="sr-only">
            {row3}
          </p>
        ) : null}
        {/* Планшет-портрет (`Tab-P-New`): «Дивляться люди з 140 країн» праворуч у рядку; на телефоні сховано CSS. */}
        {watchers && !hinted ? (
          <span aria-hidden="true" data-bar-watchers="" className={home.barWatchers}>
            <Icon name="globe" size={14} strokeWidth={2} />
            {t('peopleNowShort', { count: watchers })}
          </span>
        ) : null}
        {/* Підказка займає місце позначки «Наживо» (дошка `Phone-Stamp-Header`, кадр 1). */}
        {live && ago === null && !hinted ? (
          <Badge variant="live" still>
            {tBadge('live')}
          </Badge>
        ) : null}
      </div>
    );
  }

  const titleOnly = variant === 'title';
  const airPill = airHint ? (
    <button type="button" data-air-hint="" onClick={airHint.onSwitch} className={cn('t2f-focus t2f-press', air.pill)}>
      <span className={air.text}>{t('airMeets', { place: airHint.place, many: airHint.many ? 'yes' : 'no' })}</span>
      <span className={air.switch}>{t('mainLiveSwitch')}</span>
    </button>
  ) : null;
  const ghosts = titleOnly && titleReserve ? [...new Set(titleReserve)].filter((other) => other && other !== title) : [];
  return (
    <div data-caption={titleOnly ? 'title' : ''} data-phase={phase.id} className={cn(home.caption, titleOnly && home.captionTitleOnly, className)}>
      {titleOnly ? null : <div className={home.badges}>
        {live && ago === null ? (
          <Badge variant="live" still>
            {tBadge('live')}
          </Badge>
        ) : null}
        {/* «Запис» — лише коли відео є; без трансляції після півночі позначки немає (сцена відліку — не запис). */}
        {ago !== null && live ? (
          <span data-caption-recording="" className="inline-flex">
            <Badge variant="recording">{tc('recording')}</Badge>
          </span>
        ) : null}
        {verified ? (
          <span className={cn(home.badgeItem, home.deskItem)}>
            <Icon name="check" size={14} strokeWidth={2.2} />
            {tBadge('verifiedShort')}
          </span>
        ) : null}
        {stampHint ? (
          <span data-stamp-hint="" className={cn(home.badgeItem, home.deskItem, home.stampHint)}>
            <Icon name="stamp" size={16} strokeWidth={2} />
            {t('stampHint', { country: stampHint })}
          </span>
        ) : notice ? (
          <span data-main-live="" className={cn(home.badgeItem, home.deskItem, home.stampHint)}>
            <Icon name="broadcast-live" size={16} strokeWidth={2} />
            {t('mainLive')}
            <span aria-hidden="true">·</span>
            <button type="button" onClick={notice.onSwitch} className={cn('t2f-focus t2f-press', home.noticeBtn)}>
              {t('mainLiveSwitch')}
            </button>
          </span>
        ) : watchers ? (
          <span className={cn(home.badgeItem, home.deskItem)}>
            <Icon name="globe" size={14} strokeWidth={2} />
            {t('peopleNow', { count: watchers })}
          </span>
        ) : null}
        {phase.flags.delayNotice ? <span>{t('delayNote')}</span> : null}
        {airPill ? <span className={air.desk}>{airPill}</span> : null}
        {onShare ? <ShareIcon onShare={onShare} className={home.shareStatus ?? ''} /> : null}
      </div>}
      {titleOnly && onShare && shareInTitle ? <ShareIcon onShare={onShare} className={home.shareTitle ?? ''} /> : null}
      <h2 id={titleId} tabIndex={-1} className={cn(home.title, titleOnly && onShare && shareInTitle && home.titleShare, ghosts.length > 0 && home.titleStack, 'focus:outline-none')}>
        {href ? (
          <NextLink href={href} className="t2f-focus t2f-transition rounded-sm">
            {flag}
            {title}
            <span aria-hidden="true" className="text-text-secondary">
              {' ›'}
            </span>
          </NextLink>
        ) : (
          <span>
            {flag}
            {title}
          </span>
        )}
        {ghosts.map((other) => (
          // Текст - у псевдоелементі: у розмітці (пошук, зчитувач, тести) назва лише одна, справжня.
          <span key={other} aria-hidden="true" data-title={other} className={home.titleGhost}>
            {flag}
          </span>
        ))}
      </h2>
      <p data-caption-row3={phase.row3.kind} role={phase.row3.kind === 'next' ? 'status' : undefined}
        className={cn(home.sub, (phase.row3.kind === 'met' || phase.row3.kind === 'met-and-next') && home.subMet, titleOnly && airPill && 'sr-only')}
      >
        {phase.row3.kind === 'next' ? (
          <>
            {t('lineNextLabel')} <strong className="font-semibold text-text">{next?.city?.name.uk ?? ''}</strong>
          </>
        ) : (
          row3
        )}
      </p>
      {titleOnly && airPill ? <span className={home.sub}><span className={air.phone}>{airPill}</span></span> : null}
      {timer && !titleOnly ? (
        <span role="timer" aria-live="off" aria-label={`${timer.label}: ${veiled ? t('timerVeilSpoken') : spoken(timer.ms)}`} data-caption-timer={r1.kind} className={home.timer}>
          <span aria-hidden="true" className={home.timerLabel}>
            {timer.label}
          </span>{' '}
          <TimerDigits key={veilKey} digits={timer.digits} veiled={veiled} className={home.timerDigits} hint />
        </span>
      ) : null}
      {year !== null && !titleOnly ? (
        // Після півночі — рік, що настав, у тому самому місці й кеглі, що й таймер (рішення 2026-11-14).
        <span data-caption-year={year} className={home.timer}>
          {yearIn ? (
            <span className={home.yearIn}>{yearIn}</span>
          ) : (
            <>
              <span className={home.timerLabel}>{t('timerYear')}</span> <span className={home.timerDigits}>{year}</span>
            </>
          )}
        </span>
      ) : null}
      {ago !== null && !titleOnly ? (
        <span data-caption-ago="" className={home.ago}>
          {tc('ago', { ago: formatAgo(ago) })}
        </span>
      ) : null}
      {aside && !titleOnly ? <div className={home.aside}>{aside}</div> : null}
    </div>
  );
}
