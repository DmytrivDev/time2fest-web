import type { Metadata } from 'next';
import { SiteFrame } from '@/components/site/SiteFrame';
import { IS_DEMO_BUILD } from '@/lib/env';
import { SiteJsonLd } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { pageMetadata } from '@/lib/prelaunch/seo';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Body = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1' ? null : (require('@/components/prelaunch/NotFoundPage') as typeof import('@/components/prelaunch/NotFoundPage')).NotFoundBody;
const Demo = process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1' ? (require('@/components/shell/DemoNotFound') as typeof import('@/components/shell/DemoNotFound')).DemoNotFound : null;
/* eslint-enable @typescript-eslint/no-require-imports */

export async function generateMetadata(): Promise<Metadata> {
  return IS_DEMO_BUILD ? {} : pageMetadata(SITE_LOCALE, 'notFound');
}

/** Сторінки немає (404). */
export default function NotFound() {
  if (Demo) return <Demo />;
  return Body ? (
    <>
      <SiteJsonLd page="notFound" />
      <SiteFrame page="notFound">
        <Body />
      </SiteFrame>
    </>
  ) : null;
}
