'use client';

/**
 * TvScene (C22, дошка `TV-Party-New` «7 · Сцена відліку»): сцена відліку на місці плеєра, коли в поточної події немає
 * трансляції. Стоїть У слоті плеєра (`PlayerSlot fallback`), ніколи поверх відео. «Лише відлік · сцена Time2Fest»,
 * листівка-штамп у куті, прапор і «Країна · місто», великий відлік, «до півночі · 03:00 за вашим часом»,
 * унизу — «Як святкувати» (три традиції з іконками, як на сторінці країни).
 */
import { useLocale, useTranslations } from 'next-intl';
import { useId, type ReactNode } from 'react';
import { HowToCard } from '@/components/live/HowToCard';
import { cn } from '@/components/primitives/cn';
import { Countdown } from '@/components/primitives/Countdown';
import { Flag } from '@/components/primitives/Flag';
import { Icon } from '@/components/primitives/Icon';
import { Fireworks } from '@/components/player/Fireworks';
import { midnightPhase, useMidnightSound } from '@/components/player/SceneMidnight';
import { sceneMusicState, useSceneMusic } from '@/lib/scene/sceneMusic';
import { PostcardArt } from '@/components/stamp/StampArt';
import { useReducedMotion } from '@/lib/a11y/reducedMotion';
import { arrivedYear } from '@time2fest/rules/time';
import type { Country, Ms } from '@/lib/data/types';
import { formatClock } from '@/lib/i18n/time';
import { useNow } from '@/lib/time/TimeProvider';
import { quietLabel, type QuietLabel } from '@/lib/prelaunch/broadcastStatus';

const SCENE_CHIP: Record<QuietLabel, 'sceneChip' | 'sceneChipTbc' | 'sceneChipExpected' | 'sceneChipNone'> = {
  expected: 'sceneChipExpected',
  tbc: 'sceneChipTbc',
  none: 'sceneChipNone',
  countdown: 'sceneChip',
};
import { SceneWeather } from '@/components/weather/SceneWeather';
import { WeatherFx } from '@/components/weather/WeatherFx';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { PREFEST } from '@/lib/site/status';
import styles from './tv.module.css';
import fit from './tvSceneFull.module.css';

const SITE = PREFEST || FULL_SITE_BUILD;
const DAY_MS = 86_400_000;

export interface TvSceneProps {
  country: Pick<Country, 'name' | 'flagCode' | 'illustrationId' | 'howTo'>;
  /** Місто або місце («Прая»). Заголовок — «Країна · місто». */
  cityName: string;
  /** Північ події, мс epoch UTC. */
  midnightMs: Ms;
  /** Зсув пояса країни від UTC, хв — для року в «зустрічає 2027» (немає — рік за UTC). */
  offsetMinutes?: number;
  /** `no-stream` — трансляції немає зовсім · `expected` — очікується, почнеться сама. */
  variant?: 'no-stream' | 'expected';
  className?: string;
  /**
   * Сцена країни на все тло (передстартовий сайт, пакет 4.19): усе відбувається на справжній сцені країни з наборів —
   * без листівки в куті. Без пропа — як було (градієнт і листівка).
   */
  art?: ReactNode;
  /**
   * Місце для підпису `quietLabel` (рішення 2026-12-22): «Трансляція очікується / уточнюється · сцена Time2Fest», після
   * півночі - «Без трансляції · сцена Time2Fest»; Росія, Білорусь чи без пропа - «Лише відлік · сцена Time2Fest».
   */
  broadcastOf?: { iso: string; zoneId: string; cityId?: string };
  /** Трансляція вже є, але з'явиться за 30 хв до півночі: підпис «Трансляція очікується». */
  held?: boolean;
  /** Музика по колу й куранти в останні 12 с (режим вечірки; кнопка «Звук» у колонці праворуч). */
  music?: boolean;
}

export function TvScene({ country, cityName, midnightMs, offsetMinutes = 0, variant = 'no-stream', className, art, broadcastOf, held = false, music = false }: TvSceneProps) {
  const t = useTranslations('player.scene');
  const tTv = useTranslations('tv');
  const locale = useLocale();
  const titleId = useId();
  const title = `${country.name.uk} · ${cityName}`;
  const traditions = country.howTo.traditions.slice(0, 3);
  // Північ, як на головній (home.md «мить»): з півночі відліку немає — «З Новим роком!» із салютом, далі на місці
  // відліку — рік, що настав («2027», рішення 2026-11-14).
  const now = useNow({ granularity: 'second' });
  const reduced = useReducedMotion();
  const phase = midnightPhase(midnightMs, now);
  useMidnightSound(midnightMs, phase, !music);
  useSceneMusic(music ? sceneMusicState(phase) : 'off');
  const celebrate = phase.kind === 'celebrate';
  const past = celebrate || phase.kind === 'after';
  // «6 д 19:37:41» удвічі довший за «19:37:41»: на весь екран — менший кегль, один рядок.
  const days = !past && midnightMs - now >= DAY_MS;
  const year = arrivedYear(midnightMs, offsetMinutes);

  return (
    <section aria-labelledby={titleId} data-scene={variant} data-tv-scene="" data-tv-scene-art={art ? '' : undefined} data-days={days ? '' : undefined} className={cn(styles.scene, SITE && fit.fit, className)}>
      {art ? (
        <>
          <span aria-hidden="true" className={styles.sceneArt}>
            {art}
          </span>
          <WeatherFx place={broadcastOf} />
          <span aria-hidden="true" className={styles.sceneShade} />
        </>
      ) : (
        <span aria-hidden="true" className={styles.scenePostcard}>
          <PostcardArt illustrationId={country.illustrationId} className="block w-full rounded-sm" />
        </span>
      )}
      {celebrate && !reduced ? <Fireworks elapsedMs={phase.since} className="pointer-events-none absolute inset-0 size-full" /> : null}
      <SceneWeather place={broadcastOf} look="tv" />
      <div className={styles.sceneTop}>
        <span className={styles.sceneChip}>
          <Icon name="clock" size={16} />
          {variant === 'expected'
            ? t('expected')
            : tTv(SCENE_CHIP[held ? 'expected' : broadcastOf ? quietLabel(broadcastOf.iso, broadcastOf.zoneId, midnightMs, now) : 'countdown'])}
        </span>
        <div className="flex items-center gap-3.5">
          <Flag code={country.flagCode} size="lg" decorative />
          <h2 id={titleId} className={styles.sceneTitle}>
            {title}
          </h2>
        </div>
        {celebrate ? (
          <div className={styles.sceneTimer} data-scene-celebrate="" role="status">
            <p className="text-highlight" style={{ fontSize: 'var(--text-countdown-inline)', fontWeight: 800 }}>
              {t('happyNewYear')}
            </p>
            <p className={styles.sceneWhen}>{t('celebrateLine', { place: title, year })}</p>
          </div>
        ) : past ? (
          // Після салюту — рік, що настав, на місці відліку (рішення власника 2026-11-14): той самий блок і кегль.
          <>
            <div className={styles.sceneTimer}>
              <div>
                <p className={styles.sceneYear} data-tv-scene-year={year}>
                  {year}
                </p>
              </div>
            </div>
            <p className={styles.sceneWhen}>{tTv.rich('sceneYearWhen', { time: formatClock(midnightMs, { locale }), b: (c) => <b className="text-text">{c}</b> })}</p>
          </>
        ) : (
          <>
            <div className={styles.sceneTimer}>
              <Countdown target={midnightMs} variant="tv" label={tTv('countdownTitle', { city: cityName })} />
            </div>
            <p className={styles.sceneWhen}>{tTv.rich('sceneWhen', { time: formatClock(midnightMs, { locale }), b: (c) => <b className="text-text">{c}</b> })}</p>
          </>
        )}
      </div>
      {traditions.length ? <HowToCard country={country.name.uk} traditions={traditions} variant="tv" headingLevel="h3" className={styles.sceneHow} /> : null}
    </section>
  );
}
