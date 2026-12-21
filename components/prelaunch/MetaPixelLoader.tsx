'use client';

/**
 * Meta Pixel (owner decision 2026-12-21), same gating as `PlerdyLoader`: only on time2fest.com, only after the
 * "marketing" cookie category is granted, never with a GPC/DNT signal. Revoking consent removes `_fbp`/`_fbc` and
 * reloads the page so the running script stops. PageView on every route (client-side navigations included),
 * ViewContent on the pass page. InitiateCheckout is sent from the pass store (`stores/pass.ts`).
 */
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useGuestStore } from '@/stores/guest';
import { PASS_CURRENCY, PASS_VALUE } from '@/lib/analytics/track';
import {
  META_PASS,
  captureLandingFbclid,
  clearMetaCookies,
  ensureFbc,
  hasPrivacySignal,
  isMetaHost,
  isPassPath,
  loadMetaPixel,
  metaTrack,
} from '@/lib/analytics/metaPixel';

export function MetaPixelLoader(): null {
  const granted = useGuestStore((g) => g.consent.answered && g.consent.marketing);
  const pathname = usePathname();
  const loaded = useRef(false);
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    captureLandingFbclid(window.location.search);
  }, []);

  useEffect(() => {
    if (!isMetaHost(window.location.hostname)) return;
    const allowed = granted && !hasPrivacySignal(navigator, window);
    if (allowed) {
      ensureFbc(document, window.location, Date.now());
      loadMetaPixel();
      loaded.current = true;
    } else if (loaded.current) {
      clearMetaCookies(document, window.location.hostname);
      window.location.reload();
    }
  }, [granted]);

  useEffect(() => {
    if (!loaded.current || !granted || pathname === lastPath.current) return;
    lastPath.current = pathname;
    metaTrack('PageView');
    if (isPassPath(pathname)) metaTrack('ViewContent', { ...META_PASS, value: PASS_VALUE, currency: PASS_CURRENCY });
  }, [granted, pathname]);

  return null;
}
