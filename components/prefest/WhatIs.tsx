'use client';

/**
 * «Що таке Time2Fest»: ролик (або заглушка, поки його немає) і чотири плитки можливостей.
 * Передстартовий сайт: ролик мовою сторінки — `video:what:<мова>` з `data/prelaunch/media.json` (запасний — `video:what`),
 * велике 16:9 і плитки рядками поруч (`.withVideo`); заміна файлів ролика — `docs/site/prelaunch-home.md`.
 */
import { useTranslations } from 'next-intl';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { usePrefest } from './PrefestContext';
import { PromoVideo } from './PromoVideo';
import { SceneCanvas } from './SceneCanvas';
import w from './WhatIs.module.css';
import s from './prefest.module.css';
import tiles from './whatIsTiles.module.css';

/** Іконка «Живі трансляції» з дизайну: екран із трикутником відтворення. */
function ScreenPlay() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="13" rx="2" />
      <path d="M10 9.5v5l4.5-2.5z" fill="currentColor" />
    </svg>
  );
}

const FEATURES: { key: 'f1' | 'f2' | 'f3' | 'f4'; icon: IconName | null }[] = [
  { key: 'f1', icon: null },
  { key: 'f2', icon: 'chat' },
  { key: 'f3', icon: 'stamp' },
  { key: 'f4', icon: 'ticket' },
];

export function WhatIs() {
  const t = useTranslations('prefest.what');
  const { toast, site } = usePrefest();
  const video = site ? (site.media[`video:what:${site.locale}`] ?? site.media['video:what']) : undefined;
  return (
    <section className={cn(s.sec, s.wrap)} id="what" aria-labelledby="what-h">
      <h2 className={s.h2} id="what-h">
        {t('title')}
      </h2>
      <div className={cn(w.what, video && w.withVideo)}>
        {video ? (
          <PromoVideo
            className={w.video}
            src={video.src}
            poster={video.poster}
            duration={video.duration}
            title={t('videoTitle')}
            playLabel={t('coverLong')}
            playLabelShort={t('coverShort')}
          />
        ) : site ? (
          // Ролика ще немає: тимчасовий кадр без кнопки відтворення й без тривалості — єдина дозволена заглушка
          // збірки для домену (`scripts/prelaunch/check.mjs`, `ALLOWED_PLACEHOLDERS`).
          <div className={w.video} data-media-placeholder="video:what">
            <SceneCanvas seed={77} bursts={5} warm />
            <span className={w.vcap}>
              <b>{t('videoTitle')}</b>
            </span>
          </div>
        ) : (
          <button
            type="button"
            className={w.video}
            aria-label={t('videoAria')}
            onClick={() => toast(t('videoSoon'))}
          >
            <SceneCanvas seed={77} bursts={5} warm />
            <span className={w.play} aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M7 4.5v15l13-7.5z" />
              </svg>
            </span>
            <span className={w.vcap}>
              <b>{t('videoTitle')}</b>
              <span>{t('videoLength')}</span>
            </span>
          </button>
        )}
        <div className={cn(w.feats, video && tiles.tiles)}>
          {FEATURES.map((f) => (
            <div className={w.feat} key={f.key}>
              <span className={w.ic}>
                {f.icon ? <Icon name={f.icon} size={20} /> : <ScreenPlay />}
              </span>
              <b>{t(`${f.key}Title`)}</b>
              <span>{t(`${f.key}Text`)}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
