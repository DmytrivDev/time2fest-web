'use client';

import { IS_DEMO_BUILD } from '@/lib/env';
import { useTranslations } from 'next-intl';
import NextLink from 'next/link';
import { usePathname } from 'next/navigation';
import { type MouseEvent, type ReactNode } from 'react';
import { useHeaderUser } from '@/components/auth/session';
import { cn } from '@/components/primitives/cn';
import { Icon, type IconName } from '@/components/primitives/Icon';
import { Switch } from '@/components/primitives/Switch';
import { useStamps } from '@/lib/api/hooks/passport';
import { currentPath, rememberReturn } from '@/lib/auth/returnTo';
import { isLocale } from '@/i18n/locales';
import { useLocaleLinks } from '@/lib/i18n/localeLinks';
import { PREFEST } from '@/lib/site/status';
import { PASS_AFTER } from '@/lib/pass/sale';
import { rememberLocale } from '@/lib/i18n/langMemory';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { switchSuffix } from '@/lib/i18n/switchTarget';
import { usePartyHref } from './OverlayManager';
import { authActions, useHasPass, useSession } from '@/lib/api/hooks/auth';
import { useGuestStore } from '@/stores/guest';
import site from './menuSite.module.css';
import { SocialLinksLazy } from './FullSiteLazy';
import { trackLanguageSwitch } from '@/lib/analytics/track';
import { HeaderAvatar } from './Header';
import { PRICING_HREF } from './pricingHref';
import ms from './menu.module.css';
import { SideDialog } from './SideDialog';

// Бічне вікно — окремий модуль (без хуків входу й API), щоб ним користувалося й меню передстартового сайту.
export { SideDialog };

/** Сайт на обох статусах; демо має свої тексти меню й без вибору мови. */
const SITE = !IS_DEMO_BUILD;

export interface MenuLanguage {
  code: string;
  /** Назва мовою самого пункту (без прапора). */
  name: string;
}

/** Порядок — англійська, іспанська, французька, українська (рішення власника 2026-11-08). */
export const MENU_LANGUAGES: MenuLanguage[] = [
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'uk', name: 'Українська' },
];

export interface MenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Поточна сторінка. */
  current?: 'home' | 'countries' | 'about';
  /** Назва місця, відео з якого стоїть на паузі («Лондон»); без неї рядок паузи не показується. */
  pausedPlace?: string;
  hasPass?: boolean;
  signedIn?: boolean;
  /** «Увійти» гостя: сторінка входу або (`onSignIn`) вікно входу під трансляцією. */
  onSignIn?: () => void;
  /** «Новорічний пас»: сторінка `/pass/` або (`onPass`) вікно оформлення під трансляцією. */
  onPass?: () => void;
  /** Штампів (підпис «Мій паспорт»); без значення — зі стору гостя. */
  stampCount?: number;
  /** Керований «Зменшити рух» (історії, тести); без нього — стор гостя. */
  reducedMotion?: boolean;
  onReducedMotionChange?: (value: boolean) => void;
}

function Row({
  href = '#',
  icon,
  title,
  hint,
  tag,
  highlight,
  current,
  className,
  onNavigate,
}: {
  href?: string;
  icon: IconName;
  title: ReactNode;
  hint?: ReactNode;
  tag?: ReactNode;
  highlight?: boolean;
  current?: boolean;
  className?: string;
  onNavigate: (e: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <li className={className}>
      {/* Сайт - без попереднього завантаження: відкрите меню інакше разом тягне дані всіх ~12 сторінок, і сторінка, яку
          натиснули, чекає в черзі (на телефоні - секунди, 2026-12-08). */}
      <NextLink href={href} prefetch={SITE ? false : undefined} aria-current={current ? 'page' : undefined} onClick={onNavigate} className={cn('t2f-focus t2f-transition', ms.row)}>
        <span aria-hidden="true" className={cn(ms.tile, highlight && ms.tileGold)}>
          <Icon name={icon} size={18} />
        </span>
        <span className={ms.rowText}>
          <span className={ms.rowTitle}>{title}</span>
          {hint ? <span className={ms.rowHint}>{hint}</span> : null}
        </span>
        {tag ?? <Icon name="chevron-right" size={16} className={ms.chev} />}
      </NextLink>
    </li>
  );
}

function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn(ms.section, className)}>
      <h3 className={ms.sectionTitle}>{title}</h3>
      <ul className={ms.list}>{children}</ul>
    </section>
  );
}

export interface MenuBodyProps extends Omit<MenuProps, 'open' | 'onOpenChange'> {
  /** Закрити меню (після переходу чи виходу). */
  onClose: () => void;
  /**
   * Не закривати меню при переході на сторінку (вікно `O-MENU` на `(live)`, власник 2026-11-08): лейаут `(live)` живе між
   * сторінками, тож змінюється лише вміст, а меню на новій сторінці вже відкрите. Radix-варіант (`Menu`) закривається.
   */
  keepOpenOnNavigate?: boolean;
}

/**
 * Вміст меню за дошкою `Desk-Menu-New` v2 (рішення власника 2026-11-08): мова — угорі одним рядом (EN · ES · FR · УКР, ширина
 * за вмістом); картка людини (гість — «Увійти»; увійшла — аватар, ім’я · кабінет, пошта або «Новорічний пас активний»);
 * «Моє свято» (паспорт, графік — без пасу з ярликом «Пас», кімната перегляду, режим вечірки, останнім — рейтинг), нижче
 * «Сайт» (порядок — власник 2026-12-27); «Ще» («Тости» — десктоп, допомога, «Зменшити рух»);
 * Пункт «Тости» прибрано: тостів цього сезону немає (рішення власника 2026-11-26, `lib/toast/enabled`);
 * «Вийти» — у кінці списку (до нього гортають; власник 2026-11-08).
 * На сторінках `(live)` вміст відкривається вікном `O-MENU` через `OverlayManager` (десктоп — на місці чату, телефон — шторка
 * до відео), поза ними — `Menu` (Radix Dialog).
 */
export function MenuBody({
  current,
  pausedPlace,
  hasPass: hasPassProp,
  signedIn: signedInProp,
  onSignIn,
  onPass,
  stampCount,
  reducedMotion,
  onReducedMotionChange,
  onClose,
  keepOpenOnNavigate = false,
}: MenuBodyProps) {
  const t = useTranslations('menu');
  const th = useTranslations('header');
  const tp = useTranslations('prelaunch.header');
  const stored = useGuestStore((s) => s.reducedMotion);
  const setStored = useGuestStore((s) => s.setReducedMotion);
  const storedPass = useHasPass();
  const stamps = useStamps().length;
  const email = useSession().session?.user?.email ?? null;
  const signOut = () => void authActions.signOut();
  const user = useHeaderUser();
  const signedIn = signedInProp ?? Boolean(user);
  const hasPass = hasPassProp ?? (Boolean(user) && storedPass);
  const motion = reducedMotion ?? stored;
  // Мова - це збірка: кожна мова в меню - посилання на ту саму сторінку іншою мовою.
  const links = useLocaleLinks();
  const pathname = usePathname();
  const here = (href: string) => href !== '#' && !!pathname?.startsWith(href.replace(/\/$/, ''));
  // Поточна сторінка — з адреси (меню лишається відкритим між сторінками); `current` — для історій і тестів без роутера.
  const page =
    pathname === '/' ? 'home' : pathname?.startsWith('/countries') || pathname?.startsWith('/country/') ? 'countries' : pathname?.startsWith('/about') ? 'about' : pathname ? undefined : current;
  const count = stampCount ?? stamps;
  const close = onClose;
  // Перехід на сторінку: у вікні `O-MENU` меню лишається відкритим, у Radix-варіанті — закривається.
  const navigate = keepOpenOnNavigate ? () => undefined : close;
  // «Режим вечірки»: телефон і планшет-портрет — інформаційна сторінка `/tv-info/` (2026-11-10).
  const partyHref = usePartyHref();

  return (
    <div className={cn(ms.content, SITE && site.menuContent)} data-menu-body="">
      {pausedPlace ? (
        <div role="status" className={ms.paused}>
          <Icon name="pause" size={16} />
          <span>{t('playerPaused', { place: pausedPlace })}</span>
        </div>
      ) : null}

      {/* Мова — угорі, одним рядом; окремої кнопки мови в шапці немає. Демо — лише англійською, без вибору мови (2026-12-07). */}
      {IS_DEMO_BUILD ? null : (
      <div role="group" aria-label={t('language')} className={ms.langs}>
        {MENU_LANGUAGES.map((l) => {
          const href = links.find((x) => x.locale === l.code)?.href;
          if (!href || !isLocale(l.code)) return null;
          const code = l.code;
          const on = code === SITE_LOCALE;
          return (
            <a
              key={code}
              href={href}
              hrefLang={code}
              lang={code}
              aria-current={on ? 'true' : undefined}
              data-state={on ? 'checked' : 'unchecked'}
              onClick={(e) => {
                trackLanguageSwitch(code, 'menu', SITE_LOCALE);
                rememberLocale(code);
                // Запит і якір - ті самі (`?zone=`, `#chat`): їх видно лише в браузері.
                e.currentTarget.href = href + switchSuffix(window.location.search, window.location.hash);
              }}
              className={cn('t2f-focus t2f-transition', ms.lang, SITE && site.menuLang)}
            >
              {l.name}
            </a>
          );
        })}
      </div>
      )}

      {user ? (
        <NextLink href="/account/" onClick={close} className={cn('t2f-focus t2f-transition', ms.card)} data-block="menu-account">
          <span className={ms.avatar}>
            <HeaderAvatar user={user} pass={hasPass} label={th('passLabel')} />
          </span>
          <span className={ms.cardText}>
            <span className={ms.cardName}>
              {user.name} <span className={ms.cardCabinet}>· {t('cabinet')}</span>
            </span>
            {hasPass ? (
              <span className={ms.passChip}>
                <Icon name="ticket" size={14} />
                {t('passActive')}
              </span>
            ) : (
              <span className={ms.cardEmail}>{email}</span>
            )}
          </span>
          <Icon name="chevron-right" size={16} className={ms.chev} />
        </NextLink>
      ) : (
        <div className={ms.guest} data-block="menu-guest">
          <p className={ms.guestTitle}>{t('guestTitle')}</p>
          <p className={ms.guestText}>{t('guestText')}</p>
          <NextLink
            href="/login/"
            onClick={(e) => {
              if (onSignIn) {
                e.preventDefault();
                onSignIn();
              } else {
                rememberReturn(currentPath());
                close();
              }
            }}
            className={cn('t2f-focus t2f-transition', ms.signIn)}
          >
            <Icon name="user" size={18} />
            {t('signIn')}
          </NextLink>
        </div>
      )}

      <nav aria-label={t('navLabel')}>
        <Section title={t('sectionMine')}>
          <Row
            href="/passport/"
            icon="passport"
            title={t('passport')}
            hint={signedIn ? t('passportHintAccount', { count }) : t('passportHint', { count })}
            current={here('/passport/')}
            onNavigate={navigate}
          />
          {PASS_AFTER && hasPass ? (
            <Row href="/my-gifts/" icon="ticket" title={t('gifts')} current={here('/my-gifts/')} onNavigate={navigate} />
          ) : null}
          <Row
            href="/schedule/"
            icon="calendar"
            title={t('schedule')}
            hint={t('scheduleHint')}
            current={here('/schedule/')}
            tag={
              hasPass ? undefined : (
                <span className={ms.passTag}>
                  <Icon name="ticket" size={12} />
                  {t('passTag')}
                </span>
              )
            }
            onNavigate={(e) => {
              // Без пасу «Мій графік» показує, що дає пас: оформлення вікном (свято йде) чи сторінка графіка.
              if (!hasPass && onPass) {
                e.preventDefault();
                onPass();
              } else navigate();
            }}
          />
          <Row href="/room/" icon="grid4" title={PREFEST ? tp('room') : t('room')} hint={t('roomHint')} current={here('/room/')} onNavigate={navigate} />
          <Row href={partyHref} icon="tv" title={t('partyMode')} hint={t('partyHint')} current={here('/tv-info/') || (SITE && here('/tv/'))} onNavigate={navigate} />
          <Row href="/rating/" icon="star" title={t('rating')} current={here('/rating/')} onNavigate={navigate} />
        </Section>
        {SITE ? (
          // Сайт (SPEC-22b): Головна, Країни, Ігри, Новорічний пас, «Про нас» (після паса - власник 2026-12-30), Ціни — на всіх ширинах.
          <Section title={t('sectionSite')}>
            <Row href="/" icon="home" title={tp('home')} current={page === 'home'} onNavigate={navigate} />
            <Row href="/countries/" icon="map" title={tp('countries')} current={page === 'countries'} onNavigate={navigate} />
            <Row href="/games/" icon="party" title={t('games')} current={here('/games/')} onNavigate={navigate} />
            <Row
              href="/pass/"
              icon="ticket"
              title={tp('pass')}
              highlight
              current={here('/pass/')}
              onNavigate={(e) => {
                // Свято йде — оформлення вікном під трансляцією, як «Пас» у шапці.
                if (onPass) {
                  e.preventDefault();
                  onPass();
                } else navigate();
              }}
            />
            <Row href="/about/" icon="info" title={t('about')} current={here('/about/')} onNavigate={navigate} />
            <Row href={PRICING_HREF} icon="card" title={tp('pricing')} current={here(PRICING_HREF)} onNavigate={navigate} />
          </Section>
        ) : (
          <Section title={t('sectionSite')} className={ms.notDesk}>
            <Row href="/" icon="home" title={t('home')} current={page === 'home'} onNavigate={navigate} />
            <Row href="/countries" icon="map" title={t('countries')} current={page === 'countries'} onNavigate={navigate} />
            <Row href="/about/" icon="info" title={t('about')} current={page === 'about'} onNavigate={navigate} />
          </Section>
        )}
        <Section title={t('sectionMore')}>
          <Row href="/help/" icon="help" title={t('help')} current={here('/help/')} onNavigate={navigate} />
          <li>
            <Switch
              label={
                <span className={ms.switchLabel}>
                  <span aria-hidden="true" className={ms.tile}>
                    <Icon name="motion" size={18} />
                  </span>
                  <span className={ms.rowTitle}>{t('reduceMotion')}</span>
                </span>
              }
              checked={motion}
              onCheckedChange={(v) => {
                setStored(v);
                onReducedMotionChange?.(v);
              }}
              className={ms.switchRow}
            />
          </li>
        </Section>
      </nav>

      {/* Пошта й соцмережі одним рядом унизу (документи - лише в підвалі). */}
      {SITE && SocialLinksLazy ? <SocialLinksLazy className={site.menuSocial} /> : null}

      {/* «Вийти» — у кінці списку, до нього гортають (не закріплене; власник 2026-11-08). */}
      {signedIn ? (
        <button
          type="button"
          onClick={() => {
            signOut();
            close();
          }}
          className={cn('t2f-focus t2f-transition', ms.signOut)}
        >
          <Icon name="sign-out" size={18} />
          {t('signOut')}
        </button>
      ) : null}
    </div>
  );
}

/** Меню поза `(live)` — у бічному вікні (`SideDialog`). */
export function Menu({ open, onOpenChange, ...rest }: MenuProps) {
  const t = useTranslations('menu');
  return (
    <SideDialog open={open} onOpenChange={onOpenChange} title={t('title')} logo>
      <MenuBody {...rest} onClose={() => onOpenChange(false)} />
    </SideDialog>
  );
}
