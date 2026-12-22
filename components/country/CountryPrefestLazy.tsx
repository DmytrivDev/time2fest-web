'use client';

/**
 * Блоки time2fest.com для сторінки країни повного сайту (`CountryPrefest`) — окремим шматком `next/dynamic` (з SSR: крихти
 * й посилання на сусідів є в статичному HTML). Умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки:
 * пакувальник обчислює її під час збирання, тож демо й передстартова збірка шматка (і його стилів) не беруть — `null`.
 */
import dynamic from 'next/dynamic';

const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

export const CountryPrefestCrumbsLazy = FULL
  ? dynamic(() => import('./CountryPrefest').then((m) => m.CountryPrefestCrumbs))
  : null;
export const CountryActionsLazy = FULL ? dynamic(() => import('./CountryPrefest').then((m) => m.CountryActions)) : null;
export const ExpectedCardsLazy = FULL ? dynamic(() => import('./CountryPrefest').then((m) => m.ExpectedCards)) : null;
export const CountryNeighboursLazy = FULL
  ? dynamic(() => import('./CountryPrefest').then((m) => m.CountryNeighbours))
  : null;
