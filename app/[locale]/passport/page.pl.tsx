import type { Metadata } from 'next';
import { PassportPrelaunch } from '@/components/prelaunch/PassportPrelaunch';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';

/**
 * «Мій паспорт Нових років» (пакет 3.3) — наявна сторінка сайту свята (`components/passport/PassportPage`) до свята:
 * гість чи аватар і нік, усе по нулю (штампів ще немає — підміна `lib/prelaunch/noApi/passport.ts`), без паса —
 * «Твій шлях на мапі» з «Оформити пас», наступний штамп — Кірітіматі, «Як збирати штампи». Закрита (`noindex`).
 */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'passport');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="passport" page="S-PL-PASSPORT" solo pinned mainId={null}>
      <PassportPrelaunch />
    </SiteShell>
  );
}
