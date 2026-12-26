import type { Metadata } from 'next';
import { siteMeta } from '@/lib/i18n/fullSiteSeo';
import { PassFrame } from '@/components/site/PassFrame';
import { StreamerApply } from '@/components/streamers/StreamerApply';
import { inviteMedia } from '@/lib/scene/inviteMedia';

/** Заявка на пас для стримера `/apply/` (рішення власника 2026-12-26): лише з реклами, посилань на неї із сайту немає; `noindex` (`PRIVATE_ROUTES`). */
export const generateMetadata = (): Promise<Metadata> => siteMeta('apply', { text: 'streamer.apply', title: 'metaTitle' });

export default function Apply() {
  return (
    <PassFrame page="apply">
      <StreamerApply media={inviteMedia()} />
    </PassFrame>
  );
}
