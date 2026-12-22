'use client';

/**
 * «Допомога» (пакет 5.21; порядок — пакет 6.10, рішення власника 2026-12-05): сторінка — передусім форма. Зверху — форма
 * звернення «Напиши нам» (`HelpContactForm`, як у пакеті 4.21); під нею — часті питання, усі відкриті (не акордеон), парна
 * кількість — на десктопі дві колонки рівними парами; нижче — коротко решта корисного з колишнього тексту сторінки (як дивитися,
 * чат, паспорт, режим вечірки, рейтинг, документи), без нумерації. Лише наявні частини сайту: секції й заголовки
 * головної (`prefest.module.css`), картки питань — вигляд «Коротко про головне» у відкритому стані.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { cn } from '@/components/primitives/cn';
import { usePrefest } from '@/components/prefest/PrefestContext';
import p from '@/components/prefest/prefest.module.css';
import type { SiteData } from '@/lib/prelaunch/site';
import { HelpContactForm } from './HelpContactForm';
import { SITE } from './SiteFooter';
import { SiteShell } from './SiteShell';
import h from './helpPage.module.css';

/** Часті питання — парна кількість (дві колонки рівними парами). */
export const HELP_FAQ = ['refund', 'video', 'answer', 'topics', 'price', 'start', 'account', 'code'] as const;
/** Коротко про сайт — під формою. */
export const HELP_MORE = ['watch', 'chat', 'passport', 'party', 'rating', 'docs'] as const;

/** Посилання в текстах: тег → сторінка сайту. */
const LINKS: Record<string, string> = {
  refunds: '/refunds/',
  pricing: '/pricing/',
  account: '/account/',
  countries: '/countries/',
  room: '/room/',
  rules: '/rules/',
  passport: '/passport/',
  tv: '/tv-info/',
  rating: '/rating/',
  terms: '/terms/',
  privacy: '/privacy/',
  cookies: '/cookies/',
};

/** Вміст сторінки без оболонки: передстарт — у `SiteShell`, повний сайт — у `FestiveSitePage` (SPEC-22b). */
export function HelpBody() {
  const t = useTranslations('prelaunch.helpPage');
  const { site } = usePrefest();
  const href = (path: string) => (site ? site.href(path) : path);
  const links = Object.fromEntries(
    Object.entries(LINKS).map(([tag, path]) => [
      tag,
      (chunks: ReactNode) => (
        <NextLink href={href(path)} className={cn('t2f-focus', h.link)}>
          {chunks}
        </NextLink>
      ),
    ]),
  );
  return (
    <>
      <section className={cn(p.sec, p.wrap, h.head)} aria-labelledby="help-h" data-block="help-head">
        <h1 className={p.h2} id="help-h">
          {t('title')}
        </h1>
        <p className={p.intro}>{t('lead')}</p>
      </section>

      <section className={cn(p.wrap, h.formSec)} aria-labelledby="help-form-h" data-block="help-form" id="contact">
        <div className={h.formIntro}>
          <h2 className={h.h2} id="help-form-h">
            {t('formTitle')}
          </h2>
          <p className={h.formLead}>{t('formLead')}</p>
        </div>
        <HelpContactForm supportEmail={SITE.email} privacyHref={href('/privacy/')} />
      </section>

      <section className={cn(p.wrap, h.faqSec)} aria-labelledby="help-faq-h" data-block="help-faq">
        <h2 className={h.h2} id="help-faq-h">
          {t('faqTitle')}
        </h2>
        <ul className={h.faq}>
          {HELP_FAQ.map((k) => (
            <li key={k} className={h.qa} data-help-faq={k}>
              <h3 className={h.q}>{t(`faq.${k}.q`)}</h3>
              <p className={h.a}>{t.rich(`faq.${k}.a`, links)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={cn(p.wrap, h.moreSec)} aria-labelledby="help-more-h" data-block="help-more">
        <h2 className={h.h2} id="help-more-h">
          {t('moreTitle')}
        </h2>
        <ul className={h.more}>
          {HELP_MORE.map((k) => (
            <li key={k} className={h.moreItem} data-help-more={k}>
              <h3 className={h.moreTitle}>{t(`more.${k}.title`)}</h3>
              <p className={h.moreText}>{t.rich(`more.${k}.text`, links)}</p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export function HelpPage({ site }: { site: SiteData }) {
  return (
    <SiteShell site={site} current="help" page="S-PL-HELP">
      <HelpBody />
    </SiteShell>
  );
}
