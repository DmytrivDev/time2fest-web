import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { JsonLd } from '@/components/prelaunch/JsonLd';
import { RoomInfoPage } from '@/components/prelaunch/RoomInfoPage';
import { PAGES } from '@/lib/prelaunch/href';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** «Як працює кімната» (передстарт 2.6): пояснення з макетом кімнати перегляду; відкрита пошуковикам, у `sitemap`. */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'room');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  const t = await getTranslations({ locale, namespace: 'prelaunch.roomInfo' });
  return (
    <>
      <JsonLd locale={locale} page="room" crumb={{ name: t('title'), path: PAGES.room }} />
      <RoomInfoPage site={siteData(locale)} />
    </>
  );
}
