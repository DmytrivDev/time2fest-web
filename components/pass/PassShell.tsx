'use client';

import { NotifDialog } from '@/components/notifications/NotifDialog';
import { createContext, useState, type ReactNode } from 'react';
import { useHeaderPass, useHeaderUser } from '@/components/auth/session';
import { TimeMachineMount } from '@/components/dev/TimeMachineMount';
import { LiveAnnouncer } from '@/components/primitives/a11y/LiveAnnouncer';
import { SkipLinks } from '@/components/primitives/a11y/SkipLinks';
import { Footer } from '@/components/shell/Footer';
import { Header } from '@/components/shell/Header';
import { Menu } from '@/components/shell/Menu';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { PaymentWatcher } from '@/components/checkout/PaymentWatcher';
import { ReturnNotice, type ProfileStepPlace } from '@/components/checkout/ReturnNotice';
import nf from '@/components/checkout/noticeFrame.module.css';
import { currentPath, rememberReturn } from '@/lib/auth/returnTo';
import { ApiRuntime } from '@/lib/api/ApiRuntime';

/**
 * Хедер + сторінка + футер для `/pass/` (і `/passport/` — `passCurrent={false}`): поза `(live)`, тож без плеєра й чату (як вхід), з машиною часу тестової
 * збірки (результат оплати) і «сторожем» підтвердження оплати.
 */
export type PassSidePanel = null | 'menu' | 'notif' | 'notif-settings';
/** Що стоїть на місці картки оформлення (десктоп, рішення власника 2026-11-09): меню, сповіщення чи саме оформлення (`null`). */
export const PassSideContext = createContext<{ panel: PassSidePanel; setPanel: (p: PassSidePanel) => void }>({ panel: null, setPanel: () => undefined });

/**
 * `sidePanel` - на сторінці є закріплена картка оформлення (`PassSideContext`), і на десктопі меню й сповіщення стають на її місце.
 * Без неї (подарунок, запрошення стрімера) вони відкриваються бічним вікном поверх, як на службових сторінках.
 * `profileStep` - де новий акаунт Google проходить крок ніка; `none` - новий акаунт лишається на сторінці (оформлення, запрошення стрімера, подарунок).
 */
export function PassShell({
  children,
  passCurrent = true,
  profileStep = 'page',
  sidePanel = false,
  notice = 'pass',
}: {
  children: ReactNode;
  passCurrent?: boolean;
  profileStep?: ProfileStepPlace;
  sidePanel?: boolean;
  /** Чиї поля бере смуга повернення: краї смуги = краї вмісту сторінки. */
  notice?: 'pass' | 'streamer' | 'gift';
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [panel, setPanel] = useState<PassSidePanel>(null);
  // Десктоп: картка оформлення — закріплена колонка праворуч (як чат), тож меню й сповіщення стають на її місце.
  const desktop = () => sidePanel && typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1024px)').matches;
  const onMenu = () => (desktop() ? setPanel((p) => (p === 'menu' ? null : 'menu')) : setMenuOpen(true));
  const onNotif = () => (desktop() ? setPanel((p) => (p === 'notif' || p === 'notif-settings' ? null : 'notif')) : setNotifOpen((v) => !v));
  const user = useHeaderUser();
  const hasPass = useHeaderPass();
  return (
    <TimeProvider>
      <TimeMachineMount />
      <LiveAnnouncer>
        {/* Оплата пасу (шов E4): «сервер» оплат імітації й стеження вікна — як у макеті `(live)`. */}
        <ApiRuntime only={['checkout']} />
        <PaymentWatcher />
        <div className="flex min-h-dvh flex-col bg-background text-text">
          <SkipLinks targets={['content']} />
          <Header user={user} hasPass={hasPass} passCurrent={passCurrent} onSignInClick={notice === 'pass' ? undefined : () => rememberReturn(currentPath())} onMenuClick={onMenu} menuOpen={menuOpen || panel === 'menu'} onNotificationsClick={onNotif} />
          <Menu open={menuOpen} onOpenChange={setMenuOpen} signedIn={Boolean(user)} hasPass={hasPass} />
          <NotifDialog open={notifOpen} onOpenChange={setNotifOpen} />
          {/* Повернення з Creem (`?order=`) і з Google — смуга під шапкою. */}
          <ReturnNotice profileStep={profileStep} frame={nf[notice]} />
          <PassSideContext.Provider value={{ panel, setPanel }}>{children}</PassSideContext.Provider>
          <Footer />
        </div>
      </LiveAnnouncer>
    </TimeProvider>
  );
}
