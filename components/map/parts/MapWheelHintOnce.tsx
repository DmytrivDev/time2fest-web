'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useState, type RefObject } from 'react';
import m from '@/components/map/zoneMap.module.css';
import { isMac, ScrollWheel } from './MapWheelHint';

/**
 * Позначка «підказку Ctrl + колесо вже показано» (передстартовий сайт, пакет 4.5): localStorage, один ключ для всіх
 * сторінок з мапою (головна й «Країни»). Помилка доступу — як «уже показано».
 */
export const WHEEL_HINT_KEY = 't2f:map-wheel-hint';

function seen(): boolean {
  try {
    return window.localStorage.getItem(WHEEL_HINT_KEY) === '1';
  } catch {
    return true;
  }
}
function markSeen(): void {
  try {
    window.localStorage.setItem(WHEEL_HINT_KEY, '1');
  } catch {
    /* без сховища — покажемо й наступного разу */
  }
}

/** Скільки разів прокрутити анімацію (одне коло — 1,6 с, `--wheel-loop`). */
const LOOPS = 2;
const LOOP_MS = 1600;
const LEAD_MS = 150;
const FADE_MS = 250;
/** Скільки половина мапи має простояти на екрані, щоб швидке гортання повз неї не рахувалося. */
const SETTLE_MS = 250;

/**
 * Десктоп, передстартовий сайт (пакет 4.5, рішення власника 2026-12-04). Мапа масштабується лише Ctrl + колесом
 * (Mac: ⌘), звичайне колесо прокручує сторінку. Поки підказку ще не показували — мапа затемнена від першого заходу; коли
 * доскролили до половини мапи — затверджена анімація (клавіша й коліщатко) грає свій час один раз, затемнення згасає, і
 * більше підказка ніде не з’являється (localStorage, спільний ключ головної й «Країн»). Ctrl + колесо під час показу —
 * одразу згасити. Кліки й колесо проходять крізь підказку.
 */
export function MapWheelHintOnce({
  boxRef,
  onActiveChange,
}: {
  boxRef: RefObject<HTMLElement | null>;
  onActiveChange?: (active: boolean) => void;
}) {
  const t = useTranslations('liveMap.gesture');
  // 0 — немає; 1 — мапа затемнена й чекає; 2 — анімація; 3 — згасає. Мапа малюється лише на клієнті (геометрія
  // вантажиться після гідратації), тож сховище читаємо одразу.
  const [step, setStep] = useState<0 | 1 | 2 | 3>(() => (seen() ? 0 : 1));
  const [mac] = useState(isMac);

  // Чекаємо, поки на екрані половина мапи.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || step !== 1) return;
    let frame = 0;
    let settle = 0;
    const halfIn = () => {
      const r = el.getBoundingClientRect();
      return r.height > 0 && r.top + r.height / 2 <= window.innerHeight && r.bottom > 0;
    };
    const stop = () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
    const check = () => {
      frame = 0;
      window.clearTimeout(settle);
      if (!halfIn()) return;
      settle = window.setTimeout(() => {
        if (!halfIn()) return;
        stop();
        markSeen();
        setStep(2);
      }, SETTLE_MS);
    };
    function onScroll() {
      if (!frame) frame = requestAnimationFrame(check);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onScroll();
    return stop;
  }, [boxRef, step]);

  // Анімація — свій час, далі згасання.
  useEffect(() => {
    if (step < 2) return;
    const id = window.setTimeout(
      () => setStep((s) => (s === 2 ? 3 : 0)),
      step === 2 ? LEAD_MS + LOOPS * LOOP_MS : FADE_MS,
    );
    return () => window.clearTimeout(id);
  }, [step]);

  // Ctrl + колесо — людина вже знає, як наближати: прибрати підказку (і більше не показувати).
  useEffect(() => {
    const el = boxRef.current;
    if (!el || step === 0) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      markSeen();
      setStep((s) => (s === 0 ? 0 : 3));
    };
    el.addEventListener('wheel', onWheel, { passive: true });
    return () => el.removeEventListener('wheel', onWheel);
  }, [boxRef, step]);

  useEffect(() => {
    onActiveChange?.(step >= 2);
  }, [step, onActiveChange]);

  if (!step) return null;
  return (
    <div
      className={`${m.gesture} ${m.wheelHint}`}
      data-map-wheel-hint={step === 1 ? 'armed' : 'play'}
      data-leaving={step === 3 ? 'true' : undefined}
      role={step >= 2 ? 'status' : undefined}
    >
      <span aria-hidden="true" className={m.gestureScrim} />
      {step >= 2 ? (
        <>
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
        </>
      ) : null}
    </div>
  );
}
