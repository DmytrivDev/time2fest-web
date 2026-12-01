import type { Metadata } from 'next';
import { AuthPage } from '@/components/auth/AuthPage';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/** «Створити акаунт» — наявна сторінка входу (`components/auth/AuthPage`) в оболонці мовного дерева; закрита (`noindex`, поза `sitemap`). */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'signup');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="signup" page="S-AUTH-signup" ownMain skipTo="main">
      <AuthPage mode="signup" />
    </SiteShell>
  );
}
