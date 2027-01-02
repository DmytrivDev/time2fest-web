'use client';

/**
 * «Ми разом зустріли 2027 рік» - блок головної одразу під першим екраном після свята (рішення власника 2027-01-01), з
 * 2027-01-02 - вітрина під гірляндою. Бачать усі, хто не має паса, поки триває продаж після свята. На гірлянді - штампи
 * людини, з акаунтом чи без нього; якщо штампів немає - п'ять міст свята (`SAMPLE`), і тоді ні числа, ні слова «твій» не
 * показуємо. Обіцяємо тільки те, що пас дає й після свята; події року - власник 2027-01-02, з позначкою «планується».
 */
import NextLink from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { useSession } from '@/lib/api/hooks/auth';
import { useStamps } from '@/lib/api/hooks/passport';
import { useSitePrices } from '@/lib/api/hooks/site';
import { useSitePath } from '@/lib/auth/paths';
import { getData } from '@/lib/data/load';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { formatClock } from '@/lib/i18n/time';
import type { Stamp } from '@/lib/data/types';
import { formatUsd } from '@/lib/offers/format';
import { passportStamps, passportStats, type PassportStamp } from '@/lib/passport/passport';
import { PASS_AFTER, saleOpenAt } from '@/lib/pass/sale';
import { useNow } from '@/lib/time/TimeProvider';
import p from '@/components/prefest/prefest.module.css';
import s from './PassShowcase.module.css';

/** Скільки прапорів на гірлянді: широкий блок - 5, телефон - 4 (зайвий має `data-wide`). */
const MAX = 5;
const PHONE = 4;
/** Міста на гірлянді для тих, у кого штампів немає. */
const SAMPLE: readonly Stamp[] = (
  [
    ['evt_rio-de-janeiro_2027', 'BR'],
    ['evt_buenos-aires_2027', 'AR'],
    ['evt_st-johns_2027', 'CA'],
    ['evt_new-york_2027', 'US'],
    ['evt_mexico-city_2027', 'MX'],
  ] as const
).map(([eventId, countryIso]) => ({ eventId, countryIso, cityName: '', illustrationId: '', grantedAt: 0, presenceSource: 'room' }));
/** Порожні дуги з кожного боку, щоб один-три прапори висіли посередині, а не на розтягнутому дроті. */
const SIDE: Record<number, number> = { 1: 2, 2: 1, 3: 1 };
/** Вогники на дузі: частка ширини й висота на кривій `M0 2Q50 54 100 2`. */
const LIGHTS = [0.1, 0.26, 0.42, 0.58, 0.74, 0.9].map((u) => ({ left: `${u * 100}%`, top: `${(2 * (1 - u) ** 2 + 108 * u * (1 - u) + 2 * u * u + 3).toFixed(1)}px` }));

function Swag() {
  return (
    <>
      <svg className={s.wire} viewBox="0 0 100 34" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 2Q50 54 100 2" fill="none" stroke="#C79A52" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      </svg>
      {LIGHTS.map((x) => (
        <i key={x.left} className={s.light} style={x} aria-hidden="true" />
      ))}
    </>
  );
}

function Garland({ rows, label }: { rows: readonly PassportStamp[]; label: string }) {
  const side = SIDE[rows.length] ?? 0;
  // На телефоні лишаємо не більше чотирьох дуг: спершу зникають крайні порожні, далі найдавніший штамп.
  const empty = (from: 'l' | 'r') =>
    Array.from({ length: side }, (_, i) => (
      <li key={`${from}${i}`} className={s.stop} aria-hidden="true" data-wide={rows.length === 3 || (rows.length === 1 && i === (from === 'l' ? 0 : side - 1)) || undefined}>
        <Swag />
      </li>
    ));
  return (
    <ol className={s.garland} aria-label={label}>
      {empty('l')}
      {rows.map((r, i) => (
        <li key={r.eventId} className={s.stop} data-stop={r.countryIso} data-wide={i < rows.length - PHONE || undefined}>
          <Swag />
          <span className={s.ring} aria-hidden="true">
            <Flag code={r.flagCode} size="lg" decorative />
          </span>
          <span className={s.city}>{r.city}</span>
          <span className={s.time}>{formatClock(r.midnightMs)}</span>
        </li>
      ))}
      {empty('r')}
    </ol>
  );
}

export function PassJourney() {
  const t = useTranslations('offers.journey');
  const now = useNow({ granularity: 'minute' });
  const stamps = useStamps();
  const session = useSession().session;
  const price = formatUsd(useSitePrices().pass);
  const sitePath = useSitePath();
  const [ready, setReady] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- штампи гостя відомі лише в браузері
  useEffect(() => setReady(true), []);
  // Сесія ще невідома - чекаємо: власникові паса блок не має блимнути.
  if (!PASS_AFTER || !ready || !session || session.hasPass || !saleOpenAt(now)) return null;
  const data = getData();
  const rows = passportStamps(stamps, data);
  const { countries } = passportStats(rows, data);
  const guest = !session.user;
  const own = rows.length > 0;
  const shown = (own ? rows : passportStamps(SAMPLE, data)).slice(-MAX);
  const login = guest && !own;
  return (
    <section className={cn(p.sec, p.wrap, s.sec)} aria-labelledby="journey-h" data-block="pass-journey" data-ga-location="journey">
      <div className={s.box}>
        <div className={s.card}>
          <Garland rows={shown} label={t(own ? 'pathLabel' : 'citiesLabel')} />
          <h2 id="journey-h" className={s.title}>
            {t('title')}
          </h2>
          <p className={s.sub} data-empty={!own || undefined}>
            {own ? t('sub', { count: rows.length, countries }) : t('empty')}
          </p>
          {/* Приклади плакатів: прикраса, зміст - у переліку нижче. Готові webp із нашого домену, next/image зайвий. */}
          <div className={s.stage} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.left} src={`/gift/memory/example-paper-${SITE_LOCALE}.webp`} alt="" width={1200} height={849} decoding="async" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.right} src="/gift/memory/example-map.webp" alt="" width={790} height={395} decoding="async" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className={s.main} src={`/gift/memory/example-garland-${SITE_LOCALE}.webp`} alt="" width={1200} height={849} decoding="async" />
          </div>
          <p className={s.ask}>{t(own ? 'ask' : 'askEmpty')}</p>
          <ul className={s.perks}>
            {(['map', 'poster', 'badge', 'next', 'events'] as const).map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ul>
          <div className={s.actions}>
            <NextLink href={`${sitePath('pass')}#buy`} className={s.button} data-main="" data-action="journey-pass">
              <Icon name="ticket" size={18} />
              {t('buy', { price })}
            </NextLink>
            <NextLink href={sitePath(login ? 'login' : 'passport')} className={s.button} data-action={login ? 'journey-login' : 'journey-passport'}>
              <Icon name={login ? 'user' : 'passport'} size={18} />
              {t(login ? 'signIn' : 'passport')}
            </NextLink>
          </div>
          {login ? (
            <div className={s.where}>
              <div>
                <Icon name="user" size={24} />
                <p>
                  <b>{t('accountTitle')}</b>
                  {t('accountText')}
                </p>
              </div>
              <div>
                <Icon name="devices" size={24} />
                <p>
                  <b>{t('deviceTitle')}</b>
                  {t('deviceText')}
                </p>
              </div>
            </div>
          ) : null}
          {guest ? <p className={s.device}>{t(own ? 'deviceStamps' : 'deviceEmpty')}</p> : null}
        </div>
      </div>
    </section>
  );
}
