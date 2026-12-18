import type { Metadata } from 'next';
import { GiftClaim } from '@/components/gift/GiftClaim';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** Пас у подарунок (SPEC-26): сторінка друга `/gift/#<токен>` — вхід і «Отримати пас»; закрита (`noindex`, поза `sitemap`). */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'gift');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="gift" page="S-GIFT" ownMain skipTo="content">
      <GiftClaim />
    </SiteShell>
  );
}
