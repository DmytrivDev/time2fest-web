import type { Metadata } from 'next';
import { SiteProvider } from '@/components/prelaunch/SiteProvider';
import { TvPrelaunch } from '@/components/prelaunch/TvPrelaunch';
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
      <div className="bg-background text-text" data-page="S-PL-TV" data-locale={locale}>
        <TvPrelaunch />
      </div>
    </SiteProvider>
  );
}
