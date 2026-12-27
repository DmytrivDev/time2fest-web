'use client';

/**
 * «Оцінити» з колонки «Твоя оцінка» на сторінці «Рейтинг святкувань» (власник 2026-11-07): оцінка відкривається на місці
 * чату (на телефоні — шторкою) — листівка святкування, місто й зірки з підтвердженням; після — «Твоя оцінка · Дякуємо!».
 */
import { upperInSite } from '@/lib/i18n/localeTag';
import { useTranslations } from 'next-intl';
import { FlagStrip } from '@/components/passport/FlagStrip';
import { Flag } from '@/components/primitives/Flag';
import { EventStamp } from '@/components/stamp/EventStamp';
import { StampRate } from '@/components/stamp/StampRate';
import { ratingActions, useMyVote } from '@/lib/api/hooks/rating';
import { getData } from '@/lib/data/load';
import s from './rating.module.css';

export const RATE_PANEL_ID = 'O-RATING-RATE';

export function RatePanel({ eventId }: { eventId: string }) {
  const t = useTranslations('ratingPage');
  const tStamp = useTranslations('windows.achievement');
  const stars = useMyVote(eventId);
  const data = getData();
  const e = data.eventsById.get(eventId);
  if (!e) return null;
  const country = data.countriesByIso.get(e.countryIso);
  const city = data.citiesById.get(e.cityId)?.name.uk ?? '';
  return (
    <div className={s.panel} data-rate-panel={eventId}>
      <div className={s.card}>
        <FlagStrip code={country?.flagCode ?? e.countryIso} />
        <EventStamp eventId={eventId} illustrationId={country?.illustrationId ?? 'generic'} stampText={tStamp('stamped', { city: upperInSite(city) })} />
        <div className={s.cardBody}>
          <p className={s.cardCity}>
            <Flag code={country?.flagCode ?? e.countryIso} diameter={20} decorative />
            {city}
          </p>
          <p className={s.cardMeta}>{t('mainCelebration', { country: country?.name.uk ?? '' })}</p>
          <StampRate
            layout="compact"
            ratingLink={false}
            rows={[{ eventId, city }]}
            values={stars !== undefined ? { [eventId]: stars } : {}}
            onRate={(id, v) => void ratingActions.vote(id, v)}
            className={s.cardRate}
          />
        </div>
      </div>
    </div>
  );
}
