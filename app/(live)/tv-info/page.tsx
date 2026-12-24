import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { TvPhoneInfo } from '@/components/tv/TvPhoneInfo';
import { LiveFrame } from '@/components/site/LiveFrame';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { absoluteUrl } from '@/lib/prelaunch/seo';
import { PREFEST } from '@/lib/site/status';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.tvInfo');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('tvInfo', fullSiteMetadata('/tv-info/', { title: t('title'), description: t('description') }));
}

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
