'use client';

/**
 * Аналітика й реклама повного сайту для домену (SPEC-22b M2) — те саме, що в оболонці передстартового сайту
 * (`components/prelaunch/SiteShell.tsx`), з тією самою згодою: Plerdy — лише з «Аналітикою», Meta Pixel — лише з
 * «Маркетингом» і без сигналу GPC/DNT, зміна згоди — тегу Google (Consent Mode v2), події GA4 за кліками кнопок паса.
 * Кожен завантажувач сам перевіряє хост (лише time2fest.com). Ставиться лише в збірці `prod` (`app/layout.tsx`).
 * Згоду пише плашка cookies повного сайту (`components/legal/CookieLayer.tsx`) у той самий `guest.consent`.
 */
import { GaClickEvents } from '@/components/prelaunch/GaClickEvents';
import { GoogleConsentSync } from '@/components/prelaunch/GoogleConsentSync';
import { MetaPixelLoader } from '@/components/prelaunch/MetaPixelLoader';
import { PlerdyLoader } from '@/components/prelaunch/PlerdyLoader';

export function MarketingTags() {
  return (
    <>
      <PlerdyLoader />
      <MetaPixelLoader />
      <GoogleConsentSync />
      <GaClickEvents />
    </>
  );
}
