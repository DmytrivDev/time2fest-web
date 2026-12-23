/**
 * Тестова підміна `components/shell/FullSiteLazy.tsx` (alias у `vitest.config.ts`): у збірці підвал і значки меню
 * повного сайту — шматки `next/dynamic`, у тестах — самі компоненти, синхронно.
 */
export { FullSiteFooter as FullSiteFooterLazy } from '@/components/shell/FullSiteFooter';
export { SocialLinks as SocialLinksLazy } from '@/components/prelaunch/SocialIcon';
