import type { Metadata } from 'next';
import { GiftsPage } from '@/components/gifts/GiftsPage';
import { LiveFrame } from '@/components/site/LiveFrame';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';

/** «Мої подарунки» власника паса після свята (рішення власника 2027-01-01); закрита (`PRIVATE_ROUTES`). З чатом праворуч, як «Мій паспорт» (2027-01-02). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('myGifts', { text: 'myGifts', title: 'metaTitle' });

export default function MyGifts() {
  return (
    <LiveFrame page="myGifts">
      <GiftsPage />
    </LiveFrame>
  );
}
