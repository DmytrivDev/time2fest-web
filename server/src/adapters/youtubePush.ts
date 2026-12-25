/**
 * YouTube push notifications (SPEC-21b), ring 3: the public hub calls `/api/webhooks/youtube` a few seconds after a
 * channel publishes, schedules or starts something (checked live on 2026-12-25: 3 s, unannounced streams too). It costs
 * no API quota. The hub signs every body with the secret given at the subscription (`X-Hub-Signature`, HMAC-SHA1).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const YOUTUBE_HUB = 'https://pubsubhubbub.appspot.com/subscribe';
export const YOUTUBE_PUSH_PATH = '/api/webhooks/youtube';
const TOPIC = 'https://www.youtube.com/xml/feeds/videos.xml?channel_id=';
const LEASE_S = 5 * 24 * 3600;
const TIMEOUT_MS = 5_000;

export const topicOf = (channelId: string): string => `${TOPIC}${channelId}`;
export const channelOfTopic = (topic: string | null): string | null => (topic?.startsWith(TOPIC) ? topic.slice(TOPIC.length) : null);

/** The push secret, derived from the auth secret: nothing new to configure, nothing of the auth secret is revealed. */
export const pushSecretOf = (vars: Readonly<Record<string, unknown>>): string | undefined => {
  const raw = vars.T2F_AUTH_SECRET;
  return typeof raw === 'string' && raw !== '' ? createHmac('sha256', raw).update('youtube-push:v1').digest('hex') : undefined;
};

export function verifyPush(raw: Uint8Array, header: string | null, secret: string): boolean {
  const m = /^sha1=([0-9a-f]{40})$/i.exec(header?.trim() ?? '');
  if (!m) return false;
  return timingSafeEqual(createHmac('sha1', secret).update(raw).digest(), Buffer.from(m[1] as string, 'hex'));
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };

/** The one entry of a notification; `null` for a deletion or anything else. The title is only compared, never kept. */
export function parsePush(xml: string): { videoId: string; channelId: string; title: string } | null {
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(xml)?.[1];
  if (!entry) return null;
  const videoId = /<yt:videoId>([\w-]{11})<\/yt:videoId>/.exec(entry)?.[1];
  const channelId = /<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/.exec(entry)?.[1];
  if (!videoId || !channelId) return null;
  const title = (/<title>([^<]*)<\/title>/.exec(entry)?.[1] ?? '').replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ENTITIES[e] ?? '');
  return { videoId, channelId, title };
}

export type PushSubscribe = (channelId: string) => Promise<boolean>;

export function createPushSubscribe(options: { siteUrl: string; secret: string; fetchImpl?: typeof fetch }): PushSubscribe {
  const call = options.fetchImpl ?? fetch;
  return async (channelId) => {
    try {
      const res = await call(YOUTUBE_HUB, {
        method: 'POST',
        body: new URLSearchParams({
          'hub.mode': 'subscribe',
          'hub.callback': new URL(YOUTUBE_PUSH_PATH, options.siteUrl).href,
          'hub.topic': topicOf(channelId),
          'hub.verify': 'async',
          'hub.lease_seconds': String(LEASE_S),
          'hub.secret': options.secret,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return res.status === 202 || res.status === 204;
    } catch {
      return false;
    }
  };
}
