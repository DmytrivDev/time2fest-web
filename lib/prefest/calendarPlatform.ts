/**
 * «Додати в календар» (передстарт 1.8): куди вести подію на цій платформі.
 * - Android і Windows — Google Календар у новій вкладці (на Android він відкривається застосунком чи сторінкою).
 * - iPhone, iPad і Mac — файл `.ics` для «Календаря» Apple.
 * - Решта (Linux, невідоме) — коротке меню: Google, Outlook.com, Apple / `.ics`.
 */
export type CalendarPlatform = 'android' | 'windows' | 'ios' | 'mac' | 'other';

export interface PlatformHints {
  userAgent: string;
  /** `navigator.userAgentData.platform` чи `navigator.platform`. */
  platform?: string;
  /** `navigator.maxTouchPoints`: iPadOS видає себе за Mac, але має сенсорний екран. */
  maxTouchPoints?: number;
}

/** Платформа з рядків браузера (чиста функція). */
export function detectCalendarPlatform({ userAgent, platform = '', maxTouchPoints = 0 }: PlatformHints): CalendarPlatform {
  const ua = userAgent;
  if (/android/i.test(ua) || /android/i.test(platform)) return 'android';
  if (/iphone|ipad|ipod/i.test(ua) || /^(iphone|ipad|ipod)/i.test(platform)) return 'ios';
  if (/macintosh|mac os x/i.test(ua) || /^mac/i.test(platform)) return maxTouchPoints > 1 ? 'ios' : 'mac';
  if (/windows/i.test(ua) || /^win/i.test(platform)) return 'windows';
  return 'other';
}

/** Що робить кнопка: Google, файл Apple чи меню на вибір. */
export function calendarAction(p: CalendarPlatform): 'google' | 'apple' | 'menu' {
  if (p === 'android' || p === 'windows') return 'google';
  if (p === 'ios' || p === 'mac') return 'apple';
  return 'menu';
}

/** Платформа цього браузера (на сервері — `other`). */
export function currentCalendarPlatform(): CalendarPlatform {
  if (typeof navigator === 'undefined') return 'other';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return detectCalendarPlatform({
    userAgent: nav.userAgent ?? '',
    platform: nav.userAgentData?.platform || nav.platform || '',
    maxTouchPoints: nav.maxTouchPoints ?? 0,
  });
}
