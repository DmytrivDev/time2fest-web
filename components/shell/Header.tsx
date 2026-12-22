'use client';

import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { DemoClock } from '@/components/dev/DemoClock';
import { WhenCanToast } from '@/components/toast/useToastSeason';
import { useUnreadNotifCount } from '@/lib/api/hooks/notifications';
import { IS_DEMO_BUILD } from '@/lib/env';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { HeaderDock } from './HeaderDock';
import { CelebrationBackdrop, CelebrationContent, type HeaderCelebrationProps } from './HeaderCelebration';
import styles from './header.module.css';

// Аватар шапки — окремим модулем (його бере й шапка передстартового сайту без решти шапки).
import { HeaderAvatar, type HeaderUser } from './HeaderAvatar';

export { HeaderAvatar, type HeaderUser };

/**
 * Ціль пункту «Ціни» повного сайту (SPEC-22b, як на time2fest.com): шапка, меню й підвал беруть її звідси. Сторінку
 * `/pricing/` повному сайту дадуть окремо (рішення 2026-12-22); змінити ціль — лише тут.
 */
export const PRICING_HREF = '/pricing/';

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
  /** Демо: годинник «Машини часу»; без обробника відкриває своє бічне вікно. */
  onTimeMachineClick?: () => void;
  timeMachineOpen?: boolean;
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
 * лишається капсула «моє» (телефон — кабінет і дзвіночок, зсунуті на місце меню). Після свята аватар світиться (`avatarGlow`).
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
  onTimeMachineClick,
  timeMachineOpen,
  celebration = null,
  onCelebrationHold,
  avatarGlow = false,
  className,
}: HeaderProps) {
  const t = useTranslations('header');
  // Повний сайт (SPEC-22b): написи шапки — ті самі, що на time2fest.com (`prelaunch.header`); демо — як було.
  const tp = useTranslations('prelaunch.header');
  const pathname = usePathname();
  const unread = useUnreadNotifCount();
  const count = notifications ?? unread;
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

  // Свято: вміст займає місце від лівого поля до капсули «моє» (на телефоні капсула зсувається на місце меню).
  const bar = useRef<HTMLDivElement>(null);
  const mine = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const [right, setRight] = useState<number | null>(null);
  const celebrationId = celebration?.celebration.id;
  useLayoutEffect(() => {
    if (celebrationId === undefined) return;
    const measure = () => {
      if (!bar.current || !mine.current) return;
      const phone = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767.98px)').matches;
      const shift = phone && menu.current ? menu.current.offsetWidth : 0;
      setRight(bar.current.clientWidth - mine.current.offsetLeft - shift + (phone ? 0 : 16));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [celebrationId]);

  return (
    <HeaderDock>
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
      {celebration ? <CelebrationBackdrop reduced={celebration.reduced} /> : null}
      <div ref={bar} className={styles.bar} style={celebration && right !== null ? ({ '--celebration-right': `${right}px` } as CSSProperties) : undefined}>
        <NextLink href="/" aria-label={FULL_SITE_BUILD ? tp('logoLabel') : t('logoLabel')} className={cn('t2f-focus rounded-sm', styles.logo)}>
          {/* Логотип 2027 (SVG 688×200, великі літери): ширина 112 px телефон / 150 px ширше, ≈41 px заввишки на 1440 (власник 2026-12-10). */}
          {/* eslint-disable-next-line @next/next/no-img-element -- статичний експорт, зображення вже потрібного розміру */}
          <img src="/brand/logo-h.svg" alt="Time2Fest — New Year 2027" width={150} height={44} />
        </NextLink>

        {FULL_SITE_BUILD ? (
          // Повний сайт — як time2fest.com (SPEC-22b, 2026-12-22): «Головна · Країни · Ціни», без «Про нас».
          <nav aria-label={tp('navLabel')} className={styles.nav}>
            <NextLink href="/" aria-current={current === 'home' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {tp('home')}
            </NextLink>
            <NextLink href="/countries/" aria-current={current === 'countries' ? 'page' : undefined} className={cn('t2f-focus', styles.navLink)}>
              {tp('countries')}
            </NextLink>
            <NextLink
              href={PRICING_HREF}
              aria-current={pathname?.startsWith(PRICING_HREF.replace(/\/$/, '')) ? 'page' : undefined}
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
        {IS_DEMO_BUILD ? (
          <DemoClock onClick={onTimeMachineClick} open={timeMachineOpen} className={cn('t2f-focus', styles.icon, styles.clock)} />
        ) : null}

        {/* «Сказати тост» — лише поки свято йде (2026-11-13): вікно тосту на місці чату; без вікон — «Тости світу». */}
        {/* Повний сайт — без «Сказати тост»: тостів цього сезону немає, на time2fest.com кнопки теж немає (SPEC-22b). */}
        {FULL_SITE_BUILD ? null : toast === undefined ? <WhenCanToast>{toastLink}</WhenCanToast> : toast ? toastLink : null}

        {/* «Новорічний пас» — єдина яскрава кнопка (покупка); з пасом її немає — статус на аватарі. */}
        {hasPass ? null : (
          <NextLink
            href="/pass/"
            onClick={onPassClick}
            aria-current={passCurrent ? 'page' : undefined}
            aria-label={FULL_SITE_BUILD ? tp('pass') : t('passFull')}
            className={cn('t2f-focus', styles.pass)}
          >
            <Icon name="ticket" size={18} />
            <span className={styles.passShort}>{FULL_SITE_BUILD ? tp('passShort') : t('passShort')}</span>
            <span className={styles.passFull}>{FULL_SITE_BUILD ? tp('pass') : t('passFull')}</span>
          </NextLink>
        )}

        {/* Капсула «моє»: сповіщення | кабінет | меню. На телефоні — окремі значки без рамки. */}
        <div ref={mine} className={styles.mine} data-header-mine="">
          <button
            type="button"
            onClick={onNotificationsClick}
            aria-label={t('notifications', { count })}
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
          {user ? (
            <NextLink
              href="/account/"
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
              aria-current={signInCurrent ? 'page' : undefined}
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
            ref={menu}
            type="button"
            aria-label={FULL_SITE_BUILD ? (menuOpen ? tp('menuClose') : tp('menu')) : t('menu')}
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={onMenuClick}
            className={cn('t2f-focus', styles.text, styles.menu)}
          >
            <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
            <span className={styles.label}>{FULL_SITE_BUILD ? tp('menu') : t('menu')}</span>
          </button>
        </div>
        {celebration ? <CelebrationContent key={celebration.celebration.id} {...celebration} /> : null}
      </div>
    </header>
    </HeaderDock>
  );
}
