/** YouTube push notifications (SPEC-21b): signature, parsing and what may reach the queue. */
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { channelOfTopic, createPushSubscribe, parsePush, pushSecretOf, topicOf, verifyPush } from '../../src/adapters/youtubePush';
import { takePush } from '../../src/endpoints/youtubePush';
import type { SourcesDeps } from '../../src/live/sources';

const CH = `UC${'a'.repeat(22)}`;
const V = 'ndBNcbSdlQk';
const feed = (title: string, ch = CH) =>
  `<?xml version='1.0'?><feed xmlns:yt="y"><title>YouTube video feed</title><entry><id>yt:video:${V}</id><yt:videoId>${V}</yt:videoId><yt:channelId>${ch}</yt:channelId><title>${title}</title></entry></feed>`;

describe('youtube push', () => {
  it('reads one entry with its own title; a deletion is nothing', () => {
    expect(parsePush(feed('New Year &amp; fireworks'))).toEqual({ videoId: V, channelId: CH, title: 'New Year & fireworks' });
    expect(parsePush('<feed><at:deleted-entry ref="yt:video:x"/></feed>')).toBeNull();
    expect(channelOfTopic(topicOf(CH))).toBe(CH);
    expect(channelOfTopic('https://evil.example/?channel_id=x')).toBeNull();
  });

  it('accepts only the signature of our secret', () => {
    const secret = pushSecretOf({ T2F_AUTH_SECRET: 'x'.repeat(40) }) as string;
    const body = Buffer.from(feed('t'));
    const sign = (s: string) => `sha1=${createHmac('sha1', s).update(body).digest('hex')}`;
    expect(verifyPush(body, sign(secret), secret)).toBe(true);
    for (const h of [null, '', 'sha1=00', sign('other')]) expect(verifyPush(body, h, secret)).toBe(false);
    expect(pushSecretOf({})).toBeUndefined();
  });

  it('subscribes with the site address and says no on any failure', async () => {
    const f = vi.fn(async () => new Response(null, { status: 202 }));
    expect(await createPushSubscribe({ siteUrl: 'https://time2fest.com', secret: 's', fetchImpl: f as unknown as typeof fetch })(CH)).toBe(true);
    const sent = (f.mock.calls[0] as unknown as [string, { body: URLSearchParams }])[1].body;
    expect(sent.get('hub.callback')).toBe('https://time2fest.com/api/webhooks/youtube');
    expect(sent.get('hub.topic')).toBe(topicOf(CH));
    expect(await createPushSubscribe({ siteUrl: 'https://time2fest.com', secret: 's', fetchImpl: (async () => Promise.reject(new Error('x'))) as unknown as typeof fetch })(CH)).toBe(false);
  });

  it('only a fitting title of a watched channel is taken, and no call is made for it', async () => {
    const run = async (title: string, o: { mode?: string; channel?: object; known?: boolean } = {}) => {
      const channel = { channelId: CH, state: 'watched', blacklisted: false, kind: 'tv', ...o.channel };
      const list = vi.fn(async () => ({ error: 'unavailable' }));
      const deps = {
        streams: {
          channels: async () => [channel],
          mode: async () => o.mode ?? 'auto',
          candidates: async () => (o.known ? [{ videoId: V }] : []),
        },
        live: { inTransaction: async () => [] },
        youtube: { list },
        clock: { now: () => Date.UTC(2026, 11, 31, 20) },
      } as unknown as SourcesDeps;
      const result = await takePush(deps, feed(title)).catch(() => 'reached the check');
      expect(list).not.toHaveBeenCalled();
      return result;
    };
    expect(await run('Evening news')).toBe('other');
    expect(await run('New Year 2025 LIVE')).toBe('other');
    expect(await run('New Year 2027', { mode: 'off' })).toBe('off');
    expect(await run('New Year 2027', { known: true })).toBe('known');
    expect(await run('New Year 2027', { channel: { blacklisted: true } })).toBe('other');
    expect(await run('Harbour camera', { channel: { kind: 'webcam', titleMatch: 'Beach' } })).toBe('other');
    expect(['added', 'reached the check']).toContain(await run('New Year 2027 LIVE'));
    expect(['added', 'reached the check']).toContain(await run('Harbour camera', { channel: { kind: 'webcam', titleMatch: 'Harbour' } }));
  });
});
