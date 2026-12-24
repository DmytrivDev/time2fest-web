'use client';

/**
 * Вікна шапки - меню (`O-MENU`) і сповіщення (`O-NOTIF`) - через менеджер вікон: десктоп - на місці чату чи прикріплена бічна
 * панель, телефон - шторка; одне вікно змінює інше. Одні на обидва статуси сайту (`ShellHeader`, `SiteHeader`).
 */
import { useTranslations } from 'next-intl';
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
import { MenuBody, type MenuBodyProps } from './Menu';
import ms from './menu.module.css';
import { useOverlay } from './OverlayManager';

/** Вікно меню (`OverlayManager`). */
export const MENU_WINDOW_ID = 'O-MENU';
/** Вікно сповіщень. */
export const NOTIF_WINDOW_ID = 'O-NOTIF';

export function useHeaderWindows(menu: Omit<MenuBodyProps, 'onClose'>) {
  const t = useTranslations('menu');
  const tn = useTranslations('notif');
  const win = useOverlay();
  const menuOpen = win.current?.id === MENU_WINDOW_ID;
  const notifOpen = win.current?.id === NOTIF_WINDOW_ID;

  const toggleMenu = () => {
    if (menuOpen) {
      win.close(MENU_WINDOW_ID);
      return;
    }
    win.open({
      id: MENU_WINDOW_ID,
      kind: 'form',
      chrome: 'board',
      title: t('title'),
      content: (
        <div className={ms.window}>
          <MenuBody {...menu} onClose={() => win.close(MENU_WINDOW_ID)} />
        </div>
      ),
    });
  };
  // «Налаштувати» - другий рівень того ж вікна з «‹ Назад» (рішення власника 2026-11-09).
  const openNotifList = () =>
    win.open({
      id: NOTIF_WINDOW_ID,
      kind: 'form',
      chrome: 'board',
      title: tn('title'),
      content: <NotificationsBody onSettings={openNotifSettings} onGo={() => win.close(NOTIF_WINDOW_ID)} />,
    });
  const openNotifSettings = () =>
    win.open({
      id: NOTIF_WINDOW_ID,
      kind: 'form',
      chrome: 'board',
      title: tn('settingsTitle'),
      onBack: openNotifList,
      content: <NotifSettings />,
    });
  const toggleNotif = () => (notifOpen ? win.close(NOTIF_WINDOW_ID) : openNotifList());
  return { menuOpen, notifOpen, toggleMenu, toggleNotif };
}
