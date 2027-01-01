/**
 * Каркас сторінки до свята (`SiteShell`): що для якої сторінки відкрито. Один запис на сторінку; сама сторінка - один файл
 * в `app/`, а статус (`PREFEST`) вирішує, які блоки в ній показати (рішення власника 2026-12-24).
 */
import type { PageKey } from '@/lib/prelaunch/href';

export interface PrefestFrame {
  current?: PageKey;
  /** Позначка сторінки для перевірок і знімків (`data-page`). */
  page: string;
  mainId?: string | null;
  ownMain?: boolean;
  skipTo?: string;
  solo?: boolean;
  pinned?: boolean;
  langPath?: string;
  sideInPage?: boolean;
}

export const PREFEST_FRAMES = {
  account: { current: 'account', page: 'S-ACCOUNT', mainId: null, solo: true },
  passport: { current: 'passport', page: 'S-PL-PASSPORT', solo: true, pinned: true, mainId: null },
  rating: { current: 'rating', page: 'S-PL-RATING', solo: true, pinned: true, mainId: null },
  schedule: { current: 'schedule', page: 'S-SCHEDULE', solo: true, pinned: true },
  scheduleShare: { current: 'schedule', page: 'S-SCHEDULE-SHARE', solo: true, pinned: true },
  tvInfo: { current: 'tvInfo', page: 'S-PL-TV-INFO', pinned: true, mainId: null },
  pass: { current: 'pass', page: 'S-PL-PASS', sideInPage: true },
  countries: { current: 'countries', page: 'S-PL-COUNTRIES', pinned: true },
  gift: { current: 'gift', page: 'S-GIFT', ownMain: true, skipTo: 'content' },
  streamer: { current: 'streamer', page: 'S-STREAMER', ownMain: true, skipTo: 'content' },
  apply: { current: 'apply', page: 'S-APPLY', ownMain: true, skipTo: 'content' },
  survey: { current: 'survey', page: 'S-SURVEY', ownMain: true, skipTo: 'content' },
  myGifts: { current: 'myGifts', page: 'S-MY-GIFTS', ownMain: true, skipTo: 'content' },
  login: { current: 'login', page: 'S-AUTH', ownMain: true, skipTo: 'main' },
  signup: { current: 'signup', page: 'S-AUTH-signup', ownMain: true, skipTo: 'main' },
  pricing: { current: 'pricing', page: 'S-PL-PRICING' },
  help: { current: 'help', page: 'S-PL-HELP' },
  about: { current: 'about', page: 'S-ABOUT' },
  games: { page: 'S-GAMES', langPath: '/games/' },
  gamesScene: { page: 'S-GAMES-SCENE', langPath: '/games/scene/' },
  gamesOrder: { page: 'S-GAMES-ORDER', langPath: '/games/new-year-order/' },
  gamesTemperature: { page: 'S-GAMES-TEMPERATURE', langPath: '/games/temperature/' },
  gamesWeather: { page: 'S-GAMES-WEATHER', langPath: '/games/weather/' },
  notFound: { page: 'S-PL-404', langPath: '/' },
} as const satisfies Record<string, PrefestFrame>;
export type FramedPage = keyof typeof PREFEST_FRAMES;
