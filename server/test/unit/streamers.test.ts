/**
 * SPEC-27 (unit): the picture check (AC-5, NFR-3), the invitation file and CSV (AC-10), the code, the invitation states, the
 * rate rows, the «on the site» set with Redis down ([С5]), the public snapshot without the owner-only key, and the claim over
 * an in-memory store: a half-done claim is finished, a purchase that won meanwhile gives the code back (AC-12).
 */
import { describe, expect, it } from 'vitest';
import { STREAMER_CODE_PATTERN, STREAMER_ONLINE_MS } from '@time2fest/contracts';
import { parseSiteState } from '@time2fest/contracts';
import { createMemoryStore } from '../../src/adapters/redis';
import { buildSnapshot, DEFAULT_SITE_RECORD } from '../../src/domain/site/snapshot';
import { csvLine, parseCsv } from '../../src/domain/streamers/csv';
import { imageInfo } from '../../src/domain/streamers/image';
import { channelKeyOf, inviteStatus, parseInviteFile } from '../../src/domain/streamers/invites';
import { DependencyUnavailable, type FastStore } from '../../src/ports';
import { rateLimitRegistry } from '../../src/registries/rateLimits';
import { createStreamersOnline } from '../../src/streamers/online';
import { createStreamersService, newStreamerCode, type StreamersDeps } from '../../src/streamers/service';
import type { InviteRow, StreamerRow, StreamersStore } from '../../src/streamers/store';

// ---- pictures -------------------------------------------------------------------------------------------------------

const bytes = (...parts: (number[] | string)[]): Buffer => Buffer.concat(parts.map((x) => (typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));
const pngOf = (w: number, h: number) => bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13], 'IHDR', [0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255], new Array<number>(20).fill(0));
const jpegOf = (w: number, h: number) =>
  bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc4, 0, 3, 9, 0xff, 0xff, 0xc2, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0, 0xff, 0xda]);
const riff = (chunk: Buffer) => {
  const body = Buffer.concat([Buffer.from('WEBP'), chunk]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from('RIFF'), size, body]);
};
const pad = new Array<number>(16).fill(0);
const webpX = (w: number, h: number) => riff(bytes('VP8X', [10, 0, 0, 0, 0, 0, 0, 0, (w - 1) & 255, (w - 1) >> 8, 0, (h - 1) & 255, (h - 1) >> 8, 0], pad));
const webpLossy = (w: number, h: number) => riff(bytes('VP8 ', [30, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, w & 255, w >> 8, h & 255, h >> 8], pad));
const webpLossless = (w: number, h: number) => {
  const bits = ((w - 1) | ((h - 1) << 14)) >>> 0;
  return riff(bytes('VP8L', [20, 0, 0, 0, 0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, bits >>> 24], pad));
};

describe('imageInfo: the type and the size come from the bytes', () => {
  it.each([
    ['png', pngOf(256, 300), { type: 'image/png', width: 256, height: 300 }],
    ['progressive jpeg after other segments and fill bytes', jpegOf(512, 257), { type: 'image/jpeg', width: 512, height: 257 }],
    ['webp VP8X', webpX(256, 511), { type: 'image/webp', width: 256, height: 511 }],
    ['webp VP8', webpLossy(300, 256), { type: 'image/webp', width: 300, height: 256 }],
    ['webp VP8L', webpLossless(256, 400), { type: 'image/webp', width: 256, height: 400 }],
  ])('%s', (_name, file, out) => expect(imageInfo(file)).toEqual(out));

  it.each([
    ['svg', Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
    ['gif', Buffer.from('GIF89a\u0001\u0001')],
    ['html', Buffer.from('<!doctype html><script>1</script>'.padEnd(64))],
    ['empty', Buffer.alloc(0)],
    ['png cut in the header', pngOf(256, 256).subarray(0, 20)],
    ['png of zero width', pngOf(0, 256)],
    ['jpeg without a frame header', Buffer.from([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0])],
    ['jpeg cut in the frame header', jpegOf(256, 256).subarray(0, 20)],
    ['webp cut short', webpX(256, 256).subarray(0, 32)],
    ['riff that is not webp', riff(bytes('VP8X', pad, pad)).fill('WAVE', 8, 12)],
  ])('%s → null', (_name, file) => expect(imageInfo(file)).toBeNull());
});

// ---- the invitation file ----------------------------------------------------------------------------------------------

const HEAD = 'nick,platform,channel_name,channel_url,locale';

describe('parseInviteFile (AC-10)', () => {
  it('defaults: an empty channel name is the nick, an empty locale is en; quotes, CRLF and a BOM are read', () => {
    const f = parseInviteFile(`\ufeff${HEAD}\r\nAlex,twitch,,https://twitch.tv/alex,\r\nMia,YouTube,"Mia, live ""24/7""",youtube.com/@Mia,UK\r\n`);
    expect(f).toEqual({
      errors: [],
      warnings: [],
      rows: [
        { nick: 'Alex', platform: 'twitch', channelName: 'Alex', channelUrl: 'https://twitch.tv/alex', locale: 'en' },
        { nick: 'Mia', platform: 'youtube', channelName: 'Mia, live "24/7"', channelUrl: 'https://youtube.com/@Mia', locale: 'uk' },
      ],
    });
  });

  it('bad rows are reported by line number without their content; good ones stay', () => {
    const f = parseInviteFile(
      [HEAD, ',twitch,x,https://twitch.tv/a,en', 'Ann,twitch,x,javascript:alert(1),en', 'Bob,tiktok,x,https://a.tv/b,en', 'Cat,twitch,x,https://twitch.tv/c,de', 'Dan,twitch,x,https://twitch.tv/dan,en', 'Dan2,twitch,x,https://www.twitch.tv/DAN/,en'].join('\n'),
    )!;
    expect(f.rows.map((r) => r.nick)).toEqual(['Dan']);
    expect(f.errors.map((e) => /^line (\d+): /.exec(e)?.[1])).toEqual(['2', '3', '4', '5', '7']);
    expect(f.errors.join()).not.toMatch(/Ann|alert|Bob/);
  });

  it('a nick the site rules refuse is a warning, not an error', () => {
    const f = parseInviteFile(`${HEAD}\n${'N'.repeat(30)},twitch,Chan,https://twitch.tv/n,en`)!;
    expect(f.rows).toHaveLength(1);
    expect(f.warnings[0]).toMatch(/^line 2: /);
  });

  it('JSON works too; a file without the columns or with an open quote is unreadable', () => {
    expect(parseInviteFile(JSON.stringify([{ nick: 'Alex', channel_url: 'https://www.twitch.tv/alex' }]))?.rows[0]).toMatchObject({ platform: 'twitch', locale: 'en' });
    for (const bad of ['', 'a,b\n1,2', `${HEAD}\n"x`, '[1', '{"nick":"x"}']) expect(parseInviteFile(bad), bad).toBeNull();
  });

  it('channelKeyOf: one key per channel', () => {
    const k = channelKeyOf('https://twitch.tv/alex');
    for (const same of ['https://www.twitch.tv/Alex', 'https://m.twitch.tv/alex/', 'https://twitch.tv/alex?ref=x']) expect(channelKeyOf(same)).toBe(k);
    expect(channelKeyOf('https://youtube.com/channel/UCab')).not.toBe(channelKeyOf('https://youtube.com/channel/UCAB'));
  });

  it('csvLine and parseCsv are inverse', () => {
    const cells = ['a,b', 'c"d', 'e\nf', '', 'я'];
    expect(parseCsv(csvLine(cells))).toEqual([cells]);
  });
});

// ---- codes, states, limits, online, snapshot ----------------------------------------------------------------------------

describe('codes, states, limits', () => {
  it('codes are 8 characters of the alphabet and differ', () => {
    const many = Array.from({ length: 300 }, newStreamerCode);
    for (const c of many) expect(c).toMatch(STREAMER_CODE_PATTERN);
    expect(new Set(many).size).toBe(300);
  });
  it('states: revoked wins, used stays used after the season, an unused one expires', () => {
    const at = (usedAt: number | null, revokedAt: number | null, season = '2026-27') => inviteStatus({ usedAt, revokedAt, season }, '2026-27');
    expect([at(null, null), at(1, null), at(1, 2), at(null, null, '2025-26'), at(1, null, '2025-26')]).toEqual(['ready', 'used', 'revoked', 'expired', 'used']);
  });
  it.each([
    ['streamer-claim', 10, 60_000, 'fail-closed'],
    ['streamer-claim-ip-day', 30, 86_400_000, 'fail-closed'],
    ['streamer-lookup', 20, 60_000, 'memory'],
    ['streamer-lookup-day', 200, 86_400_000, 'memory'],
    ['streamer-avatar', 10, 600_000, undefined],
  ])('rate row %s', (key, limit, windowMs, onStoreDown) => {
    expect(rateLimitRegistry.find((r) => r.key === key)).toMatchObject({ limit, windowMs, ...(onStoreDown ? { onStoreDown } : {}) });
  });
});

describe('on the site now', () => {
  it('a beat counts for the online window, then the person is offline', async () => {
    const online = createStreamersOnline(() => createdOnce);
    const createdOnce = createMemoryStore({ now: () => 0 } as never);
    await online.beat('a', 1_000);
    await online.beat('b', 1_000 + STREAMER_ONLINE_MS);
    expect([...(await online.online(1_000 + STREAMER_ONLINE_MS))].sort()).toEqual(['a', 'b']);
    expect([...(await online.online(1_001 + STREAMER_ONLINE_MS))]).toEqual(['b']);
  });
  it('Redis down: nobody is online and a beat does not fail; another error is not hidden', async () => {
    const broken = (err: Error) => ({ zTouch: () => Promise.reject(err), zSince: () => Promise.reject(err) }) as unknown as FastStore;
    const down = createStreamersOnline(() => broken(new DependencyUnavailable('redis')));
    await expect(down.beat('a', 1)).resolves.toBeUndefined();
    expect((await down.online(1)).size).toBe(0);
    await expect(createStreamersOnline(() => broken(new TypeError('bug'))).online(1)).rejects.toThrow('bug');
  });
});

describe('the public snapshot', () => {
  it('never carries `pass:streamer`: open tabs and the live site refuse a snapshot with an unknown key', () => {
    const sel = (productId: string, amount: number) => ({ productId, price: { amount, currency: 'USD' as const }, priceVersion: 1 });
    const state = buildSnapshot({
      record: { ...DEFAULT_SITE_RECORD, at: '2026-12-23T00:00:00.000Z', productSelections: { pass: sel('p', 700), 'pass:streamer': sel('s', 1900) } },
      patches: {},
      catalogMeta: { generatedAt: '2026-11-01T00:00:00.000Z', tzdbVersion: '2026a' },
      channels: { siteState: 'site:state', liveStreams: 'live:streams', liveViewers: 'live:viewers', personalPrefix: 'user:#' },
    });
    expect(state.products.map((x) => x.key)).toEqual(['pass']);
    expect(JSON.stringify(state)).not.toContain('streamer');
    expect(parseSiteState(state)).not.toBeNull();
  });
});

// ---- the claim over an in-memory store --------------------------------------------------------------------------------

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const CODE = 'ABCD2345';
const CHANNEL = { name: 'Alex', url: 'https://twitch.tv/alex', platform: 'twitch' as const };

function world(opts: { nick?: string | null; verdict?: 'allow' | 'deny'; grantFailsOnce?: boolean; nickFails?: boolean } = {}) {
  const invite: InviteRow = { id: 'i1', code: CODE, season: '2026-27', nick: 'Alex', channel: CHANNEL, locale: 'en', createdAt: 1, usedAt: null, usedBy: null, revokedAt: null, erasedAt: null, origin: 'gift', openedAt: null, opens: 0 };
  const rows = new Map<string, StreamerRow>();
  const passes = new Map<string, string>();
  let nick = opts.nick ?? null;
  let failGrant = opts.grantFailsOnce ?? false;
  let beforeActivate: (() => void) | undefined;
  const store = {
    byAccount: async (_q: unknown, id: string) => rows.get(id) ?? null,
    async activate(_q: unknown, i: { accountId: string; season: string; source: 'purchase' | 'invite'; grantRef: string; channel: StreamerRow['channel']; at: number }) {
      beforeActivate?.();
      if (rows.has(i.accountId)) return false;
      rows.set(i.accountId, { accountId: i.accountId, season: i.season, source: i.source, grantRef: i.grantRef, channel: i.channel, hidden: false, createdAt: i.at, revokedAt: null, avatarId: null });
      return true;
    },
    inviteByCode: async (_q: unknown, c: string) => (c === CODE ? { ...invite } : null),
    async claimInvite(_q: unknown, _id: string, accountId: string, at: number) {
      if (invite.usedAt !== null || invite.revokedAt !== null) return null;
      invite.usedAt = at;
      invite.usedBy = accountId;
      return { ...invite };
    },
    async releaseInvite() {
      invite.usedAt = null;
      invite.usedBy = null;
    },
    setChannel: async (_q: unknown, id: string, channel: StreamerRow['channel']) => void (rows.get(id)!.channel = channel),
  } as unknown as StreamersStore;
  const deps: StreamersDeps = {
    db: async () => ({}) as never,
    now: () => Date.UTC(2026, 11, 24),
    season: () => ({ currentKey: '2026-27', currentEndMs: Date.UTC(2027, 0, 15) }),
    signInGate: async ({ subjectKind }) => (subjectKind === 'account' ? { ok: true, value: 'x@y.z' } : { ok: false, error: { code: 'unauthorized', reason: 'sign-in-required' } }),
    sale: async () => null,
    passes: {
      async grantPass({ holder, grantRef }) {
        if (failGrant) {
          failGrant = false;
          throw new Error('crash');
        }
        passes.set((holder as { account: string }).account, grantRef);
        return { kind: 'pass-owned' };
      },
      revokePass: async () => ({ pass: null, revoked: false }),
    },
    profiles: {
      get: async () => ({ nick }) as never,
      async patch(_id: string, p: { nick?: string }) {
        if (opts.nickFails) return { ok: false, error: { code: 'conflict' } } as never;
        nick = p.nick ?? nick;
        return { ok: true, value: {} } as never;
      },
    } as unknown as StreamersDeps['profiles'],
    verdict: () => ({ verdict: async () => ({ outcome: opts.verdict ?? 'allow' }) }) as never,
    newAuthorId: () => 'author',
    online: { beat: async () => undefined, online: async () => new Set() },
    newId: () => 'id',
    store,
    log: { info: () => {}, warn: () => {} },
  };
  const svc = createStreamersService(deps);
  const claim = (id: string) => svc.claim({ subject: id, subjectKind: 'account', code: CODE.toLowerCase(), country: 'UA' });
  return { svc, claim, invite, rows, passes, nick: () => nick, onActivate: (f: () => void) => (beforeActivate = f) };
}

describe('claim', () => {
  it('a crash between the code and the pass is finished by the same account', async () => {
    const w = world({ grantFailsOnce: true });
    await expect(w.claim(A)).rejects.toThrow('crash');
    expect(w.passes.size).toBe(0);
    expect(await w.claim(A)).toEqual({ ok: true, value: { status: 'activated', nickApplied: true } });
    expect(w.passes.get(A)).toBe('streamer-invite:i1');
    expect(w.nick()).toBe('Alex');
    expect(await w.claim(B)).toMatchObject({ error: { reason: 'invite-used' } });
  });

  it('a purchase that won during the claim gives the code back', async () => {
    const w = world();
    w.onActivate(() => w.rows.set(A, { accountId: A, season: '2026-27', source: 'purchase', grantRef: 'creem:1', channel: null, hidden: false, createdAt: 1, revokedAt: null, avatarId: null }));
    expect(await w.claim(A)).toMatchObject({ ok: false, error: { reason: 'streamer-owned' } });
    expect(w.invite.usedBy).toBeNull();
  });

  it('a taken nick does not break the activation', async () => {
    const w = world({ nickFails: true });
    expect(await w.claim(A)).toEqual({ ok: true, value: { status: 'activated', nickApplied: false } });
    expect(w.rows.has(A)).toBe(true);
  });

  it('the channel name goes through moderation, the picture limits through the bytes', async () => {
    const w = world({ verdict: 'deny' });
    await w.claim(A);
    expect(await w.svc.patch(A, { channel: { ...CHANNEL, name: 'Bad words' } })).toMatchObject({ error: { reason: 'channel-name' } });
    expect(await w.svc.patch(A, { channel: { ...CHANNEL, name: 'x'.repeat(41) } })).toMatchObject({ error: { reason: 'channel-name' } });
    // The unchanged name was judged before: only the link is replaced.
    expect(await w.svc.patch(A, { channel: { ...CHANNEL, url: 'https://twitch.tv/new' } })).toMatchObject({ ok: true, value: { channel: { url: 'https://twitch.tv/new' } } });
    expect(await w.svc.putAvatar(A, pngOf(513, 100))).toMatchObject({ error: { reason: 'avatar-size' } });
    expect(await w.svc.putAvatar(B, pngOf(256, 256))).toMatchObject({ error: { reason: 'not-streamer' } });
  });
});
