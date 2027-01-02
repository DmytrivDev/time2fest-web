'use client';

import { PASS_AFTER, PASS_PROMOTED, saleOpenAt } from '@/lib/pass/sale';
import { useTranslations } from 'next-intl';
import dynamic from 'next/dynamic';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type MouseEvent } from 'react';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { notifActions, useUnreadNotifCount, useUnreadPassportIds } from '@/lib/api/hooks/notifications';
import { IS_DEMO_BUILD } from '@/lib/env';
import { HeaderDock } from './HeaderDock';
import { HeaderGifts } from './HeaderGifts';
import type { HeaderCelebrationProps } from './HeaderCelebration';
import styles from './header.module.css';

// Аватар шапки — окремим модулем (його бере й шапка передстартового сайту без решти шапки).
import { HeaderAvatar, type HeaderUser } from './HeaderAvatar';

export { HeaderAvatar, type HeaderUser };

import { PRICING_HREF } from './pricingHref';

export { PRICING_HREF };

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const Celebration = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/shell/HeaderCelebration') as typeof import('./HeaderCelebration'));
/* eslint-enable @typescript-eslint/no-require-imports */
// Лише демо. `dynamic`, а не `require`: обидва тягнуть годинник сайту (асинхронний модуль), і `require` мовчки дав би `undefined`.
const DemoClock = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : dynamic(() => import('@/components/dev/DemoClock').then((m) => m.DemoClock));
const WhenCanToast = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : dynamic(() => import('@/components/toast/useToastSeason').then((m) => m.WhenCanToast));

/** Сайт на обох статусах; демо має власні тексти шапки. */
const SITE = !IS_DEMO_BUILD;

/** Чи триває продаж після свята - за годинником пристрою: шапка є й на сторінках без `TimeProvider` (404, документи). */
const noSubscribe = () => () => undefined;
const saleStillOpen = () => saleOpenAt(Date.now());
const onServer = () => true;

export interface HeaderProps {
  /** Є активний Новорічний пас: кнопки «Новорічний пас» немає, на аватарі — золоте кільце й ярлик «ПАС». */
  hasPass?: boolean;
  /** Увійшла людина: аватар замість входу. */
  user?: HeaderUser | null;
  /** Поточна сторінка навігації. */
  current?: 'home' | 'countries' | 'about';
  /** Відкрити меню (усі розміри). */
  onMenuClick?: () => void;
  menuOpen?: boolean;
  /** «Увійти»: сторінка входу; `onSignInClick` може відкрити вхід вікном (трансляція грає) — `preventDefault`. */
  signInHref?: string;
  /** Сторінка входу відкрита — «Увійти» позначено поточною. */
  signInCurrent?: boolean;
  onSignInClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  /** «Пас»: сторінка `/pass/`; `onPassClick` може відкрити оформлення вікном (трансляція грає) — `preventDefault`. */
  onPassClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
  /**
   * «Сказати тост» — лише поки свято йде (рішення власника 2026-11-13): без значення шапка сама дивиться на годинник
   * (`WhenCanToast`); `true` / `false` — примусово (історії, тести). До й після свята кнопки немає — лише «Новорічний пас».
   */
  toast?: boolean;
  /** «Сказати тост»: вікно тосту (є `OverlayManager`); без обробника — сторінка «Тости світу» (`/support/`). */
  onToastClick?: () => void;
  /** Сторінка пасу відкрита — «Пас» позначено поточною. */
  passCurrent?: boolean;
  /** Нових сповіщень; без значення — непрочитані зі стору сповіщень. */
  notifications?: number;
  onNotificationsClick?: () => void;
  notificationsOpen?: boolean;
  /** До свята: закріплена шапка `SiteHeader` замість `HeaderDock` (плеєра, під яким вона ховається, ще немає). */
  ownDock?: boolean;
  /** Демо: годинник «Машини часу»; без обробника відкриває своє бічне вікно. */
  onDemoClockClick?: () => void;
  demoClockOpen?: boolean;
  /**
   * Свято штампа (дошки `Desk-Stamp-Header` / `Phone-Stamp-Header`, 2026-11-12): шапка ≈ 10 с золота в межах своєї висоти;
   * лого, навігація, годинник, «Сказати тост», «Пас» і (телефон) меню гаснуть, капсула «моє» лишається — туди летить штамп.
   */
  celebration?: HeaderCelebrationProps | null;
  /** Наведення мишею / фокус у шапці — свято на паузі (WCAG 2.2.1). */
  onCelebrationHold?: (reason: 'hover' | 'focus', on: boolean) => void;
  /** Після свята аватар один раз світиться золотом (≈ 1,5 с). */
  avatarGlow?: boolean;
  className?: string;
}

/**
 * Шапка за дошкою `Desk-Header-New2`, варіант C «Капсула „моє“» (рішення власника 2026-11-08).
 * Десктоп ≥ 1200, 64 px: лого · «Головна · Країни · Про нас» — текстом; «Сказати тост» — текстом, лише поки свято йде
 * (2026-11-13; мова — лише в меню, 2026-11-08); «Новорічний пас» —
 * єдина яскрава кнопка (золота; з пасом її немає); капсула «моє»: 🔔 з лічильником | «Увійти» / аватар | «☰ Меню».
 * Планшет 768–1199: навігація й «Тости» — у меню; лишаються лого, «Пас», капсула.
 * Телефон 56 px: лого · «Пас» · кабінет · 🔔 · ☰ (без напису). Поверхня змінюється лише CSS — розмітка однакова.
 * Свято штампа (дошки `Desk-Stamp-Header` / `Phone-Stamp-Header` v2, 2026-11-12): `celebration` — шапка ≈ 10 с золота строго
 * у своїй висоті (`HeaderCelebration`); гаснуть лого, навігація, годинник демо, «Сказати тост», «Пас», на телефоні — меню;
 * лишається капсула «моє». Телефон: золото накриває всю шапку, під ним нічого не змінюється. Після свята аватар світиться
 * (`avatarGlow`, не на телефоні).
 */
export function Header({
  hasPass = false,
  user = null,
  current,
  onMenuClick,
  menuOpen = false,
  signInHref = '/login/',
  signInCurrent = false,
  onSignInClick,
  onPassClick,
  toast,
  onToastClick,
  passCurrent = false,
  notifications,
  onNotificationsClick,
  notificationsOpen,
  ownDock = false,
  onDemoClockClick,
  demoClockOpen,
  celebration = null,
  onCelebrationHold,
  avatarGlow = false,
  className,
}: HeaderProps) {
  const t = useTranslations('header');
  const passSale = useSyncExternalStore(noSubscribe, saleStillOpen, onServer);
  // Написи шапки сайту - `prelaunch.header`; демо має свої (`header`).
  const tp = useTranslations('prelaunch.header');
  const tm = useTranslations('menu');
  const pathname = usePathname();
  const here = (href: string) => !!pathname?.startsWith(href.replace(/\/$/, ''));
  const unread = useUnreadNotifCount();
  const passportIds = useUnreadPassportIds();
  const stamps = passportIds.length;
  const count = notifications ?? unread - stamps;
  // Паспорт відкрито - нові штампи побачено.
  const inPassport = here('/passport/');
  useEffect(() => {
    if (inPassport && passportIds.length) void notifActions.markManyRead([...passportIds]);
  }, [inPassport, passportIds]);
  const toastLink = (
    <NextLink
      href="/support/"
      onClick={(e) => {
        if (!onToastClick) return;
        e.preventDefault();
        onToastClick();
      }}
      className={cn('t2f-focus', styles.text, styles.deskOnly)}
      data-action="header-toast"
    >
      <Icon name="glass" size={18} />
      {t('toast')}
    </NextLink>
  );

  // Свято, ширше за телефон: вміст займає місце від лівого поля до капсули «моє». Телефон: золото лежить поверх усієї шапки
  // (рішення 29.12.2026) - вміст має всю ширину, а значки під ним не змінюються, тож нічого не стрибає.
  const bar = useRef<HTMLDivElement>(null);
  const mine = useRef<HTMLDivElement>(null);
  const [right, setRight] = useState<number | null>(null);
  const celebrationId = celebration?.celebration.id;
  useLayoutEffect(() => {
    if (celebrationId === undefined) return;
    const measure = () => {
      if (!bar.current || !mine.current) return;
      const phone = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767.98px)').matches;
      setRight(phone ? 0 : bar.current.clientWidth - mine.current.offsetLeft + 16);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [celebrationId]);

  const header = (
    <header
      className={cn(styles.header, className)}
      data-celebration={celebration ? celebration.phase : undefined}
      data-celebration-paused={celebration?.paused || undefined}
      onPointerEnter={onCelebrationHold ? (e) => e.pointerType === 'mouse' && onCelebrationHold('hover', true) : undefined}
      onPointerLeave={onCelebrationHold ? (e) => e.pointerType === 'mouse' && onCelebrationHold('hover', false) : undefined}
      onFocus={onCelebrationHold ? () => onCelebrationHold('focus', true) : undefined}
      onBlur={
        onCelebrationHold
          ? (e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onCelebrationHold('focus', false);
            }
          : undefined
      }
    >
      {celebration && Celebration ? <Celebration.CelebrationBackdrop reduced={celebration.reduced} /> : null}
      <div ref={bar} className={styles.bar}>
        <NextLink href="/" aria-label={SITE ? tp('logoLabel') : t('logoLabel')} className={cn('t2f-focus rounded-sm', styles.logo)}>
          {/* Логотип 2027 (SVG 688×200, великі літери): ширина 112 px телефон / 150 px ширше, ≈41 px заввишки на 1440 (власник 2026-12-10). */}
          {/* eslint-disable-next-line @next/next/no-img-element -- статичний експорт, зображення вже потрібного розміру */}
          <img src="/brand/logo-h.svg" alt="Time2Fest — New Year 2027" width={150} height={44} />
        </NextLink>

        {SITE ? (
          // Сайт: «Головна · Країни · Про нас · Ігри · Ціни» («Про нас» - власник 2026-12-30).
          <nav aria-label={tp('navLabel')} className={styles.nav}>
            <NextLink href="/" aria-current={current === 'home' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {tp('home')}
            </NextLink>
            <NextLink href="/countries/" aria-current={current === 'countries' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {tp('countries')}
            </NextLink>
            <NextLink href="/about/" aria-current={here('/about/') ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {t('about')}
            </NextLink>
            <NextLink href="/games/" aria-current={here('/games/') ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {tm('games')}
            </NextLink>
            <NextLink
              href={PRICING_HREF}
              aria-current={here(PRICING_HREF) ? 'page' : undefined}
              className={cn('t2f-focus', styles.navLink)}
            >
              {tp('pricing')}
            </NextLink>
          </nav>
        ) : (
          <nav aria-label={t('navLabel')} className={styles.nav}>
            <NextLink href="/" aria-current={current === 'home' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {t('home')}
            </NextLink>
            <NextLink href="/countries" aria-current={current === 'countries' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {t('countries')}
            </NextLink>
            {/* «Про нас» — сторінка `/about/` (2026-11-09). */}
            <NextLink href="/about/" aria-current={current === 'about' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {t('about')}
            </NextLink>
          </nav>
        )}

        <span className={styles.spacer} />

        {/* Демо: «Машина часу» — перша дія праворуч (власник 2026-11-11). */}
        {IS_DEMO_BUILD && DemoClock ? (
          <DemoClock onClick={onDemoClockClick} open={demoClockOpen} className={cn('t2f-focus', styles.icon, styles.clock)} />
        ) : null}

        {/* «Сказати тост» — лише поки свято йде (2026-11-13): вікно тосту на місці чату; без вікон — «Тости світу». */}
        {/* На сайті «Сказати тост» немає: тостів цього сезону немає (SPEC-22b). */}
        {SITE || !WhenCanToast ? null : toast === undefined ? <WhenCanToast>{toastLink}</WhenCanToast> : toast ? toastLink : null}

        {/* «Новорічний пас» — єдина яскрава кнопка (покупка); з пасом її немає — статус на аватарі. */}
        {/* Продаж закрито - кнопки немає; після свята вона є до кінця продажу (власник 2027-01-01). */}
        {hasPass || !(PASS_PROMOTED || (PASS_AFTER && passSale)) ? null : (
          <NextLink
            href="/pass/"
            onClick={onPassClick}
            aria-current={passCurrent || (SITE && here('/pass/')) ? 'page' : undefined}
            aria-label={SITE ? tp('pass') : t('passFull')}
            className={cn('t2f-focus', styles.pass)}
          >
            <Icon name="ticket" size={18} />
            <span className={styles.passShort}>{SITE ? tp('passShort') : t('passShort')}</span>
            <span className={styles.passFull}>{SITE ? tp('pass') : t('passFull')}</span>
          </NextLink>
        )}

        {/* Капсула «моє»: сповіщення | кабінет | меню. На телефоні — окремі значки без рамки. */}
        <div ref={mine} className={styles.mine} data-header-mine="">
          <button
            type="button"
            onClick={onNotificationsClick}
            aria-label={t('notifications', { count })}
            aria-expanded={notificationsOpen}
            className={cn('t2f-focus', styles.icon, styles.bell, count > 0 && styles.bellOn)}
          >
            <Icon name="bell" size={20} />
            {count > 0 ? (
              <span aria-hidden="true" className={styles.badge}>
                {count > 99 ? '99+' : count}
              </span>
            ) : null}
          </button>
          <span aria-hidden="true" className={styles.sep} />
          {/* Після свята з пасом - «Мої подарунки» з їхнім числом (власник 2027-01-02). */}
          {SITE && PASS_AFTER && hasPass ? <HeaderGifts current={here('/my-gifts/')} /> : null}
          {/* З пасом - швидкий вхід у «Мій графік» ліворуч від аватара (власник 2026-12-27). */}
          {hasPass ? (
            <NextLink
              href="/schedule/"
              aria-current={here('/schedule/') ? 'page' : undefined}
              aria-label={tm('schedule')}
              title={tm('schedule')}
              className={cn('t2f-focus', styles.icon, styles.ring, styles.schedule)}
              data-action="header-schedule"
            >
              <Icon name="calendar" size={18} />
            </NextLink>
          ) : null}
          {/* Паспорт - усім (він безплатний); нові штампи рахує він, а не дзвіночок (власник 28.12.2026). */}
          {SITE ? (
            <NextLink
              href="/passport/"
              aria-current={inPassport ? 'page' : undefined}
              aria-label={stamps ? `${tm('passport')}: ${stamps}` : tm('passport')}
              title={tm('passport')}
              className={cn('t2f-focus', styles.icon, styles.ring, styles.passport)}
              data-action="header-passport"
            >
              <Icon name="passport" size={18} />
              {stamps > 0 ? (
                <span aria-hidden="true" className={styles.badge} data-passport-badge="">
                  {stamps > 99 ? '99+' : stamps}
                </span>
              ) : null}
            </NextLink>
          ) : null}
          {user ? (
            <NextLink
              href="/account/"
              aria-current={SITE && here('/account/') ? 'page' : undefined}
              aria-label={hasPass ? t('profilePass', { name: user.name }) : t('profile', { name: user.name })}
              data-header-account=""
              data-glow={avatarGlow || undefined}
              className={cn('t2f-focus', styles.icon, styles.account)}
            >
              <HeaderAvatar user={user} pass={hasPass} label={t('passLabel')} />
            </NextLink>
          ) : (
            <NextLink
              href={signInHref}
              onClick={onSignInClick}
              aria-current={signInCurrent || (SITE && (here('/login/') || here('/signup/'))) ? 'page' : undefined}
              aria-label={t('signIn')}
              data-header-account=""
              data-glow={avatarGlow || undefined}
              className={cn('t2f-focus', styles.text, styles.account, styles.signIn)}
            >
              <Icon name="user" size={20} />
              <span className={styles.label}>{t('signIn')}</span>
            </NextLink>
          )}
          <span aria-hidden="true" className={styles.sep} />
          <button
            type="button"
            aria-label={SITE ? (menuOpen ? tp('menuClose') : tp('menu')) : t('menu')}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={onMenuClick}
            className={cn('t2f-focus', styles.text, styles.menu)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
            <span className={styles.label}>{SITE ? tp('menu') : t('menu')}</span>
          </button>
        </div>
      </div>
      {celebration && Celebration ? (
        <div className={styles.celebration} style={right !== null ? ({ '--celebration-right': `${right}px` } as CSSProperties) : undefined}>
          <Celebration.CelebrationContent key={celebration.celebration.id} {...celebration} />
        </div>
      ) : null}
    </header>
  );
  return ownDock ? header : <HeaderDock>{header}</HeaderDock>;
}
