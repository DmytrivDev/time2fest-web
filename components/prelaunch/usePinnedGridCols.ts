'use client';

/**
 * Пакет 4.1 (рішення власника 2026-12-04): на сторінках із прикріпленою бічною панеллю (`SiteShell pinned`) картки країн
 * не стрибають, коли панель відкривається чи закривається. Сітка карток (`auto-fill`, від 200 px) інакше міняє кількість
 * колонок (на 1440: 6 → 4) — ряди перебудовуються. Тут кількість колонок однакова в обох станах — та, що вміщається з
 * відкритою панеллю (як на Vercel, де колонка чату є завжди); панель лише трохи звужує самі картки. Телефон і
 * планшет-портрет (панелі немає) — без змін.
 */
import { useEffect, type RefObject } from 'react';
import { CHAT_COLUMN_QUERY } from '@/components/shell/OverlayManager';

/** Ширина панелі з проміжком (`site.module.css`: `--side-w` + `--side-gap`; у збірці — у rem), у px. */
function sideSpan(page: HTMLElement): number {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:calc(var(--side-w) + var(--side-gap))';
  page.appendChild(probe);
  const w = probe.getBoundingClientRect().width;
  probe.remove();
  return w;
}

/** Мінімальна ширина картки (`countryList.module.css`: 200 px → 12,5 rem, масштабується від кегля кореня). */
function cardMin(): number {
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return (200 * root) / 16;
}

const GRID = 'ul:has(> li[data-country-card])';

export function usePinnedGridCols(pageRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    const page = pageRef.current;
    if (!enabled || !page || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(CHAT_COLUMN_QUERY);
    let frame = 0;
    const apply = () => {
      frame = 0;
      const grids = page.querySelectorAll<HTMLElement>(GRID);
      if (!mq.matches) {
        grids.forEach((g) => g.style.removeProperty('grid-template-columns'));
        return;
      }
      const open = page.querySelector('#chat[data-chat-forced="true"]') !== null;
      const span = sideSpan(page);
      grids.forEach((g) => {
        const cs = getComputedStyle(g);
        const gap = parseFloat(cs.columnGap) || 0;
        const min = cardMin();
        const narrow = g.clientWidth - (open ? 0 : span);
        const cols = Math.max(1, Math.floor((narrow + gap) / (min + gap)));
        g.style.setProperty('grid-template-columns', `repeat(${cols}, minmax(0, 1fr))`);
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    const mo = new MutationObserver(schedule);
    mo.observe(page, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-chat-forced'] });
    window.addEventListener('resize', schedule);
    mq.addEventListener('change', schedule);
    return () => {
      cancelAnimationFrame(frame);
      mo.disconnect();
      window.removeEventListener('resize', schedule);
      mq.removeEventListener('change', schedule);
    };
  }, [pageRef, enabled]);
}
