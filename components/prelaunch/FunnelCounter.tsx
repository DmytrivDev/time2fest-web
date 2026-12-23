'use client';

/**
 * Знеособлений лічильник воронки реклами (`lib/analytics/funnel`): на кожній сторінці читає мітку з адреси, після 2 с
 * видимої вкладки рахує вхід з оголошення, а блок «Що дає пас» на екрані — крок `perks`. Нічого не пише на пристрій.
 * Передстарт — у `SiteShell`; повний сайт — у кореневій розкладці (2026-12-22). Переходи в межах сайту без
 * перезавантаження (повний сайт) перезапускають перевірку на новій сторінці; кожен крок однаково рахується раз.
 */
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { ENTRY_VISIBLE_MS, funnelEntryVisible, funnelReadUrl, funnelStep } from '@/lib/analytics/funnel';

const PERKS = '[data-block="pass-perks"]';

export function FunnelCounter() {
  const pathname = usePathname();
  useEffect(() => {
    funnelReadUrl(window.location.search);
    // Видимий час вкладки: таймер іде, лише поки сторінку видно.
    let left = ENTRY_VISIBLE_MS;
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      left -= Date.now() - since;
    };
    const start = () => {
      if (timer !== undefined || left <= 0) return;
      since = Date.now();
      timer = setTimeout(() => {
        timer = undefined;
        left = 0;
        funnelEntryVisible();
      }, left);
    };
    const onVisibility = () => (document.visibilityState === 'visible' ? start() : stop());
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();

    let observer: IntersectionObserver | undefined;
    const perks = document.querySelector(PERKS);
    if (perks && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting) || document.visibilityState !== 'visible') return;
          funnelStep('perks');
          observer?.disconnect();
        },
        { threshold: 0.2 },
      );
      observer.observe(perks);
    }
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, [pathname]);
  return null;
}
