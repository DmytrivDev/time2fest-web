'use client';

/**
 * Каркас сторінки поза `(live)` на свято: посилання «до вмісту», шапка, меню й сповіщення бічним вікном, вміст, підвал. Один на
 * вхід, пас, подарунок, запрошення, документи, ціни, допомогу, «Про нас», 404 і помилку - різняться лише вміст і поля.
 */
import { useState, type ReactNode } from 'react';
import { useHeaderPass, useHeaderUser } from '@/components/auth/session';
import { NotifDialog } from '@/components/notifications/NotifDialog';
import { SkipLinks } from '@/components/primitives/a11y/SkipLinks';
import { Footer } from './Footer';
import { Header, type HeaderProps } from './Header';
import { Menu } from './Menu';

export interface PageFrameProps {
  children: ReactNode;
  /** Що додати до шапки (поточна сторінка, свої обробники). */
  header?: Partial<HeaderProps>;
  /** Клас і атрибути обгортки. */
  className?: string;
  attrs?: Record<`data-${string}`, string> & { lang?: string };
  /** Підвал ставить сама сторінка (документи: «Нагору» після підвалу). */
  footer?: boolean;
}

export function PageFrame({ children, header, className = 'flex min-h-dvh flex-col bg-background text-text', attrs, footer = true }: PageFrameProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const user = useHeaderUser();
  const hasPass = useHeaderPass();
  return (
    <div className={className} {...attrs}>
      <SkipLinks targets={['content']} />
      <Header
        user={user}
        hasPass={hasPass}
        onMenuClick={() => setMenuOpen(true)}
        onNotificationsClick={() => setNotifOpen((v) => !v)}
        {...header}
        menuOpen={menuOpen || Boolean(header?.menuOpen)}
      />
      <Menu open={menuOpen} onOpenChange={setMenuOpen} signedIn={Boolean(user)} hasPass={hasPass} />
      <NotifDialog open={notifOpen} onOpenChange={setNotifOpen} />
      {children}
      {footer ? <Footer /> : null}
    </div>
  );
}
