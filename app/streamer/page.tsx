import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { fullSiteMetadata } from '@/lib/i18n/fullSiteMeta';
import { sitePageMetadata } from '@/lib/i18n/fullSiteSeo';
import { InviteFrame } from '@/components/site/InviteFrame';
import { StreamerInvite } from '@/components/streamers/StreamerInvite';
import { inviteMedia } from '@/lib/scene/inviteMedia';

/** Запрошення стрімера `/streamer/<код>` (SPEC-27): сервер віддає цю сторінку для будь-якого коду; закрита (`PRIVATE_ROUTES`). */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('streamer.invite');
  return sitePageMetadata('streamer', fullSiteMetadata('/streamer/', { title: t('metaTitle') }));
}

export default function Streamer() {
  return (
    <InviteFrame page="streamer">
      <StreamerInvite media={inviteMedia()} />
    </InviteFrame>
  );
}
