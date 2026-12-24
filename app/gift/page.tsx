import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { GiftClaim } from '@/components/gift/GiftClaim';
import { InviteFrame } from '@/components/site/InviteFrame';

/** Пас у подарунок (SPEC-26): сторінка друга `/gift/#<токен>`; закрита (`PRIVATE_ROUTES`). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('gift', { text: 'gift.claim', title: 'metaTitle' });

export default function Gift() {
  return (
    // Новий акаунт Google лишається тут і забирає подарунок (власник 2026-12-23).
    <InviteFrame page="gift">
      <GiftClaim />
    </InviteFrame>
  );
}
