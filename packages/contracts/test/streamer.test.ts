import { describe, expect, it } from 'vitest';
import {
  isOrder,
  isStreamerDirectory,
  normalizeChannelUrl,
  normalizeStreamerCode,
  platformOfUrl,
  streamerInviteLink,
} from '../src/index';
import { SiteDoorBodySchema, SiteProductBodySchema, SiteProductKeySchema, checkoutStartBody, orderSchema, streamerDirectorySchema } from '../src/schemas';

const streamer = {
  authorId: 'a1',
  nick: 'Lira',
  flagCode: 'ua',
  avatar: `/api/streamers/avatar/${'x'.repeat(22)}`,
  channel: { name: 'Lira live', url: 'https://twitch.tv/lira', platform: 'twitch' },
  online: true,
};
const dir = { at: 5, streamers: [streamer], product: { price: { amount: 1500, currency: 'USD' }, priceVersion: 1 } };

describe('streamer contract (SPEC-27)', () => {
  it('directory: schema and guard agree', () => {
    const one = (patch: object) => ({ ...dir, streamers: [{ ...streamer, ...patch }] });
    const cases: [unknown, boolean][] = [
      [dir, true],
      [{ at: 1, streamers: [] }, true],
      [one({ avatar: undefined, channel: undefined }), true],
      [one({ flagCode: '' }), true],
      [one({ email: 'a@b.c' }), false],
      [one({ avatar: 'https://evil.example/a.png' }), false],
      [one({ channel: { ...streamer.channel, url: 'javascript:alert(1)' } }), false],
      [one({ channel: { ...streamer.channel, platform: 'kick' } }), false],
      [one({ nick: '' }), false],
      [{ ...dir, product: { price: { amount: 1, currency: 'EUR' }, priceVersion: 1 } }, false],
      [{ ...dir, product: { price: { amount: 1, currency: 'USD' }, priceVersion: 0 } }, false],
      [{ ...dir, extra: 1 }, false],
      [{ ...dir, streamers: Array.from({ length: 2001 }, () => streamer) }, false],
      [null, false],
    ];
    for (const [c, want] of cases) {
      expect(isStreamerDirectory(c)).toBe(want);
      expect(streamerDirectorySchema.safeParse(c).success).toBe(want);
    }
  });

  it('checkout and order take the optional tier, nothing else', () => {
    const base = { returnPath: '/pass/', clientId: 'c1', priceVersion: 1, consent: { age18: true, immediateSupply: true, textVersion: '2026-12-21' } };
    const order = { id: 'o', clientId: 'c', status: 'paid', createdAt: 1, updatedAt: 2 };
    for (const [product, want] of [
      [{ kind: 'pass' }, true],
      [{ kind: 'pass', tier: 'streamer' }, true],
      [{ kind: 'pass', tier: 'vip' }, false],
      [{ kind: 'pass', x: 1 }, false],
    ] as const) {
      expect(checkoutStartBody.safeParse({ ...base, product }).success).toBe(want);
      expect(orderSchema.safeParse({ ...order, product }).success).toBe(want);
      expect(isOrder({ ...order, product })).toBe(want);
    }
  });

  it('pass:streamer can be chosen by the owner but is not a key of the public snapshot', () => {
    expect(SiteProductBodySchema.safeParse({ key: 'pass:streamer', productId: 'p', reason: 'r' }).success).toBe(true);
    expect(SiteDoorBodySchema.safeParse({ action: 'select', key: 'pass:streamer', productId: 'p' }).success).toBe(true);
    expect(SiteProductKeySchema.safeParse('pass:streamer').success).toBe(false);
  });

  it('channel links: https only, no credentials, no port', () => {
    expect(normalizeChannelUrl('twitch.tv/lira')).toBe('https://twitch.tv/lira');
    expect(normalizeChannelUrl('http://youtube.com/@lira')).toBe('https://youtube.com/@lira');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://u:p@twitch.tv/x', 'https://twitch.tv:8080/x', 'https://localhost/x', '', 'a b.com', `https://t.tv/${'x'.repeat(200)}`, 5]) {
      expect(normalizeChannelUrl(bad)).toBeNull();
    }
    expect(platformOfUrl('https://m.twitch.tv/x')).toBe('twitch');
    expect(platformOfUrl('https://youtu.be/x')).toBe('youtube');
    expect(platformOfUrl('https://nottwitch.tv/x')).toBe('other');
  });

  it('codes: any case in, one form out; no look-alikes; the link per language', () => {
    expect(normalizeStreamerCode(' abcd2345 ')).toBe('ABCD2345');
    for (const bad of ['ABCD234', 'ABCD23450', 'ABCD234O', 'ABCDI345', null]) expect(normalizeStreamerCode(bad)).toBeNull();
    expect(streamerInviteLink('https://time2fest.com/', 'en', 'ABCD2345')).toBe('https://time2fest.com/streamer/ABCD2345');
    expect(streamerInviteLink('https://time2fest.com', 'uk', 'ABCD2345')).toBe('https://time2fest.com/uk/streamer/ABCD2345');
  });
});
