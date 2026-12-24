import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { TvPhoneInfo } from '@/components/tv/TvPhoneInfo';
import { LiveFrame } from '@/components/site/LiveFrame';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { absoluteUrl } from '@/lib/prelaunch/seo';
import { PREFEST } from '@/lib/site/status';

export const generateMetadata = (): Promise<Metadata> => siteMeta('tvInfo', { text: 'siteMeta.tvInfo', description: true });

/** Інформаційна сторінка режиму вечірки (`/tv` на телефоні веде сюди): `components/tv/TvPhoneInfo.tsx`. Плеєра немає; чат — як на «Країнах і містах». */
export default function TvInfoPage() {
  // До свята адреса для телевізора - мовою сторінки; на свято - коротка `time2fest.com/tv` (`TvPhoneInfo`).
  const links = PREFEST ? { tv: '/tv/', schedule: '/schedule/', tvUrl: absoluteUrl(SITE_LOCALE, '/tv/') } : undefined;
  return (
    <LiveFrame page="tvInfo">
      <TvPhoneInfo links={links} />
    </LiveFrame>
  );
}
