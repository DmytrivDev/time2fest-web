import { AboutJourneySkeleton, AboutSkeleton } from '@/components/skeleton/StaticSkeletons';
import { IS_DEMO_BUILD } from '@/lib/env';

/** Скелетон «Про нас»: шапка й сітка самої сторінки, замість вмісту - бруски. Демо має стару коротку сторінку (2026-12-30). */
export default function Loading() {
  return IS_DEMO_BUILD ? <AboutSkeleton /> : <AboutJourneySkeleton />;
}
