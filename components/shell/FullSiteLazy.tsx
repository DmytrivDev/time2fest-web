'use client';

/**
 * Частини time2fest.com в оболонці повного сайту (підвал, значки соцмереж у меню) — окремими шматками `next/dynamic` (з
 * SSR: вони є в статичному HTML). Умова — та сама, що `FULL_SITE_BUILD`, але прямо зі змінних збірки: пакувальник
 * обчислює її під час збирання, тож демо цих шматків і стилів time2fest.com (`site.module.css`) не бере — `null`, і порядок
 * його CSS не змінюється (SPEC-24 AC-28, як `FestiveHomeLazy`).
 */
import dynamic from 'next/dynamic';

const SITE = !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1');
const FULL =
  !(process.env.NEXT_PUBLIC_ENV === 'test' && process.env.NEXT_PUBLIC_DEMO === '1') && process.env.NEXT_PUBLIC_PRELAUNCH !== '1';

export const FullSiteFooterLazy = FULL ? dynamic(() => import('./FullSiteFooter').then((m) => m.FullSiteFooter), { loading: () => null }) : null;
export const SocialLinksLazy = SITE ? dynamic(() => import('@/components/prelaunch/SocialIcon').then((m) => m.SocialLinks), { loading: () => null }) : null;
