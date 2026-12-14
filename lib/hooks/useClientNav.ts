'use client';

/**
 * Швидкі переходи між сторінками (2026-12-08: на телефонах перехід на «Країни» висів 2–3 с — React будував усю сторінку,
 * перш ніж показати). Статичний HTML (перше відкриття, пошуковики) — без змін: усе одразу. А коли компонент з’являється
 * після переходу в браузері, важке можна домалювати наступним кадром, показавши спершу скелет.
 */
import { startTransition, useEffect, useState, useSyncExternalStore } from 'react';

const noSubscribe = () => () => undefined;
const MARK = 'data-hydrated';

/** У макеті сайту: після першої гідратації ставить позначку на `<html>` — далі всі появи компонентів є переходами. */
export function HydratedMark(): null {
  useEffect(() => {
    document.documentElement.setAttribute(MARK, '');
  }, []);
  return null;
}

/**
 * `true`, якщо компонент уперше намальовано після переходу в браузері (сайт уже ожив — є `HydratedMark`), а не під
 * час гідратації статичного HTML чи окремо (тести).
 */
export function useClientMount(): boolean {
  const clientMount = useSyncExternalStore(
    noSubscribe,
    () => document.documentElement.hasAttribute(MARK),
    () => false,
  );
  const [first] = useState(clientMount);
  return first;
}

/** `true`, поки важку частину варто відкласти: після переходу в браузері — до першого показаного кадру сторінки. */
export function useDeferAfterClientNav(): boolean {
  const clientMount = useClientMount();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!clientMount) return;
    let t = 0;
    const finish = () => startTransition(() => setDone(true));
    const raf = window.requestAnimationFrame(() => {
      t = window.setTimeout(finish, 0);
    });
    // Кадру може не бути (вкладка чи WebView не відмальовується) — тоді список лишався б на «Завантажуємо» назавжди
    // (2026-12-15); показуємо його за таймером.
    const fallback = window.setTimeout(finish, 250);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.clearTimeout(fallback);
    };
  }, [clientMount]);
  return clientMount && !done;
}
