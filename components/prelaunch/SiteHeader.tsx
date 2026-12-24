'use client';

/**
 * Шапка до свята: та сама `Header`, що й на свято, і ті самі вікна меню й сповіщень (`useHeaderWindows`). Своє тут лише
 * закріплення (рішення власника 2026-11-19): завжди вгорі; на головній при вході прозора поверх банера, з прокручуванням
 * стає залитою; на інших сторінках залита одразу.
 */
import { useEffect, useState } from 'react';
import { useHeaderPass, useHeaderUser } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { Header } from '@/components/shell/Header';
import { useHeaderWindows } from '@/components/shell/useHeaderWindows';
import { currentPath, rememberReturn } from '@/lib/auth/returnTo';
import type { PageKey } from '@/lib/prelaunch/href';
import s from './site.module.css';

/** Головна: шапка прозора, поки сторінку не прокрутили. */
function useScrolled(enabled: boolean): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled]);
  return scrolled;
}

export function SiteHeader({ current, overlay = false }: { current?: PageKey | undefined; overlay?: boolean }) {
  const user = useHeaderUser();
  const hasPass = useHeaderPass();
  const { menuOpen, notifOpen, toggleMenu, toggleNotif } = useHeaderWindows({ hasPass, signedIn: Boolean(user) });
  const scrolled = useScrolled(overlay);
  return (
    <div
      className={cn(s.hdDock, overlay && s.hdDockOverlay)}
      data-header-clear={overlay && !scrolled && !menuOpen && !notifOpen ? '' : undefined}
    >
      <Header
        ownDock
        className={s.hd}
        user={user}
        hasPass={hasPass}
        current={current === 'home' || current === 'countries' ? current : undefined}
        onSignInClick={() => rememberReturn(currentPath())}
        onMenuClick={toggleMenu}
        menuOpen={menuOpen}
        onNotificationsClick={toggleNotif}
        notificationsOpen={notifOpen}
      />
    </div>
  );
}
