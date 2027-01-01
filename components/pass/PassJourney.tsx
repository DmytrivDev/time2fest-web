'use client';

/**
 * «Ми разом зустріли 2027 рік» - блок головної одразу під першим екраном після свята (рішення власника 2027-01-01).
 * Бачить лише той, хто має штампи й не має паса, поки триває продаж після свята. Шлях справжній - зі штампів; обіцяємо
 * тільки те, що пас дає й після свята: шлях на мапі, картку, плакат, позначку першого сезону й Новий рік 2027/28.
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
import { formatClock } from '@/lib/i18n/time';
import { formatUsd } from '@/lib/offers/format';
import { passportStamps, passportStats } from '@/lib/passport/passport';
import { PASS_AFTER, saleOpenAt } from '@/lib/pass/sale';
import { useNow } from '@/lib/time/TimeProvider';
import p from '@/components/prefest/prefest.module.css';
import s from './PassJourney.module.css';

/** Скільки зупинок у рядку: десктоп - 5, телефон - 4 (ранніші мають `data-wide`). */
const MAX = 5;
const PHONE = 4;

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
  if (!PASS_AFTER || !ready || !session || session.hasPass || !stamps.length || !saleOpenAt(now)) return null;
  const data = getData();
  const rows = passportStamps(stamps, data);
  if (!rows.length) return null;
  const { countries } = passportStats(rows, data);
  const shown = rows.slice(-MAX);
  return (
    <section className={cn(p.sec, p.wrap, s.sec)} aria-labelledby="journey-h" data-block="pass-journey" data-ga-location="journey">
      <div className={s.card}>
        <div>
          <h2 id="journey-h" className={s.title}>
            {t('title')}
          </h2>
          <p className={s.sub}>{t('sub', { count: rows.length, countries })}</p>
          <ol className={s.path} aria-label={t('pathLabel')}>
            {shown.map((r, i) => (
              <li key={r.eventId} className={s.stop} data-wide={i < shown.length - PHONE || undefined} data-first={i === Math.max(0, shown.length - PHONE) || undefined}>
                <span className={s.ring} aria-hidden="true">
                  <Flag code={r.flagCode} size="md" decorative />
                </span>
                <span className={s.city}>{r.city}</span>
                <span className={s.time}>{formatClock(r.midnightMs)}</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <p className={s.ask}>{t('ask')}</p>
          <ul className={s.perks}>
            <li>
              <Icon name="globe" size={20} />
              {t('map')}
            </li>
            <li>
              <Icon name="passport" size={20} />
              {t('card')}
            </li>
            <li>
              <Icon name="ticket" size={20} />
              {t('extras')}
            </li>
            <li>
              <Icon name="calendar" size={20} />
              {t('next')}
            </li>
          </ul>
          <div className={s.actions}>
            <NextLink href={`${sitePath('pass')}#buy`} className={cn(p.btn, p.btnCoral)} data-action="journey-pass">
              <Icon name="ticket" size={18} />
              {t('buy', { price })}
            </NextLink>
            <NextLink href={sitePath('passport')} className={cn(p.btn, p.btnGhost)} data-action="journey-passport">
              {t('passport')}
            </NextLink>
          </div>
        </div>
      </div>
    </section>
  );
}
