'use client';

import { createContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { TimeMachineMount } from '@/components/dev/TimeMachineMount';
import { LiveAnnouncer } from '@/components/primitives/a11y/LiveAnnouncer';
import type { HeaderProps } from '@/components/shell/Header';
import { PageFrame } from '@/components/shell/PageFrame';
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

const DESKTOP = '(min-width: 1024px)';
const onDesktopChange = (cb: () => void) => {
  const q = window.matchMedia?.(DESKTOP);
  q?.addEventListener?.('change', cb);
  return () => q?.removeEventListener?.('change', cb);
};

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
  const [panel, setPanel] = useState<PassSidePanel>(null);
  // Десктоп: картка оформлення — закріплена колонка праворуч (як чат), тож меню й сповіщення стають на її місце.
  const desktop = useSyncExternalStore(onDesktopChange, () => window.matchMedia?.(DESKTOP).matches ?? false, () => false);
  const side: Partial<HeaderProps> =
    sidePanel && desktop
      ? {
          onMenuClick: () => setPanel((p) => (p === 'menu' ? null : 'menu')),
          onNotificationsClick: () => setPanel((p) => (p === 'notif' || p === 'notif-settings' ? null : 'notif')),
        }
      : {};
  return (
    <TimeProvider>
      <TimeMachineMount />
      <LiveAnnouncer>
        {/* Оплата пасу (шов E4): «сервер» оплат імітації й стеження вікна — як у макеті `(live)`. */}
        <ApiRuntime only={['checkout']} />
        <PaymentWatcher />
        <PageFrame
          header={{
            passCurrent,
            onSignInClick: notice === 'pass' ? undefined : () => rememberReturn(currentPath()),
            menuOpen: panel === 'menu',
            ...side,
          }}
        >
          {/* Повернення з Creem (`?order=`) і з Google — смуга під шапкою. */}
          <ReturnNotice profileStep={profileStep} frame={nf[notice]} />
          <PassSideContext.Provider value={{ panel, setPanel }}>{children}</PassSideContext.Provider>
        </PageFrame>
      </LiveAnnouncer>
    </TimeProvider>
  );
}
