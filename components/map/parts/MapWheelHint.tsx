'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type RefObject } from 'react';
import m from '@/components/map/zoneMap.module.css';

/** Скільки підказка стоїть після останнього руху колеса, перш ніж згаснути. */
const SHOW_MS = 1500;
/** Згасання — як у підказки жестів на телефоні (`t2f-gesture-out`). */
const FADE_MS = 250;

/** Mac (і iPad з мишею): клавіша масштабу — ⌘. */
function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || nav.userAgent);
}

/**
 * Десктоп (передстарт 1.7): мапа масштабується лише Ctrl + колесом (Mac: ⌘), звичайне колесо прокручує сторінку. На
 * звичайне колесо над мапою — те саме м’яке затемнення, що й у підказки жестів на телефоні, з текстом «Ctrl + колесо —
 * щоб наблизити»; після ~1,5 с без колеса воно згасає. Кліки й колесо проходять крізь підказку.
 */
export function MapWheelHint({ boxRef }: { boxRef: RefObject<HTMLElement | null> }) {
  const t = useTranslations('liveMap.gesture');
  // 0 — немає; 1 — видно; 2 — згасає.
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [mac, setMac] = useState(false);
  const timer = useRef(0);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let shown = false;
    const hideLater = (ms: number) => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        shown = false;
        setStep(2);
        timer.current = window.setTimeout(() => setStep(0), FADE_MS);
      }, ms);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        // Масштабують — підказка більше не потрібна.
        if (shown) hideLater(0);
        return;
      }
      if (!shown) {
        shown = true;
        setMac(isMac());
        setStep(1);
      }
      hideLater(SHOW_MS);
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(timer.current);
    };
  }, [boxRef]);

  if (!step) return null;
  return (
    <div
      aria-hidden="true"
      className={`${m.gesture} ${m.wheelHint}`}
      data-map-wheel-hint=""
      data-leaving={step === 2 ? 'true' : undefined}
    >
      <span className={m.gestureScrim} />
      <span className={`${m.wheelHintText} text-headline-sm`}>{mac ? t('wheelMac') : t('wheel')}</span>
    </div>
  );
}
