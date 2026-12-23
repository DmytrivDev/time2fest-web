import type { Metadata } from 'next';
import { FirstSceneEarly } from '@/components/scene/FirstSceneEarly';
import { SiteProvider } from '@/components/prelaunch/SiteProvider';
import { TvPrelaunch } from '@/components/prelaunch/TvPrelaunch';
import { TV_MEDIA } from '@/lib/tv/tvScale';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * Режим вечірки (пакет 3.4): екран `/tv` сайту свята до свята — `components/prelaunch/TvPrelaunch`. Без шапки, підвалу
 * й чату, як `app/tv/layout.tsx`; закритий (`noindex`). На телефоні — перехід на «Про режим» (`/tv-info/`).
 */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'tv');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteProvider site={siteData(locale)}>
      {/* Сцена в HTML з самого початку (холодне відкриття, 2026-12-22): `sizes` — як у сцени `TvPrelaunch`. */}
      {/* `media`: телефон іде на «Про режим» без сцени — картинка там не потрібна (2026-12-23). */}
      <FirstSceneEarly sizes="(max-width: 768px) 100vw, 70vw" media={TV_MEDIA} />
      <div className="bg-background text-text" data-page="S-PL-TV" data-locale={locale}>
        <TvPrelaunch />
      </div>
    </SiteProvider>
  );
}
