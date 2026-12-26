import { describe, expect, it } from 'vitest';
import { applyChannelKey, applyPlatformOf, applyUtmOf, checkApply, cleanApplyChannel, cleanApplyUtm } from '../src/index';

describe('Streamer Pass application', () => {
  it.each([
    ['youtube.com/@nova', 'https://youtube.com/@nova', 'youtube'],
    ['https://www.youtube.com/@nova?si=x&utm_source=ig', 'https://www.youtube.com/@nova', 'youtube'],
    [' twitch.tv/nova ', 'https://twitch.tv/nova', 'twitch'],
    ['https://www.tiktok.com/@nova?_t=1&_r=1', 'https://www.tiktok.com/@nova', 'tiktok'],
    ['kick.com/nova', 'https://kick.com/nova', 'kick'],
    ['instagram.com/nova?igsh=1', 'https://instagram.com/nova', 'instagram'],
    ['https://www.facebook.com/profile.php?id=100&mibextid=z', 'https://www.facebook.com/profile.php?id=100', 'facebook'],
    ['nova.example/live', 'https://nova.example/live', 'other'],
  ])('%s', (raw, url, platform) => {
    expect(cleanApplyChannel(raw)).toBe(url);
    expect(applyPlatformOf(url)).toBe(platform);
  });

  it.each(['', '@nova', 'nova', 'twitch.tv', 'https://youtube.com/', 'http://', 'javascript:alert(1)', 'ftp://a.b/c', 'a b.com/x', `kick.com/${'x'.repeat(1_200)}`])('not a channel link: %s', (raw) => {
    expect(cleanApplyChannel(raw)).toBeNull();
  });

  it('a look-alike host is not a platform', () => {
    expect(applyPlatformOf('https://youtube.com.evil.example/@x')).toBe('other');
    expect(applyPlatformOf('https://notyoutube.com/@x')).toBe('other');
  });

  it('one key per channel, different channels differ', () => {
    const key = (x: string) => applyChannelKey(cleanApplyChannel(x)!);
    expect(new Set(['youtube.com/@Nova', 'https://m.youtube.com/@nova/videos', 'www.youtube.com/@nova/'].map(key)).size).toBe(1);
    expect(key('twitch.tv/nova/about')).toBe(key('https://www.twitch.tv/Nova'));
    expect(key('facebook.com/profile.php?id=1')).not.toBe(key('facebook.com/profile.php?id=2'));
    expect(key('youtube.com/channel/UCa')).not.toBe(key('youtube.com/channel/UCb'));
    expect(key('youtube.com/channel/UCa')).not.toBe(key('youtube.com/channel/UCA'));
  });

  it('keeps the four valid utm values and drops the rest without a refusal', () => {
    expect(applyUtmOf('?utm_source=meta&utm_medium=paid&utm_campaign=streamers_nye27&utm_content=streamer-reel&utm_term=x&fbclid=y')).toEqual({ source: 'meta', medium: 'paid', campaign: 'streamers_nye27', content: 'streamer-reel' });
    expect(applyUtmOf('?utm_source=a%20b&utm_medium=&utm_campaign=ok.1&utm_content=%3Cb%3E')).toEqual({ campaign: 'ok.1' });
    expect(applyUtmOf('')).toBeUndefined();
    expect(cleanApplyUtm({ source: 'x'.repeat(65), medium: 'x'.repeat(64), campaign: 5, term: 'x' })).toEqual({ medium: 'x'.repeat(64) });
    for (const bad of [undefined, null, 'meta', 7, [], {}]) expect(cleanApplyUtm(bad)).toBeUndefined();
  });

  it('names what is wrong in every field and cleans the rest', () => {
    expect(checkApply({})).toEqual({ ok: false, errors: { channel: 'empty', name: 'empty', channelName: 'empty', email: 'empty' } });
    expect(checkApply({ channel: 'x', name: 'n'.repeat(61), channelName: 'c'.repeat(101), email: 'a@b' })).toEqual({
      ok: false,
      errors: { channel: 'invalid', name: 'long', channelName: 'long', email: 'invalid' },
    });
    expect(checkApply({ channel: 'kick.com/a', name: ' A\u202e\n B ', channelName: 'C', email: 'A@B.co' })).toMatchObject({ ok: true, value: { name: 'A B', email: 'a@b.co' } });
  });
});
