'use client';

/**
 * «Ми разом зустріли 2027 рік» - блок головної одразу під першим екраном після свята (рішення власника 2027-01-01), з
 * 2027-01-02 - вітрина під гірляндою. Бачать усі, хто не має паса, поки триває продаж після свята. На гірлянді - штампи
 * людини, з акаунтом чи без нього; якщо штампів немає - п'ять міст свята (`SAMPLE`), і тоді ні числа, ні слова «твій» не
 * показуємо. З пасом на цьому ж місці - «Твої подарунки готові» (`PassOwned`, власник 2027-01-02). Обіцяємо тільки те, що пас дає й після свята; події року - власник 2027-01-02, з позначкою «планується».
 */
import dynamic from 'next/dynamic';
import NextLink from 'next/link';
import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { useSession } from '@/lib/api/hooks/auth';
import { useStamps } from '@/lib/api/hooks/passport';
import { useSitePrices } from '@/lib/api/hooks/site';
import { useSitePath } from '@/lib/auth/paths';
import { getData } from '@/lib/data/load';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { formatUsd } from '@/lib/offers/format';
import { passportStamps, passportStats } from '@/lib/passport/passport';
import { PASS_AFTER, saleOpenAt } from '@/lib/pass/sale';
import { useNow } from '@/lib/time/TimeProvider';
import p from '@/components/prefest/prefest.module.css';
import { Garland, MAX, SAMPLE } from './Garland';
import s from './PassShowcase.module.css';

/** Власникові паса - його подарунки; малювання плаката вантажимо лише йому. */
const PassOwned = dynamic(() => import('./PassOwned').then((m) => m.PassOwned), { ssr: false });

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
  if (!PASS_AFTER || !ready || !session) return null;
  // З пасом продаж ні до чого: подарунки показуємо й після 14 січня.
  if (session.hasPass) return <PassOwned />;
  if (!saleOpenAt(now)) return null;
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
