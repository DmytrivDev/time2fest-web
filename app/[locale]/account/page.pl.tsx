import type { Metadata } from 'next';
import { AccountPage } from '@/components/account/AccountPage';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * Кабінет — наявна сторінка (`components/account/AccountPage`) в оболонці мовного дерева; закрита (`noindex`, поза
 * `sitemap`). Колонки чату тут немає, тож меню кабінету — як на телефоні й планшеті повного сайту: кнопка розділів
 * унизу й шторка.
 */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'account');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="account" page="S-ACCOUNT" mainId={null} solo>
      <AccountPage skeletonTitle />
    </SiteShell>
  );
}
