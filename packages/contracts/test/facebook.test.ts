/** SPEC-21b: which Facebook addresses are one video, and how such a video is named. */
import { describe, expect, it } from 'vitest';
import { CANDIDATE_ID_PATTERN, facebookUrl, isFacebookId, parseFacebookUrl, streamPageUrl, VIDEO_ID_PATTERN } from '../src';
import { AgentProposeBodySchema, ReviewDecideBodySchema, StreamsActionBodySchema } from '../src/schemas';

const N = '1234567890123456';

describe('Facebook addresses', () => {
  it.each([
    [`https://www.facebook.com/cityoflome/videos/${N}/`, 'cityoflome'],
    [`https://m.facebook.com/cityoflome/videos/${N}?ref=sharing&fbclid=abc#x`, 'cityoflome'],
    [`http://facebook.com/ville.de.lome/videos/reveillon-2027/${N}/`, 'ville.de.lome'],
    [`https://es-es.facebook.com/cityoflome/videos/vb.100064/${N}/?type=3`, 'cityoflome'],
    [`https://www.facebook.com/100064000000000/videos/${N}`, null],
    [`https://www.facebook.com/watch/?v=${N}&ref=external`, null],
    [`https://web.facebook.com/watch/live/?ref=watch_permalink&v=${N}`, null],
    [`  https://www.facebook.com/video.php?v=${N}  `, null],
  ])('%s', (url, page) => {
    expect(parseFacebookUrl(url)).toEqual({ ok: true, id: `fb:${N}`, page });
  });

  it.each([
    'https://www.facebook.com/cityoflome',
    'https://www.facebook.com/profile.php?id=100064000000000',
    `https://www.facebook.com/groups/12345678/videos/${N}`,
    `https://www.facebook.com/groups/12345678/posts/${N}`,
    `https://www.facebook.com/reel/${N}`,
    'https://www.facebook.com/cityoflome/reels/',
    'https://www.facebook.com/cityoflome/videos/',
    'https://www.facebook.com/cityoflome/videos/live',
    'https://www.facebook.com/watch/',
    `https://www.facebook.com/watch/?v=${N}&v=9999999999`,
    `https://www.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Fwatch%2F%3Fv%3D${N}`,
    `https://l.facebook.com/l.php?u=https%3A%2F%2Fwww.facebook.com%2Fwatch%2F%3Fv%3D${N}`,
    'https://www.facebook.com/share/v/AbCdEf123/',
    `https://www.facebook.com/plugins/video.php?href=x&v=${N}`,
    `https://facebook.com.evil.example/watch/?v=${N}`,
    `https://evilfacebook.com/watch/?v=${N}`,
    `https://user:pass@www.facebook.com/watch/?v=${N}`,
    `https://www.facebook.com:8443/watch/?v=${N}`,
    `ftp://www.facebook.com/watch/?v=${N}`,
    `javascript:alert(${N})`,
    `https://www.facebook.com/%E0%A4%A/videos/${N}`,
    'https://www.youtube.com/watch?v=abcdefghijk',
    'facebook',
    '',
  ])('refused: %s', (url) => {
    expect(parseFacebookUrl(url)).toEqual({ ok: false, reason: 'facebook-not-video' });
  });

  it('a short link has a refusal of its own', () => {
    for (const url of ['https://fb.watch/aBcD1234/', 'http://www.fb.watch/x']) expect(parseFacebookUrl(url)).toEqual({ ok: false, reason: 'facebook-short-link' });
  });

  it('the key is never a YouTube id and gives the address back', () => {
    const id = `fb:${N}`;
    expect([isFacebookId(id), CANDIDATE_ID_PATTERN.test(id), VIDEO_ID_PATTERN.test(id)]).toEqual([true, true, false]);
    // A key may be eleven characters long too: the colon keeps it apart.
    expect(VIDEO_ID_PATTERN.test('fb:12345678')).toBe(false);
    expect(isFacebookId('fbx12345678')).toBe(false);
    expect(parseFacebookUrl(facebookUrl(id))).toEqual({ ok: true, id, page: null });
    expect(streamPageUrl(id)).toBe(`https://www.facebook.com/video.php?v=${N}`);
    expect(streamPageUrl('abcdefghijk')).toBe('https://www.youtube.com/watch?v=abcdefghijk');
    expect(streamPageUrl('"><script>')).toBe('');
  });
});

describe('Facebook in the bodies', () => {
  const url = `https://www.facebook.com/watch/?v=${N}`;
  it('the agent gives the event and the page that names it', () => {
    const body = { facebookUrl: url, eventId: 'evt_lome_2027', evidenceUrl: 'https://example.org/live' };
    expect(AgentProposeBodySchema.safeParse({ ...body, city: 'Kara', startsAt: '2026-12-31T22:00:00.000Z', note: 'n' }).success).toBe(true);
    for (const bad of [{ facebookUrl: url, eventId: 'e' }, { facebookUrl: url, evidenceUrl: body.evidenceUrl }, { ...body, videoId: 'abcdefghijk' }, { ...body, startsAt: 'soon' }]) {
      expect(AgentProposeBodySchema.safeParse(bad).success).toBe(false);
    }
    expect(AgentProposeBodySchema.safeParse({ videoId: `fb:${N}` }).success).toBe(false);
  });
  it('the owner adds an address and decides about its key', () => {
    expect(StreamsActionBodySchema.safeParse({ action: 'candidate-add', facebookUrl: url, eventId: 'e' }).success).toBe(true);
    expect(StreamsActionBodySchema.safeParse({ action: 'candidate-add', videoId: `fb:${N}` }).success).toBe(false);
    expect(StreamsActionBodySchema.safeParse({ action: 'approve', videoId: `fb:${N}`, eventId: 'e' }).success).toBe(true);
    expect(ReviewDecideBodySchema.safeParse({ videoId: `fb:${N}`, eventId: 'e', choice: 'yes' }).success).toBe(true);
  });
});
