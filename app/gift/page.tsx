import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { GiftClaim } from '@/components/gift/GiftClaim';
import { PassShell } from '@/components/pass/PassShell';

/** Пас у подарунок (SPEC-26): сторінка друга `/gift/#<токен>`; закрита (`PRIVATE_ROUTES`). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gift.claim');
  // SPEC-22b M2: повний сайт — теги передстарту для тієї самої адреси; демо — як було.
  return sitePageMetadata('gift', fullSiteMetadata('/gift/', { title: t('metaTitle') }));
}

export default function Gift() {
  return (
    <PassShell passCurrent={false} notice="gift">
      <GiftClaim />
    </PassShell>
  );
}
