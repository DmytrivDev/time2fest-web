import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { InviteFrame } from '@/components/site/InviteFrame';
import { StreamerInvite } from '@/components/streamers/StreamerInvite';
import { inviteMedia } from '@/lib/scene/inviteMedia';

/** Запрошення стрімера `/streamer/<код>` (SPEC-27): сервер віддає цю сторінку для будь-якого коду; закрита (`PRIVATE_ROUTES`). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('streamer', { text: 'streamer.invite', title: 'metaTitle' });

export default function Streamer() {
  return (
    <InviteFrame page="streamer">
      <StreamerInvite media={inviteMedia()} />
    </InviteFrame>
  );
}
