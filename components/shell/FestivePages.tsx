'use client';

/**
 * Сторінки time2fest.com у повному сайті (SPEC-22b): «Ціни», «Допомога» з формою звернення і 404 — ті самі тексти й вигляд,
 * що на time2fest.com (`components/prelaunch/*Page.tsx`), в оболонці повного сайту (`FestiveSitePage`).
 * Лише повний сайт: «Ціни» — `app/pricing/page.full.tsx`, «Допомога» й 404 — через `FestivePagesLazy`.
 */
import { HelpBody } from '@/components/prelaunch/HelpPage';
import { NotFoundBody } from '@/components/prelaunch/NotFoundPage';
import { PricingBody } from '@/components/prelaunch/PricingPage';
import type { SiteData } from '@/lib/prelaunch/site';
import { FestiveSitePage } from './FestiveSitePage';

export function FestivePricing({ data }: { data: SiteData }) {
  return (
    <FestiveSitePage data={data} page="S-PL-PRICING">
      <PricingBody />
    </FestiveSitePage>
  );
}

export function FestiveHelp({ data }: { data: SiteData }) {
  return (
    <FestiveSitePage data={data} page="S-PL-HELP">
      <HelpBody />
    </FestiveSitePage>
  );
}

export function FestiveNotFound({ data }: { data: SiteData }) {
  return (
    <FestiveSitePage data={data} page="S-PL-404">
      <NotFoundBody />
    </FestiveSitePage>
  );
}
