import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { GiftClaim } from '@/components/gift/GiftClaim';
import { PassShell } from '@/components/pass/PassShell';

/** Пас у подарунок (SPEC-26): сторінка друга `/gift/#<токен>`; закрита (`PRIVATE_ROUTES`). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gift.claim');
  return fullSiteMetadata('/gift/', { title: t('metaTitle') });
}

export default function Gift() {
  return (
    <PassShell passCurrent={false}>
      <GiftClaim />
    </PassShell>
  );
}
