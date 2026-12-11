'use client';

/** Події GA4 за кліками посилань (кнопки паса), один слухач на сторінку; без `gtag` події нікуди не йдуть. */
import { useEffect } from 'react';
import { onDocumentClick } from '@/lib/analytics/passCta';

export function GaClickEvents() {
  useEffect(() => {
    document.addEventListener('click', onDocumentClick, true);
    return () => document.removeEventListener('click', onDocumentClick, true);
  }, []);
  return null;
}
