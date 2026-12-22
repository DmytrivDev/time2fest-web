/** Підпис платформи каналу: Twitch, YouTube, а для іншої - її адреса («kick.com»). */
import type { StreamerChannel } from '@/lib/api/contracts/streamers';

export function platformLabel(channel: Pick<StreamerChannel, 'platform' | 'url'>): string {
  if (channel.platform === 'twitch') return 'Twitch';
  if (channel.platform === 'youtube') return 'YouTube';
  try {
    return new URL(channel.url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}
