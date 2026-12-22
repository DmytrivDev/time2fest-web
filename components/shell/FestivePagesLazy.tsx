'use client';

/**
 * «Допомога» й 404 time2fest.com для повного сайту (`FestivePages`) — окремим шматком `next/dynamic` (з SSR: вміст є в
 * статичному HTML). Ці адреси є і в демо, тож умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки:
 * пакувальник обчислює її під час збирання, і демо шматка (і стилів time2fest.com) не бере — `null` (як `FestiveHomeLazy`).
 */
import dynamic from 'next/dynamic';

const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

export const FestiveHelpLazy = FULL ? dynamic(() => import('./FestivePages').then((m) => m.FestiveHelp), { loading: () => null }) : null;
export const FestiveNotFoundLazy = FULL ? dynamic(() => import('./FestivePages').then((m) => m.FestiveNotFound), { loading: () => null }) : null;
