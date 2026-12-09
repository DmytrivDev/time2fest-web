'use client';

/**
 * Аналітика Plerdy (рішення власника 2026-12-09): теплові мапи, кліки, прокрутка й записи сеансів — лише після згоди
 * на категорію «Аналітика» (кнопка «Прийняти» у плашці cookies або перемикач у «Налаштуваннях cookies»).
 * - Без згоди скрипт не завантажується зовсім; Plerdy сам нічого не збирає за сигналу GPC/DNT браузера.
 * - Лише на робочому домені time2fest.com: локальні й тестові збірки не шлють дані в обліковий запис сайту.
 * - Відкликання згоди: сторінка перезавантажується, щоб скрипт, уже запущений у ній, зупинився.
 * Код — той, що дає Plerdy для сайту (ідентифікатори сайту не секретні: вони й так видні в коді сторінки).
 */
import { useEffect, useRef } from 'react';
import { useGuestStore } from '@/stores/guest';

const HOSTS = new Set(['time2fest.com', 'www.time2fest.com']);

type PlerdyWindow = Window & { __plerdyCode?: number; _protocol?: string; _site_hash_code?: string; _suid?: number };

function loadPlerdy(): void {
  const w = window as PlerdyWindow;
  if (w.__plerdyCode) return;
  w.__plerdyCode = 1;
  w._protocol = w.location.protocol === 'https:' ? 'https://' : 'http://';
  w._site_hash_code = '2bae464ac0b70b5b009b677163c79608';
  w._suid = 84573;
  const s = document.createElement('script');
  s.async = true;
  s.referrerPolicy = 'strict-origin-when-cross-origin';
  s.src = `https://a.plerdy.com/public/js/click/main.js?v=${Math.random()}`;
  s.dataset.plerdyCode = '1';
  document.head.appendChild(s);
}

export function PlerdyLoader(): null {
  const allowed = useGuestStore((g) => g.consent.answered && g.consent.analytics);
  const loaded = useRef(false);
  useEffect(() => {
    if (!HOSTS.has(window.location.hostname)) return;
    if (allowed) {
      loadPlerdy();
      loaded.current = true;
    } else if (loaded.current) {
      window.location.reload();
    }
  }, [allowed]);
  return null;
}
