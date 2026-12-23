import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { TvPhoneInfo } from '@/components/tv/TvPhoneInfo';

/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.tvInfo');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('tvInfo', fullSiteMetadata('/tv-info/', { title: t('title'), description: t('description') }));
}

/** Інформаційна сторінка режиму вечірки (`/tv` на телефоні веде сюди): `components/tv/TvPhoneInfo.tsx`. Плеєра немає; чат — як на «Країнах і містах». */
export default function TvInfoPage() {
  return <TvPhoneInfo />;
}
