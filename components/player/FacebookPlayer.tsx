'use client';

/**
 * Вбудований плеєр Facebook (SPEC-21b): звичайний iframe без SDK. Ставиться на місце відео лише після згоди людини — до неї
 * сторінка не робить жодного запиту до facebook.com (`FacebookConsentCard`). Iframe нічого не каже ні про стан, ні про
 * помилки, ні про звук, тож звуком керує сам Facebook, а наша кнопка звуку неактивна. Нічого поверх.
 */
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { facebookEmbedUrl } from '@/lib/player/facebook';

export function FacebookPlayer({ url }: { url: string }) {
  const t = useTranslations('player');
  const src = facebookEmbedUrl(url);
  // Плашка cookies міряє, де відео (`useBarGeometry`), на `resize`: iframe з'являється без зміни розмірів сторінки.
  useEffect(() => {
    const remeasure = () => void window.dispatchEvent(new Event('resize'));
    remeasure();
    return remeasure;
  }, []);
  if (!src) return null;
  return (
    <iframe
      key={src}
      src={src}
      title={t('facebookTitle')}
      data-facebook-player=""
      allowFullScreen
      allow="autoplay; encrypted-media; fullscreen"
      referrerPolicy="strict-origin"
      className="block size-full border-0"
    />
  );
}
