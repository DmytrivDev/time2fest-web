import type { Metadata } from 'next';
import { SiteShell } from '@/components/prelaunch/SiteShell';
import { StreamerInvite } from '@/components/streamers/StreamerInvite';
import { localeOf, type LocaleParams } from '@/lib/prelaunch/params';
import { pageMetadata } from '@/lib/prelaunch/seo';
import { siteData } from '@/lib/prelaunch/siteData';
import { inviteMedia } from '@/lib/scene/inviteMedia';

/** Запрошення стрімера `/streamer/<код>` (SPEC-27); закрита сторінка (`noindex`, поза `sitemap`). */
export async function generateMetadata({ params }: { params: LocaleParams }): Promise<Metadata> {
  return pageMetadata(await localeOf(params), 'streamer');
}

export default async function Page({ params }: { params: LocaleParams }) {
  const locale = await localeOf(params);
  return (
    <SiteShell site={siteData(locale)} current="streamer" page="S-STREAMER" ownMain skipTo="content">
      <StreamerInvite media={inviteMedia(true, locale)} />
    </SiteShell>
  );
}
