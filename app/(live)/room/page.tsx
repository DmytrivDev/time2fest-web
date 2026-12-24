import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { roomCrumb, SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { siteData } from '@/lib/prelaunch/siteData';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Prefest = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? (require('@/components/prelaunch/RoomInfoPage') as typeof import('@/components/prelaunch/RoomInfoPage')).RoomInfoPage : null;
const Live = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/room/RoomLive') as typeof import('@/components/room/RoomLive')).RoomLive;
const Skeleton = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/skeleton/LiveSkeletons') as typeof import('@/components/skeleton/LiveSkeletons')).RoomSkeleton;
/* eslint-enable @typescript-eslint/no-require-imports */

/**
 * Кімната перегляду (S-ROOM, US3): склад — `components/room/RoomLive.tsx`.
 * Перехід сюди зі сторінки країни («+») — клієнтський у межах `(live)`: плеєр макета не перемонтовується,
 * відео, що грало, стає першим вікном (FR-042).
 */
/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.room');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('room', fullSiteMetadata('/room/', { title: t('title') }));
}

export default function RoomPage() {
  // RoomLive читає useSearchParams — у статичному експорті це клієнтський рендер до найближчої межі Suspense.
  // Межа тут, а не в loading.tsx: інакше JSON-LD кімнати лишався б лише в RSC-даних, а не в HTML (SPEC-22b, prod-seo).
  return (
    <>
      <SiteJsonLd page="room" crumb={roomCrumb()} />
      {Prefest ? <Prefest site={siteData(SITE_LOCALE)} /> : null}
      {Live && Skeleton ? (
        <Suspense fallback={<Skeleton />}>
          <Live />
        </Suspense>
      ) : null}
    </>
  );
}
