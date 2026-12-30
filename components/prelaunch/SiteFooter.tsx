'use client';

/**
 * Підвал мовного дерева (на основі `PrefestFooter`): лише сторінки передстартового сайту, пошта підтримки, мови, соцмережі.
 * Документи — Умови, Конфіденційність, Оплата й повернення, Правила чату, Cookies, Автори (рішення власника 2026-11-26).
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import type { CookieChoices } from '@/components/legal/Cookies';
import siteJson from '@/data/prelaunch/site.json';
import { Logo } from '@/components/primitives/Logo';
import { cn } from '@/components/primitives/cn';
import ft from '@/components/prefest/PrefestFooter.module.css';
import p from '@/components/prefest/prefest.module.css';
import { LOCALE_NAMES, type Locale } from '@/i18n/locales';
import { localeHref, PAGES, type PageKey } from '@/lib/prelaunch/href';
import { isRouteEnabled } from '@/lib/prelaunch/pages.mjs';
import { PREFEST } from '@/lib/site/status';
import { keepApplyQuery, rememberLocale, useLocaleLinks } from './LangSwitch';
import { trackLanguageSwitch } from '@/lib/analytics/track';
import { CookieSettingsLink } from './SiteCookies';
import { SocialLinks } from './SocialIcon';
import s from './site.module.css';

export const SITE = siteJson as { email: string; social: { name: string; url: string }[] };

export type FootKey = PageKey | 'schedule' | 'map';
const GROUPS: {
  title: 'groupFest' | 'groupAbout' | 'groupDocs';
  links: { key: FootKey; path: string }[];
}[] = [
  {
    title: 'groupFest',
    links: [
      { key: 'countries', path: PAGES.countries },
      // На свято розклад головної - «Зараз і далі».
      { key: 'schedule', path: PREFEST ? '/#schedule' : '/#now-next' },
      { key: 'map', path: '/#map' },
      { key: 'room', path: PAGES.room },
    ],
  },
  {
    title: 'groupAbout',
    links: [
      { key: 'about', path: PAGES.about },
      { key: 'pass', path: PAGES.pass },
      { key: 'pricing', path: PAGES.pricing },
      { key: 'help', path: PAGES.help },
    ],
  },
  {
    title: 'groupDocs',
    links: [
      { key: 'terms', path: PAGES.terms },
      { key: 'privacy', path: PAGES.privacy },
      { key: 'refunds', path: PAGES.refunds },
      { key: 'rules', path: PAGES.rules },
      { key: 'cookies', path: PAGES.cookies },
      { key: 'credits', path: PAGES.credits },
    ],
  },
];

/**
 * Той самий підвал і в повному сайті (SPEC-22b, `components/shell/Footer`): там адреси — шляхи збірки без мови (`basePath`
 * додає `next/link`), свої цілі для «Розклад» / «Мапа поясів» / «Ціни», свої категорії cookies і живий рядок `extra`.
 * Без цих пропсів — передстартовий сайт, як був.
 */
export function SiteFooter({
  locale,
  hrefOf = (path) => localeHref(locale, path),
  paths,
  enabled = (path) => path.includes('#') || isRouteEnabled(path),
  optionalCookies,
  extra,
}: {
  locale: Locale;
  /** Шлях сторінки → адреса посилання. */
  hrefOf?: (path: string) => string;
  /** Інші цілі пунктів (повний сайт: якорі головної, «Ціни»). */
  paths?: Partial<Record<FootKey, string>>;
  /** Чи показувати пункт. */
  enabled?: (path: string) => boolean;
  optionalCookies?: readonly (keyof CookieChoices)[];
  /** Рядок під нижньою смугою (повний сайт: попередження про спалахи й «Зменшити рух»). */
  extra?: ReactNode;
}) {
  const t = useTranslations('prelaunch.footer');
  const h = useTranslations('prelaunch.header');
  const langs = useLocaleLinks();
  return (
    <footer className={ft.ft}>
      <div className={p.wrap}>
        <div className={ft.cols}>
          <div className={ft.brand}>
            <Logo variant="footer" href={hrefOf(PAGES.home)} label={h('logoLabel')} />
            <p className={ft.tag}>{t('tagline')}</p>
            {/* Пошта підтримки — на кожній сторінці (вимога платіжного провайдера; рішення власника 2026-11-26). */}
            <a className={ft.mail} href={`mailto:${SITE.email}`} aria-label={`${t('support')}: ${SITE.email}`}>
              {SITE.email}
            </a>
            <SocialLinks />
          </div>
          {GROUPS.map((g) => (
            <div className={ft.col} key={g.title}>
              <p className={s.footTitle}>{t(g.title)}</p>
              {g.links
                .map((l) => ({ key: l.key, path: paths?.[l.key] ?? l.path }))
                .filter((l) => enabled(l.path))
                .map((l) => (
                  <NextLink key={l.key} href={hrefOf(l.path)}>
                    {t(l.key)}
                  </NextLink>
                ))}
              {g.title === 'groupDocs' ? (
                <CookieSettingsLink className={s.footButton} {...(optionalCookies ? { optional: optionalCookies } : {})} />
              ) : null}
            </div>
          ))}
        </div>
        <div className={cn(ft.bottom)}>
          <span>{t('copyright')}</span>
          <ul className={s.footLangs} aria-label={t('languageLabel')}>
            {langs.map((l) => (
              <li key={l.locale}>
                <a
                  href={l.href}
                  hrefLang={l.locale}
                  lang={l.locale}
                  aria-current={l.locale === locale ? 'true' : undefined}
                  onClick={(e) => {
                    keepApplyQuery(e.currentTarget, l.href);
                    trackLanguageSwitch(l.locale, 'footer', locale);
                    rememberLocale(l.locale);
                  }}
                >
                  {LOCALE_NAMES[l.locale]}
                </a>
              </li>
            ))}
          </ul>
        </div>
        {extra}
      </div>
    </footer>
  );
}
