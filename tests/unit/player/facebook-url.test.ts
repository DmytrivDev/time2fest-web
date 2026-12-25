import { describe, expect, it } from 'vitest';
import { isPlayable } from '@/lib/engine/sourceStatus';
import { selectSource } from '@/lib/player/chain';
import { facebookEmbedUrl, isFacebookVideoUrl } from '@/lib/player/facebook';
import type { PlayerSource } from '@/lib/player/types';

const GOOD = 'https://www.facebook.com/video.php?v=1234567890';

describe('isFacebookVideoUrl: лише https-сторінка facebook.com', () => {
  it.each([GOOD, 'https://facebook.com/page/videos/1234567890/', 'https://m.facebook.com/watch/?v=1234567890', 'https://web.facebook.com/watch/live/?v=1234567890'])('так: %s', (url) => {
    expect(isFacebookVideoUrl(url)).toBe(true);
  });
  it.each([
    '',
    undefined,
    'facebook.com/video.php?v=1',
    'http://www.facebook.com/video.php?v=1234567890',
    'javascript:alert(1)//facebook.com/',
    'https://facebook.com.evil.example/video.php?v=1234567890',
    'https://evilfacebook.com/video.php?v=1234567890',
    'https://evil.example/?u=https://www.facebook.com/video.php',
    'https://www.facebook.com@evil.example/video.php',
    'https://user:pass@www.facebook.com/video.php?v=1234567890',
    'https://www.facebook.com:8443/video.php?v=1234567890',
    'https://www.facebook.com/',
  ])('ні: %s', (url) => {
    expect(isFacebookVideoUrl(url)).toBe(false);
    expect(facebookEmbedUrl(url)).toBeNull();
  });
});

describe('facebookEmbedUrl', () => {
  it('адреса відео — одним закодованим параметром', () => {
    const src = facebookEmbedUrl(`${GOOD}&autoplay=false`)!;
    expect(src.startsWith('https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2F')).toBe(true);
    const q = new URL(src).searchParams;
    expect(Object.fromEntries(q)).toEqual({ href: `${GOOD}&autoplay=false`, show_text: 'false', autoplay: 'true', mute: '1' });
  });
});

describe('ланцюжок', () => {
  const fb = (url: string): PlayerSource => ({ id: 'fb', platform: 'facebook', url, order: 0, status: 'live', embeddable: true, isLive: true });
  const select = (url: string) => selectSource({ slot: 'main', eventId: 'e', sources: [fb(url)], failed: [], facebookConsent: true, now: 1 }).kind;
  it('чужа адреса — джерела наче немає', () => {
    expect(select(GOOD)).toBe('source');
    expect(select('https://evil.example/video')).toBe('countdown-scene');
    expect(isPlayable(fb(GOOD) as never, 1)).toBe(true);
    expect(isPlayable(fb('https://evil.example/video') as never, 1)).toBe(false);
  });
});
