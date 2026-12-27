import type { Metadata } from 'next';
import { FirstSceneEarly } from '@/components/scene/FirstSceneEarly';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { TV_MEDIA } from '@/lib/tv/tvScale';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/TvPrelaunch') as typeof import('@/components/prelaunch/TvPrelaunch')).TvPrefest : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/tv/TvScreen') as typeof import('@/components/tv/TvScreen')).TvScreen;
/* eslint-enable @typescript-eslint/no-require-imports */

export const generateMetadata = (): Promise<Metadata> => siteMeta('tv', { text: 'siteMeta.tv', closed: true });

/** Режим вечірки (S-TV): склад сторінки — `components/tv/TvScreen.tsx` (C22). */
export default function TvPage() {
  // До свята сцена першого поясу - в HTML з самого початку (холодне відкриття, 2026-12-22): `sizes` — як у сцени екрана.
  return (
    <>
      {/* `media`: на телефоні `/tv/` — інформаційна сторінка без сцени (2026-12-23), картинка там не потрібна. */}
      {Prefest ? <FirstSceneEarly sizes="(max-width: 768px) 100vw, 70vw" media={TV_MEDIA} /> : null}
      {Prefest ? <Prefest site={siteData(SITE_LOCALE)} /> : null}
      {Live ? <Live /> : null}
    </>
  );
}
