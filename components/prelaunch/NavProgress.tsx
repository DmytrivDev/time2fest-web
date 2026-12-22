'use client';

/**
 * Знак переходу (власник 2026-12-08: «натискаю — меню згортається, і нічого не видно, поки сторінка не відкриється»):
 * тонка смужка кольору сайту вгорі екрана з’являється одразу після кліку по посиланню на іншу сторінку сайту. Оболонка
 * (`SiteShell`) — у кожній сторінці, тож нова сторінка монтується вже без смужки. Повний сайт (SPEC-22b): оболонка `(live)`
 * живе між сторінками, тож смужка гасне й зі зміною адреси.
 */
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import s from './site.module.css';

/** Посилання веде на іншу сторінку цього ж сайту й відкриється в цій вкладці. */
function internalNav(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.('a');
  if (!a || !a.href || a.hasAttribute('download')) return false;
  if (a.target && a.target !== '_self') return false;
  const url = new URL(a.href, window.location.href);
  if (url.origin !== window.location.origin) return false;
  return url.pathname !== window.location.pathname || url.search !== window.location.search;
}

export function NavProgress() {
  const t = useTranslations('common');
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  // Нова адреса — смужка гасне (оновлення стану під час рендера, без ефекту).
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    setOn(false);
  }
  useEffect(() => {
    let timer = 0;
    const onClick = (e: MouseEvent) => {
      if (!internalNav(e)) return;
      setOn(true);
      // Якщо перехід не відбувся (помилка мережі) — смужка не висить вічно.
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setOn(false), 15000);
    };
    // Фаза перехоплення: `NextLink` сам скасовує типовий перехід (`preventDefault`) і веде клієнтським.
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.clearTimeout(timer);
    };
  }, []);
  return on ? <div className={s.navProgress} role="progressbar" aria-label={t('loading')} aria-busy="true" data-nav-progress="" /> : null;
}
