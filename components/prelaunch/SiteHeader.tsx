'use client';

/**
 * Шапка мовного дерева — та сама, що на сайті (`components/shell/Header` і його стилі `header.module.css`): лого,
 * «Головна · Країни · Ціни» текстом, «Новорічний пас» — окрема золота кнопка праворуч, капсула «моє» як на сайті
 * (дзвіночок | «Увійти» / аватар → кабінет | «Меню»; з 2026-12-01). Дзвіночок і «Меню» відкривають вікна менеджера вікон сайту свята (`O-NOTIF`, `O-MENU`, пакет 3.1): десктоп — прикріплена бічна панель праворуч, телефон — шторка; одне вікно змінює інше;
 * сповіщення й налаштування — з сервера (адаптер `http`, SPEC-19; старі налаштування пристрою переносить `lib/prelaunch/notifMigration`). Пас уже є — кнопки паса немає. Без «Сказати тост». Перемикача мов у шапці немає — мови в «Меню» й підвалі (пакет 4.2, рішення власника 2026-12-04).
 * Закріплена завжди (рішення власника 2026-11-19): на головній при вході прозора поверх банера, з прокручуванням
 * стає залитою; на інших сторінках — залита одразу.
 */
import { useEffect, useRef, useState } from 'react';
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { useHeaderPass, useHeaderUser } from '@/components/auth/session';
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
import { Icon } from '@/components/primitives/Icon';
import { cn } from '@/components/primitives/cn';
import { HeaderAvatar } from '@/components/shell/HeaderAvatar';
import ms from '@/components/shell/menu.module.css';
import { useOverlay } from '@/components/shell/OverlayManager';
import hs from '@/components/shell/header.module.css';
import type { Locale } from '@/i18n/locales';
import { useUnreadNotifCount } from '@/lib/api/hooks/notifications';
import { currentPath, rememberReturn } from '@/lib/auth/returnTo';
import { isPageEnabled, localeHref, PAGES, type PageKey } from '@/lib/prelaunch/href';
import { SiteMenuBody } from './SiteMenu';
import s from './site.module.css';

/** Текстові пункти шапки — лише увімкнені сторінки (`lib/prelaunch/pages.mjs`); пас — окремою кнопкою. */
const NAV: readonly PageKey[] = (['home', 'countries', 'pricing'] as const).filter(isPageEnabled);

/** Вікна шапки — ті самі id, що в шапці сайту свята (`ShellHeader`). */
const MENU_WINDOW_ID = 'O-MENU';
const NOTIF_WINDOW_ID = 'O-NOTIF';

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

export function SiteHeader({
  locale,
  current,
  overlay = false,
}: {
  locale: Locale;
  current?: PageKey | undefined;
  overlay?: boolean;
}) {
  const t = useTranslations('prelaunch.header');
  const th = useTranslations('header');
  const user = useHeaderUser();
  const hasPass = useHeaderPass();
  const unread = useUnreadNotifCount();
  const tm = useTranslations('menu');
  const tn = useTranslations('notif');
  const win = useOverlay();
  const open = win.current?.id === MENU_WINDOW_ID;
  const notifOpen = win.current?.id === NOTIF_WINDOW_ID;
  const scrolled = useScrolled(overlay);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  // Меню й сповіщення — вікна менеджера (пакет 3.1, як шапка сайту свята `ShellHeader`): десктоп — прикріплена бічна
  // панель праворуч (вміст звужується), телефон — шторка; одне вікно за раз — нове заміняє відкрите.
  const toggleMenu = () => {
    if (open) {
      win.close(MENU_WINDOW_ID);
      return;
    }
    win.open({
      id: MENU_WINDOW_ID,
      kind: 'form',
      chrome: 'board',
      title: tm('title'),
      content: (
        <div className={ms.window}>
          <SiteMenuBody locale={locale} current={current} onClose={() => win.close(MENU_WINDOW_ID)} />
        </div>
      ),
    });
  };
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

  const home = localeHref(locale, PAGES.home);
  return (
    <div
      className={cn(s.hdDock, overlay && s.hdDockOverlay)}
      data-header-clear={overlay && !scrolled && !open && !notifOpen ? '' : undefined}
    >
      <header className={cn(hs.header, s.hd)}>
        <div className={hs.bar}>
          <NextLink
            href={home}
            aria-label={t('logoLabel')}
            className={cn('t2f-focus rounded-sm', hs.logo)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- статичний експорт, зображення вже потрібного розміру */}
            <img src="/brand/logo.png" alt="" width={150} height={43} />
          </NextLink>
          <nav aria-label={t('navLabel')} className={hs.nav}>
            {NAV.map((key) => (
              <NextLink
                key={key}
                href={localeHref(locale, PAGES[key])}
                aria-current={current === key ? 'page' : undefined}
                className={cn('t2f-focus', hs.navLink)}
              >
                {t(key)}
              </NextLink>
            ))}
          </nav>
          <span className={hs.spacer} />
          {/* Мови — лише в «Меню» (пакет 4.2, рішення власника 4.12): у шапці — пас, дзвіночок, користувач, меню. */}
          {isPageEnabled('pass') && !hasPass ? (
            <NextLink
              href={localeHref(locale, PAGES.pass)}
              aria-current={current === 'pass' ? 'page' : undefined}
              aria-label={t('pass')}
              className={cn('t2f-focus', hs.pass)}
              plerdy-tracking-id="pass-header"
            >
              <Icon name="ticket" size={18} />
              <span className={hs.passShort}>{t('passShort')}</span>
              <span className={hs.passFull}>{t('pass')}</span>
            </NextLink>
          ) : null}
          {/* Капсула «моє» сайту (`components/shell/Header`): сповіщення | кабінет | меню. */}
          <div className={cn(hs.mine, s.menuWrap)} ref={wrapRef} data-header-mine="">
            <button
              type="button"
              aria-label={th('notifications', { count: unread })}
              aria-expanded={notifOpen}
              onClick={toggleNotif}
              className={cn('t2f-focus', hs.icon, hs.bell, unread > 0 && hs.bellOn)}
            >
              <Icon name="bell" size={20} />
              {/* Пакет 4.23 (як на Vercel, `components/shell/Header`): лічильник непрочитаних на дзвіночку. */}
              {unread > 0 ? (
                <span aria-hidden="true" className={hs.badge} data-bell-badge="">
                  {unread > 99 ? '99+' : unread}
                </span>
              ) : null}
            </button>
            <span aria-hidden="true" className={hs.sep} />
            {user ? (
              <NextLink
                href={localeHref(locale, PAGES.account)}
                aria-current={current === 'account' ? 'page' : undefined}
                aria-label={hasPass ? th('profilePass', { name: user.name }) : th('profile', { name: user.name })}
                data-header-account=""
                className={cn('t2f-focus', hs.icon, hs.account)}
              >
                <HeaderAvatar user={user} pass={hasPass} label={th('passLabel')} />
              </NextLink>
            ) : (
              <NextLink
                href={localeHref(locale, PAGES.login)}
                onClick={() => rememberReturn(currentPath())}
                aria-current={current === 'login' || current === 'signup' ? 'page' : undefined}
                aria-label={th('signIn')}
                data-header-account=""
                className={cn('t2f-focus', hs.text, hs.account, hs.signIn)}
              >
                <Icon name="user" size={20} />
                <span className={hs.label}>{th('signIn')}</span>
              </NextLink>
            )}
            <span aria-hidden="true" className={hs.sep} />
            <button
              type="button"
              ref={btnRef}
              className={cn('t2f-focus', hs.text, hs.menu)}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label={open ? t('menuClose') : t('menu')}
              onClick={toggleMenu}
            >
              <Icon name={open ? 'close' : 'menu'} size={20} />
              <span className={hs.label}>{t('menu')}</span>
            </button>
          </div>
        </div>
      </header>
    </div>
  );
}
