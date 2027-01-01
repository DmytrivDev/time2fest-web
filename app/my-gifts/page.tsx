import type { Metadata } from 'next';
import { GiftsPage } from '@/components/gifts/GiftsPage';
import { PassFrame } from '@/components/site/PassFrame';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';

/** «Мої подарунки» власника паса після свята (рішення власника 2027-01-01); закрита (`PRIVATE_ROUTES`). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('myGifts', { text: 'myGifts', title: 'metaTitle' });

export default function MyGifts() {
  return (
    <PassFrame page="myGifts">
      <GiftsPage />
    </PassFrame>
  );
}
