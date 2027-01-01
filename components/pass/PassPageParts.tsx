'use client';

/**
 * Частини сторінки Новорічного пасу без оформлення й без залежностей від входу, оплати й оболонки: герой із квитком і
 * ціною, «Питання й відповіді». Їх бере і `PassPage` (`/pass/`), і передстартовий сайт (`components/prelaunch`), —
 * тому окремим модулем: імпорт `PassPage` тягнув би вхід, сповіщення й меню.
 */
import { PASS_AFTER } from '@/lib/pass/sale';
import { inSiteLocale } from '@/lib/i18n/siteLocale';
import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Icon } from '@/components/primitives/Icon';
import { Reveal } from '@/components/primitives/Reveal';
import { cn } from '@/components/primitives/cn';
import { formatUsd } from '@/lib/offers/format';
import { usePassNight } from '@/lib/api/hooks/auth';
import { useSitePrices } from '@/lib/api/hooks/site';
import { SEASON_VALUES } from '@/lib/prelaunch/season';
import s from './pass.module.css';

const FIREWORKS: Record<'pass' | 'streamer', [at: string, scale: number, color: string][]> = {
  pass: [
    ['60 52', 0.8, '#E8C872'],
    ['150 40', 0.65, '#E8837F'],
    ['194 84', 0.5, '#8CC7C2'],
    ['108 22', 0.35, '#F2EBDD'],
  ],
  streamer: [
    ['56 74', 0.72, '#FCE286'],
    ['114 68', 0.55, '#F2A69B'],
    ['140 46', 0.32, '#F2EBDD'],
  ],
};

const PASS_STARS = [
  [30, 24, 1],
  [120, 18, 1.1],
  [196, 40, 0.9],
  [60, 70, 0.8],
];
/** Осторонь напису: на ньому зірка читається як пляма. */
const STREAMER_STARS = [
  [24, 66, 1],
  [92, 60, 1.1],
  [202, 22, 0.9],
  [148, 82, 0.8],
];

/** Мікрофон на даху - прикмета квитка стрімера. */
function Microphone() {
  return (
    <g transform="translate(184 76.5)">
      <path d="M-18 -4v4a18 18 0 0 0 36 0v-4M0 18V32M-11 32H11" fill="none" stroke="#F2EBDD" strokeWidth="3.2" strokeLinecap="round" />
      <rect x="-11" y="-39" width="22" height="46" rx="11" fill="#FCE286" />
      <path d="M-11 -25h8M-11 -17h8M-11 -9h8M11 -25h-8M11 -17h-8M11 -9h-8" stroke="#6A2C5C" strokeWidth="2.2" />
    </g>
  );
}

/** Знак ефіру на корінці замість зірки. */
function OnAir() {
  return (
    <g transform="translate(275 60)">
      <circle r="6.5" fill="#D93A41" />
      <path
        d="M-9.9 -9.9A14 14 0 0 0 -9.9 9.9M9.9 -9.9A14 14 0 0 1 9.9 9.9M-16.3 -16.3A23 23 0 0 0 -16.3 16.3M16.3 -16.3A23 23 0 0 1 16.3 16.3"
        fill="none"
        stroke="#D93A41"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
    </g>
  );
}

/** Квиток пасу (той самий малюнок, що на дошках): небо з феєрверками, місто, корінець «СЕЗОН 2026/27». */
export function TicketArt({
  brand = 'TIME2FEST · 2026/27',
  title = inSiteLocale({ uk: 'НОВОРІЧНИЙ ПАС', en: 'NEW YEAR PASS', es: 'PASE DE AÑO NUEVO', fr: 'PASS NOUVEL AN' }),
  season = inSiteLocale({ uk: 'СЕЗОН', en: 'SEASON', es: 'TEMPORADA', fr: 'SAISON' }),
  seasonValue = '2026/27',
  streamer = false,
}: { brand?: string; title?: string; season?: string; seasonValue?: string; /** Квиток «Пас для стрімера»: інше небо, мікрофон, знак ефіру на корінці. */ streamer?: boolean }) {
  const sky = streamer ? 'streamer-sky' : 'pass-sky';
  return (
    <svg viewBox="0 0 320 150" className={s.heroArt} aria-hidden="true" focusable="false">
      <defs>
        <g id="pass-fw">
          <circle r="15" fill="none" stroke="currentColor" strokeWidth="13" strokeDasharray="1.4 6.5" />
          <circle r="26" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="0.1 6.7" />
          <circle r="2.6" fill="currentColor" />
        </g>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={streamer ? '#2A1743' : '#1B2142'} />
          {streamer ? <stop offset="0.55" stopColor="#6A2C5C" /> : null}
          <stop offset="1" stopColor={streamer ? '#C4574F' : '#5A3F5E'} />
        </linearGradient>
        <clipPath id="pass-art">
          <rect x="10" y="10" width="208" height="130" rx="8" />
        </clipPath>
      </defs>
      <path
        d="M12 0 H218 a12 12 0 0 0 24 0 H308 a12 12 0 0 1 12 12 V138 a12 12 0 0 1 -12 12 H242 a12 12 0 0 0 -24 0 H12 a12 12 0 0 1 -12 -12 V12 a12 12 0 0 1 12 -12 Z"
        fill="#EFE7D6"
      />
      <g clipPath="url(#pass-art)">
        <rect x="10" y="10" width="208" height="130" fill={`url(#${sky})`} />
        <g fill="#F2EBDD" opacity="0.7">
          {(streamer ? STREAMER_STARS : PASS_STARS).map(([cx, cy, r]) => (
            <circle key={cx} cx={cx} cy={cy} r={r} />
          ))}
        </g>
        {FIREWORKS[streamer ? 'streamer' : 'pass'].map(([at, scale, color]) => (
          <use key={at} href="#pass-fw" transform={`translate(${at}) scale(${scale})`} style={{ color }} />
        ))}
        <g fill={streamer ? '#2A1E45' : '#2C3454'}>
          {[
            [10, 118, 18, 22],
            [30, 110, 12, 30],
            [44, 120, 16, 20],
            [62, 104, 10, 36],
            [74, 116, 20, 24],
            [96, 108, 14, 32],
            [112, 98, 8, 42],
            [122, 114, 18, 26],
            [142, 106, 12, 34],
            [156, 118, 20, 22],
            [178, 110, 12, 30],
            [192, 120, 26, 20],
          ].map(([x, y, w, h]) => (
            <rect key={x} x={x} y={y} width={w} height={h} />
          ))}
        </g>
        {streamer ? <Microphone /> : null}
      </g>
      <text x="24" y={streamer ? 30 : 40} fontFamily="Manrope, sans-serif" fontSize="9" fontWeight="700" letterSpacing="1.6" fill="#F2EBDD" opacity="0.85">
        {brand}
      </text>
      <text x="24" y="132" fontFamily="Manrope, sans-serif" fontSize="17" fontWeight="700" fill="#FCE286">
        {title}
      </text>
      <path d="M230 18 V132" stroke="#B9AE9C" strokeWidth="1.6" strokeDasharray="3 4" />
      {streamer ? (
        <OnAir />
      ) : (
        <path d="M275 44 l5.5 12 l13 1.5 l-9.8 8.8 l2.8 12.8 l-11.5 -6.6 l-11.5 6.6 l2.8 -12.8 l-9.8 -8.8 l13 -1.5 Z" fill="#D93A41" />
      )}
      <text x="275" y="102" textAnchor="middle" fontFamily="Manrope, sans-serif" fontSize="11" fontWeight="700" letterSpacing="1" fill="#2A2620">
        {season}
      </text>
      <text x="275" y="118" textAnchor="middle" fontFamily="Manrope, sans-serif" fontSize="9" fontWeight="600" fill="#6A6254">
        {seasonValue}
      </text>
    </svg>
  );
}

/**
 * `priceLabel` — ціна міткою біля назви «Новорічний пас» (передстартовий сайт, рішення власника 2026-12-02), а не окремим
 * рядком під нею; мітка — того ж вигляду, що «Пас активний».
 */
export function Hero({ active, ticket, priceLabel = false }: { active: boolean; ticket?: Parameters<typeof TicketArt>[0]; priceLabel?: boolean }) {
  const passPrice = useSitePrices().pass;
  const t = useTranslations('pass.page');
  const night = usePassNight();
  const title = (
    <h1 id="pass-title" className={s.title}>
      {t('title')}
    </h1>
  );
  return (
    <section aria-labelledby="pass-title" className={cn(s.gold, s.hero)} data-block="pass-hero">
      <TicketArt {...ticket} />
      <div className={s.heroText}>
        {priceLabel && !active ? (
          <div className={s.titleRow}>
            {title}
            <span className={cn(s.activePill, s.pricePill)} data-row="price">
              {formatUsd(passPrice)}
            </span>
          </div>
        ) : (
          title
        )}
        {active ? (
          <span className={s.activePill} data-row="active">
            ✓ {t('active')}
          </span>
        ) : priceLabel ? null : (
          <span className={s.price}>{formatUsd(passPrice)}</span>
        )}
        <span className={s.priceNote}>{active ? (night ? t('activeNight', { night }) : t('activeNote')) : t('priceNote', SEASON_VALUES)}</span>
        <p className={s.lead}>{t('lead')}</p>
      </div>
    </section>
  );
}

// Питання 2 («А якщо я займу місце в «Першому ряду»?») прибрано разом із рядом (рішення 2026-11-12).
// Питання про подарунок після свята не показуємо: подарувати пас тоді вже не можна (власник 2027-01-01).
export const PASS_FAQ: readonly number[] = PASS_AFTER ? [1, 3] : [1, 3, 4];

export function Faq() {
  const t = useTranslations('pass.faq');
  const uid = useId();
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section aria-labelledby={`${uid}-faq`} className={s.faq}>
      <h2 id={`${uid}-faq`} className={s.faqTitle}>
        {t('title')}
      </h2>
      <div className={s.faqGrid}>
        {PASS_FAQ.map((n) => {
          const expanded = open === n;
          return (
            <div key={n} className={s.faqItem}>
              <h3>
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`${uid}-a${n}`}
                  className={cn('t2f-focus', s.faqBtn)}
                  onClick={() => setOpen(expanded ? null : n)}
                >
                  <span>{t(`q${n}`)}</span>
                  <Icon name="chevron-down" size={18} strokeWidth={2} />
                </button>
              </h3>
              <Reveal open={expanded} id={`${uid}-a${n}`}>
                <p className={s.faqAnswer}>{t(`a${n}`, SEASON_VALUES)}</p>
              </Reveal>
            </div>
          );
        })}
      </div>
    </section>
  );
}
