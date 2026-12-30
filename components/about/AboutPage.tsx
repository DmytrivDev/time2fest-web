'use client';

/**
 * «Про нас» `/about/` в обох статусах сайту (макет B, вибір власника 2026-12-30): заголовок, цифри й ролик, далі стрічка
 * «за північчю» - вісім зупинок від Кірітіматі до Нью-Йорка, біля кожної своя можливість сайту; остання - Новорічний пас.
 * Час і дата зупинок - у поясі відвідувача. Вікна кімнати, режиму вечірки, чату й гри намальовано розміткою: мовою
 * сторінки, з часом відвідувача, без знімків, що старіють.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { usePrefest } from '@/components/prefest/PrefestContext';
import { PromoVideo } from '@/components/prefest/PromoVideo';
import { cn } from '@/components/primitives/cn';
import { Icon, type IconName } from '@/components/primitives/Icon';
import siteJson from '@/data/prelaunch/site.json';
import { clock, dayMonth } from '@/lib/prefest/format';
import { SEASON_VALUES, SEASON_YEAR } from '@/lib/prelaunch/season';
import type { AboutCity, AboutMedia, AboutScene } from '@/lib/scene/aboutMedia';
import { PREFEST } from '@/lib/site/status';
import { useViewerZoneKnown } from '@/lib/time/TimeProvider';
import p from '@/components/prefest/prefest.module.css';
import s from './aboutJourney.module.css';

const dec31 = (hour: number) => Date.UTC(SEASON_YEAR - 1, 11, 31, hour);

/** Північ міста й прапор країни, у порядку свята. */
const STOPS: Record<AboutCity, { iso: string; at: number }> = {
  kiritimati: { iso: 'KI', at: dec31(10) },
  sydney: { iso: 'AU', at: dec31(13) },
  tokyo: { iso: 'JP', at: dec31(15) },
  dubai: { iso: 'AE', at: dec31(20) },
  kyiv: { iso: 'UA', at: dec31(22) },
  london: { iso: 'GB', at: dec31(24) },
  'rio-de-janeiro': { iso: 'BR', at: dec31(27) },
  'new-york': { iso: 'US', at: dec31(29) },
};
const ROOM = ['sydney', 'tokyo', 'dubai', 'london'] as const satisfies readonly (AboutCity & AboutScene)[];
const PARTY_NEXT = ['dubai', 'kyiv', 'london', 'rio-de-janeiro'] as const;
const CHAT = [
  { iso: 'JP', name: 'Aiko', text: 'msg1' },
  { iso: 'BR', name: 'Lucas', text: 'msg2' },
  { iso: 'US', name: 'Jake', text: 'msg3' },
] as const;
const STAMPS = ['au', 'jp', 'fr'] as const;
const PERKS = ['i2', 'i1', 'i3', 'i5', 'i4'] as const;

function Flag({ iso, className }: { iso: string; className?: string | undefined }) {
  // eslint-disable-next-line @next/next/no-img-element -- статичний експорт
  return <img src={`/flags/round/${iso.toLowerCase()}.svg`} alt="" width={24} height={24} loading="lazy" className={cn(s.flag, className)} />;
}

function Eye({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <p className={s.eye}>
      <Icon name={icon} size={16} />
      {children}
    </p>
  );
}

function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <NextLink href={href} className={cn('t2f-focus', s.more)}>
      {children}
      <Icon name="chevron-right" size={16} />
    </NextLink>
  );
}

export function AboutPage({ media }: { media: AboutMedia }) {
  const t = useTranslations('prelaunch.about');
  const tPass = useTranslations('prefest.pass');
  const tWhat = useTranslations('prefest.what');
  const tHome = useTranslations('prelaunch.home');
  const tHead = useTranslations('prelaunch.header');
  const tHero = useTranslations('prefest.hero');
  const { site } = usePrefest();
  // Час зупинок - за поясом відвідувача: сторінка перемальовується, щойно він відомий.
  useViewerZoneKnown();
  const href = (path: string) => site?.href(path) ?? path;
  const locale = site?.locale ?? 'en';
  const video = site?.media[`video:what:${locale}`] ?? site?.media['video:what'];

  const scene = (key: AboutScene, sizes: string) => {
    const { src, srcSet } = media.scenes[key];
    // eslint-disable-next-line @next/next/no-img-element -- статичний експорт, свій srcset
    return <img src={src} {...(srcSet ? { srcSet, sizes } : {})} alt="" loading="lazy" decoding="async" />;
  };
  const stop = (city: AboutCity, body: ReactNode) => (
    <li className={s.stop} data-stop={city}>
      <div className={s.rail}>
        <time className={s.time} dateTime={new Date(STOPS[city].at).toISOString()}>
          {clock(STOPS[city].at)}
        </time>
        <span className={s.city}>
          <Flag iso={STOPS[city].iso} />
          {media.cities[city]}
        </span>
        <span className={s.day}>{dayMonth(STOPS[city].at)}</span>
      </div>
      <div className={s.body}>{body}</div>
    </li>
  );

  return (
    <div className={cn(p.wrap, s.page)}>
      <div className={s.top}>
        <div>
          <h1 className={s.h1}>{t('title')}</h1>
          <p className={s.lead}>{t('lead')}</p>
          <ul className={s.facts}>
            {(['factZones', 'factHours', 'factCountries'] as const).map((k) => (
              <li key={k}>{t.rich(k, { b: (c) => <b>{c}</b> })}</li>
            ))}
          </ul>
        </div>
        {video ? (
          <PromoVideo
            className={s.video}
            src={video.src}
            poster={video.poster}
            duration={video.duration}
            title={tWhat('videoTitle')}
            playLabel={tWhat('coverLong')}
            playLabelShort={tWhat('coverShort')}
          />
        ) : null}
      </div>

      <div className={s.intro}>
        <h2 className={s.h2}>{t('introTitle')}</h2>
        <p className={s.sub}>{t('introText')}</p>
      </div>

      <ol className={s.stops}>
        {stop(
          'kiritimati',
          <div className={s.panel}>
            <div>
              <Eye icon="globe">{t('mapEye')}</Eye>
              <h2 className={s.h2}>{t('mapTitle')}</h2>
              <p className={s.sub}>{t('mapText')}</p>
            </div>
            <picture>
              <source media="(max-width: 767.98px)" srcSet="/media/about/map-sm.webp" />
              { }
              <img src="/media/about/map.webp" alt={t('mapAlt')} width={1300} height={588} loading="lazy" decoding="async" className={cn(s.shot, s.map)} />
            </picture>
          </div>,
        )}
        {stop(
          'sydney',
          <div className={s.scenic}>
            {scene('sydney', '(max-width: 767.98px) 100vw, 75vw')}
            <div>
              <Eye icon="broadcast-live">{t('liveEye')}</Eye>
              <h2 className={s.h2}>{t('liveTitle')}</h2>
              <p className={s.sub}>{t('liveText')}</p>
            </div>
          </div>,
        )}
        {stop(
          'tokyo',
          <div className={s.panel}>
            <div>
              <Eye icon="grid4">{t('roomEye')}</Eye>
              <h2 className={s.h2}>{t('roomTitle')}</h2>
              <p className={s.sub}>{t('roomText')}</p>
              <More href={href('/room/')}>{PREFEST ? tHead('room') : t('roomLink')}</More>
            </div>
            <div className={s.room} aria-hidden="true">
              {ROOM.map((city) => (
                <div key={city} className={s.tile}>
                  <span className={s.tileBar}>
                    <Flag iso={STOPS[city].iso} />
                    <b>{media.cities[city]}</b>
                    <Icon name={city === 'sydney' ? 'speaker' : 'speaker-off'} size={14} />
                  </span>
                  <span className={s.tileArt}>
                    {scene(city, '(max-width: 767.98px) 45vw, 22vw')}
                    <span className={s.tileText}>
                      {t('midnightAt')}
                      <b>{clock(STOPS[city].at)}</b>
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>,
        )}
        {stop(
          'dubai',
          <div className={s.panel}>
            <div>
              <Eye icon="tv">{t('partyEye')}</Eye>
              <h2 className={s.h2}>{t('partyTitle')}</h2>
              <p className={s.sub}>{t('partyText')}</p>
              <More href={href('/tv-info/')}>{t('partyLink')}</More>
            </div>
            <div className={s.party} aria-hidden="true">
              <div className={s.partyArt}>
                {scene('dubai', '(max-width: 767.98px) 90vw, 44vw')}
                <span className={s.partyText}>
                  <span className={s.partyCity}>
                    <Flag iso="AE" />
                    {media.cities.dubai}
                  </span>
                  <b className={s.count}>00:00:10</b>
                  {t('untilMidnight')}
                </span>
              </div>
              <div className={s.partyNext}>
                {PARTY_NEXT.map((city, i) => (
                  <span key={city} className={cn(s.next, i === 0 && s.nextNow)}>
                    <span>
                      <Flag iso={STOPS[city].iso} />
                      <em>{media.cities[city]}</em>
                    </span>
                    <b>{clock(STOPS[city].at)}</b>
                  </span>
                ))}
              </div>
            </div>
          </div>,
        )}
        {stop(
          'kyiv',
          <div className={s.scenic}>
            {scene('kyiv', '(max-width: 767.98px) 100vw, 75vw')}
            <div>
              <h2 className={s.h2}>{t('madeTitle')}</h2>
              <p className={s.sub}>{t('madeText')}</p>
            </div>
          </div>,
        )}
        {stop(
          'london',
          <div className={cn(s.panel, s.two)}>
            <div>
              <div>
                <Eye icon="chat">{t('chatEye')}</Eye>
                <h2 className={s.h2}>{t('chatTitle')}</h2>
                <p className={s.sub}>{t('chatText')}</p>
              </div>
              <div className={s.chat} aria-hidden="true">
                <div className={s.tabs}>
                  <b>{t('chatWorld')}</b>
                  <span>
                    <Flag iso="GB" />
                    GB
                  </span>
                </div>
                {CHAT.map((m) => (
                  <div key={m.iso} className={s.msg}>
                    <Flag iso={m.iso} />
                    <span>
                      <b>{m.name}</b>
                      {t(m.text, SEASON_VALUES)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div>
                <Eye icon="stamp">{t('stampEye')}</Eye>
                <h2 className={s.h2}>{t('stampTitle')}</h2>
                <p className={s.sub}>{t('stampText')}</p>
              </div>
              <div className={s.stamps} aria-hidden="true">
                {STAMPS.map((iso) => (
                  // eslint-disable-next-line @next/next/no-img-element -- статичний експорт
                  <img key={iso} src={`/gift/stamp-${iso}-${locale}.webp`} alt="" width={264} height={264} loading="lazy" decoding="async" />
                ))}
              </div>
            </div>
          </div>,
        )}
        {stop(
          'rio-de-janeiro',
          <div className={s.panel}>
            <div>
              <Eye icon="party">{t('gamesEye')}</Eye>
              <h2 className={s.h2}>{t('gamesTitle')}</h2>
              <p className={s.sub}>{t('gamesText')}</p>
              <More href={href('/games/')}>{t('gamesLink')}</More>
            </div>
            <div className={s.game} aria-hidden="true">
              <div className={s.gameTabs}>
                {(['gameScene', 'gameOrder', 'gameTemperature', 'gameWeather'] as const).map((name) => (
                  <span key={name}>{t(name)}</span>
                ))}
              </div>
              <div className={s.gameBody}>
                {scene('sydney', '(max-width: 767.98px) 45vw, 22vw')}
                <div className={s.quiz}>
                  <b>{t('gameQuestion')}</b>
                  {media.countries.map((c) => (
                    <span key={c.iso}>
                      <Flag iso={c.iso} />
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>,
        )}
        {stop(
          'new-york',
          <section className={s.pass} aria-labelledby="about-pass">
            <div>
              <span className={s.badge}>
                <Icon name="ticket" size={16} />
                {tPass('badge')}
              </span>
              <h2 className={s.h2} id="about-pass">
                {t('passTitle')}
              </h2>
              <p className={s.sub}>{t('passText')}</p>
              <ul className={s.perks}>
                {PERKS.map((k) => (
                  <li key={k}>
                    <Icon name="check" size={20} />
                    {tPass(k)}
                  </li>
                ))}
              </ul>
            </div>
            <div className={s.buy}>
              {/* eslint-disable-next-line @next/next/no-img-element -- статичний експорт */}
              <img src={`/media/about/ticket-${locale}.webp`} alt="" width={520} height={266} loading="lazy" decoding="async" className={s.ticket} />
              <p className={s.price}>
                <b>{tPass('price')}</b>
                <span>{t('passPrice', SEASON_VALUES)}</span>
              </p>
              <NextLink href={href('/pass/')} className={cn('t2f-focus', p.btn, p.btnGhost)}>
                {tHome('passMore')}
              </NextLink>
              <p className={s.fine}>{t('passFine')}</p>
            </div>
          </section>,
        )}
      </ol>

      <section className={s.cta} aria-labelledby="about-cta">
        <h2 className={s.h2} id="about-cta">
          {t('ctaTitle')}
        </h2>
        <p className={s.sub}>{t('ctaText')}</p>
        <div className={s.btns}>
          <NextLink href={href(PREFEST ? '/#schedule' : '/')} className={cn('t2f-focus', p.btn, p.btnCoral)}>
            <Icon name={PREFEST ? 'calendar' : 'broadcast-live'} size={20} />
            {PREFEST ? tHero('seeSchedule') : t('ctaWatch')}
          </NextLink>
          <a href={`mailto:${siteJson.email}`} className={cn('t2f-focus', p.btn, p.btnGhost)}>
            <Icon name="mail" size={20} />
            {t('ctaWrite')}
          </a>
        </div>
        <p className={s.fine}>{siteJson.email}</p>
      </section>
    </div>
  );
}
