'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import m from '@/components/map/zoneMap.module.css';

/** Скільки підказка стоїть після останнього руху колеса, перш ніж згаснути. */
const SHOW_MS = 1500;
/** Згасання — як у підказки жестів на телефоні (`t2f-gesture-out`). */
const FADE_MS = 250;

/** Mac (і iPad з мишею): клавіша масштабу — ⌘. */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || nav.userAgent);
}

/**
 * Десктоп (передстарт 1.7): мапа масштабується лише Ctrl + колесом (Mac: ⌘), звичайне колесо прокручує сторінку. На
 * звичайне колесо над мапою — те саме м’яке затемнення, що й у підказки жестів на телефоні, з анімацією: клавіша Ctrl
 * (⌘) натискається, коліщатко миші крутиться вгору; під ними — «щоб наблизити» (повне речення — для читача екрана). Після
 * ~1,5 с без колеса затемнення згасає. Кліки й колесо проходять крізь підказку. «Зменшити рух» — статичний кадр.
 */
export function MapWheelHint({
  boxRef,
  onActiveChange,
}: {
  boxRef: RefObject<HTMLElement | null>;
  /** Підказка на екрані (включно зі згасанням): плашку поясу/країни на цей час ховають, щоб вона не лежала над підказкою. */
  onActiveChange?: (active: boolean) => void;
}) {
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

  useEffect(() => {
    onActiveChange?.(step !== 0);
  }, [step, onActiveChange]);

  if (!step) return null;
  return (
    <div
      className={`${m.gesture} ${m.wheelHint}`}
      data-map-wheel-hint=""
      data-leaving={step === 2 ? 'true' : undefined}
      role="status"
    >
      <span aria-hidden="true" className={m.gestureScrim} />
      <span className="sr-only">{mac ? t('wheelMac') : t('wheel')}</span>
      <span aria-hidden="true" className={m.wheelHintBody}>
        <span className={m.wheelHintKeys}>
          <span className={m.wheelKey} data-mac={mac ? 'true' : undefined}>
            {mac ? '⌘' : 'Ctrl'}
          </span>
          <span className={m.wheelPlus}>+</span>
          <ScrollWheel />
        </span>
        <span className={`${m.wheelHintText} text-headline-sm`}>{t('wheelCaption')}</span>
      </span>
    </div>
  );
}

/** Коліщатко миші: заокруглене колесо з рифленням; рифлення біжить угору (наблизити), краї колеса притінені. */
export function ScrollWheel() {
  const id = useId();
  const clip = `${id}-clip`;
  const fade = `${id}-fade`;
  const shade = `${id}-shade`;
  return (
    <svg className={m.wheelRoller} width="40" height="80" viewBox="0 0 30 60" fill="none">
      <defs>
        <clipPath id={clip}>
          <rect x="3.5" y="3.5" width="23" height="53" rx="11.5" />
        </clipPath>
        <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.15" />
        </linearGradient>
        <mask id={shade}>
          <rect width="30" height="60" fill={`url(#${fade})`} />
        </mask>
      </defs>
      <rect
        x="2"
        y="2"
        width="26"
        height="56"
        rx="13"
        fill="#121214"
        fillOpacity="0.85"
        stroke="#fff"
        strokeWidth="2.25"
      />
      <g clipPath={`url(#${clip})`} mask={`url(#${shade})`}>
        <g className={m.wheelNotches}>
          {[0, 6, 12, 18, 24, 30, 36, 42, 48, 54, 60, 66, 72].map((y) => (
            <path key={y} d={`M5 ${y}h20`} stroke="#fff" strokeWidth="2.25" strokeLinecap="round" />
          ))}
        </g>
      </g>
    </svg>
  );
}
