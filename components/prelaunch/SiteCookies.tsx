'use client';

/**
 * Згода на cookies передстартового сайту (дрібниці перед Creem, 2026-12-03): наявні `CookieBanner` і `CookieSettings`
 * сайту свята, без нового вигляду. Категорії — лише справжні: «Необхідні» (вхід, пристрій, налаштування) завжди
 * увімкнені; необов’язкових cookies на передстарті немає (аналітики й маркетингу немає — рішення власника 2026-12-01;
 * «Відео з Facebook» з’явиться разом із трансляціями), тож у «Налаштуваннях» — рядок, що їх немає.
 * - «Прийняти», «Лише необхідні» і × записують однаковий вибір (усе необов’язкове вимкнено): прийняти тут нічого
 *   більше, і згода не переноситься на майбутнє відео з Facebook, про яке людина ще не читала.
 * - Вибір пам’ятається в `guest.consent` (`localStorage`, як на сайті свята); «Налаштування cookies» у підвалі — будь-коли.
 * - Десктоп і планшет — смуга внизу завширшки зі сторінку; телефон вертикально — картка; телефон горизонтально — смуга
 *   компактна.
 */
import { useTranslations } from 'next-intl';
import { useState, useSyncExternalStore } from 'react';
import { COOKIES_WINDOW_ID, useCookieSettings, useHydrated, useReservedBottom } from '@/components/legal/CookieLayer';
import { CookieBanner, type CookieChoices } from '@/components/legal/Cookies';
import { useOverlay } from '@/components/shell/OverlayManager';
import { applyConsent, dismissSaveFailed, NECESSARY_ONLY, retryConsent, useConsentSaveFailed } from '@/lib/offers/cookieFlow';
import { useGuestStore } from '@/stores/guest';
import s from './site.module.css';

/** Необов’язкових категорій на передстарті немає. */
export const PRELAUNCH_OPTIONAL_COOKIES: readonly (keyof CookieChoices)[] = [];

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => undefined;
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => !!window.matchMedia?.(query).matches,
    () => false,
  );
}

/** Чи видна плашка згоди (підказка мови чекає, поки її не закриють). */
export function useCookieBannerVisible(): boolean {
  const hydrated = useHydrated();
  const answered = useGuestStore((g) => g.consent.answered);
  const failed = useConsentSaveFailed();
  const { current } = useOverlay();
  return hydrated && (!answered || failed) && current?.id !== COOKIES_WINDOW_ID;
}

export function SiteCookieLayer() {
  const visible = useCookieBannerVisible();
  const failed = useConsentSaveFailed();
  const openSettings = useCookieSettings(PRELAUNCH_OPTIONAL_COOKIES);
  const wide = useMedia('(min-width: 768px)');
  const landscape = useMedia('(orientation: landscape)');
  const [el, setEl] = useState<HTMLElement | null>(null);
  useReservedBottom(el, visible);
  if (!visible) return null;
  const bar = wide || landscape;
  return (
    <CookieBanner
      ref={setEl}
      variant={bar ? 'bar' : 'card'}
      compact={!wide && landscape}
      saveFailed={failed}
      className={wide ? s.cookieBar : 't2f-cookie-phone'}
      onAccept={() => applyConsent(NECESSARY_ONLY)}
      onNecessaryOnly={() => applyConsent(NECESSARY_ONLY)}
      onClose={() => (failed ? dismissSaveFailed() : applyConsent(NECESSARY_ONLY))}
      onCustomize={openSettings}
      onRetry={() => {
        retryConsent();
      }}
    />
  );
}

/** «Налаштування cookies» у підвалі: відкриває те саме вікно будь-коли. */
export function CookieSettingsLink({ className }: { className?: string }) {
  const t = useTranslations('prelaunch.footer');
  const openSettings = useCookieSettings(PRELAUNCH_OPTIONAL_COOKIES);
  return (
    <button type="button" className={className} onClick={openSettings} data-cookie-settings="">
      {t('cookieSettings')}
    </button>
  );
}
