import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { roomCrumb, SiteJsonLd, sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { RoomLive } from '@/components/room/RoomLive';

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
  return (
    <>
      <SiteJsonLd page="room" crumb={roomCrumb()} />
      <RoomLive />
    </>
  );
}
