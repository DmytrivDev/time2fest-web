// Передстарт 1.8: куди «Додати в календар» веде на кожній платформі.
import { describe, expect, it } from 'vitest';
import { calendarAction, detectCalendarPlatform } from '@/lib/prefest/calendarPlatform';

const UA = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  // iPadOS 13+ видає себе за Mac.
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  linux: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('detectCalendarPlatform', () => {
  it('iPhone (Safari і Chrome) — ios', () => {
    expect(detectCalendarPlatform({ userAgent: UA.iphone, platform: 'iPhone', maxTouchPoints: 5 })).toBe('ios');
    expect(detectCalendarPlatform({ userAgent: UA.iphoneChrome })).toBe('ios');
  });
  it('iPad з UA Mac, але з дотиком — ios; справжній Mac — mac', () => {
    expect(detectCalendarPlatform({ userAgent: UA.ipad, platform: 'MacIntel', maxTouchPoints: 5 })).toBe('ios');
    expect(detectCalendarPlatform({ userAgent: UA.mac, platform: 'MacIntel', maxTouchPoints: 0 })).toBe('mac');
    expect(detectCalendarPlatform({ userAgent: UA.mac, platform: 'macOS' })).toBe('mac');
  });
  it('Android (у UA є Linux) — android, а не other', () => {
    expect(detectCalendarPlatform({ userAgent: UA.android, platform: 'Android', maxTouchPoints: 5 })).toBe('android');
    expect(detectCalendarPlatform({ userAgent: UA.android, platform: 'Linux armv8l' })).toBe('android');
  });
  it('Windows — windows; Linux і невідоме — other', () => {
    expect(detectCalendarPlatform({ userAgent: UA.windows, platform: 'Win32' })).toBe('windows');
    expect(detectCalendarPlatform({ userAgent: UA.linux, platform: 'Linux x86_64' })).toBe('other');
    expect(detectCalendarPlatform({ userAgent: '' })).toBe('other');
  });
});

describe('calendarAction', () => {
  it('Android, Windows — Google; iOS, Mac — Apple (.ics); інше — меню', () => {
    expect(calendarAction('android')).toBe('google');
    expect(calendarAction('windows')).toBe('google');
    expect(calendarAction('ios')).toBe('apple');
    expect(calendarAction('mac')).toBe('apple');
    expect(calendarAction('other')).toBe('menu');
  });
});
