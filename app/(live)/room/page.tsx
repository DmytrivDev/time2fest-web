import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { RoomLive } from '@/components/room/RoomLive';

/**
 * Кімната перегляду (S-ROOM, US3): склад — `components/room/RoomLive.tsx`.
 * Перехід сюди зі сторінки країни («+») — клієнтський у межах `(live)`: плеєр макета не перемонтовується,
 * відео, що грало, стає першим вікном (FR-042).
 */
/** Назва й опис — зі словника (`siteMeta`): мовою збірки (демо — англійською, 2026-12-07). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('siteMeta.room');
  return fullSiteMetadata('/room/', { title: t('title') });
}

export default function RoomPage() {
  return <RoomLive />;
}
