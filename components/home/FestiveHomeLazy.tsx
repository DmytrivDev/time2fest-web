'use client';

/**
 * Блоки time2fest.com для святкової головної повного сайту (`FestiveHome`) — окремим шматком `next/dynamic` (з SSR: блоки є
 * в статичному HTML). Умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки: пакувальник обчислює її під час
 * збирання, тож демо й передстартова збірка шматка (і його стилів) не беруть — `null` (як `CountryPrefestLazy`).
 */
import dynamic from 'next/dynamic';

const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

export const FestiveSectionsLazy = FULL ? dynamic(() => import('./FestiveHome').then((m) => m.FestiveSections), { loading: () => null }) : null;
export const FestiveHeroLazy = FULL ? dynamic(() => import('./FestiveHome').then((m) => m.FestiveHero), { loading: () => null }) : null;
