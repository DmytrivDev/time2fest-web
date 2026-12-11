'use client';

/** Передає зміну згоди з плашки cookies тегу Google (Consent Mode v2); сам тег ставить `GOOGLE_TAG_SCRIPT` у <head>. */
import { useEffect } from 'react';
import { useGuestStore } from '@/stores/guest';

type GtagWindow = Window & { gtag?: (...args: unknown[]) => void };

export function GoogleConsentSync(): null {
  const analytics = useGuestStore((g) => g.consent.answered && g.consent.analytics);
  const marketing = useGuestStore((g) => g.consent.answered && g.consent.marketing);
  useEffect(() => {
    const gtag = (window as GtagWindow).gtag;
    if (!gtag) return;
    const m = marketing ? 'granted' : 'denied';
    gtag('consent', 'update', {
      ad_storage: m,
      ad_user_data: m,
      ad_personalization: m,
      analytics_storage: analytics ? 'granted' : 'denied',
    });
  }, [analytics, marketing]);
  return null;
}
