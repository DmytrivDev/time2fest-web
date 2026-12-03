import type { Metadata } from 'next';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { TvPhoneInfo } from '@/components/tv/TvPhoneInfo';
import { SITE_HOST } from '@/lib/config/site';
import { localeHref } from '@/lib/prelaunch/href';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * «Про режим вечірки» (пакет 3.4): та сама сторінка `/tv-info/`, що на сайті свята (`components/tv/TvPhoneInfo`),
 * з адресами мовою сторінки. Телефон з будь-якого входу в режим вечірки потрапляє сюди: режим — лише на комп’ютері,
 * телевізорі чи проєкторі. Чату немає (підміна `PageChat`).
 */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'tvInfo');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  const tv = localeHref(locale, '/tv/');
  return (
    <SiteShell site={siteData(locale)} current="tvInfo" page="S-PL-TV-INFO" pinned mainId={null}>
      <TvPhoneInfo links={{ tv, schedule: localeHref(locale, '/schedule/'), tvUrl: `https://${SITE_HOST}${tv}` }} />
    </SiteShell>
  );
}
