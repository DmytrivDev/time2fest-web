'use client';

/**
 * Службові сторінки (S-LEGAL) за дошкою `Desk-Legal-New2`, варіант B (рішення власника 2026-11-08): без чату; ліворуч
 * закріплений сайдбар «Документи» — під поточним документом його розділи (поточний розділ — жовта риска за прокруткою),
 * праворуч текст на решту ширини: заголовок і «Оновлено …» · «Коротко» · розділи з номерами (абзаци, посилання, списки,
 * таблиці; значок посилання на розділ) · «Інші документи» · «Нагору». Телефон: сайдбару немає — під шапкою закріплена
 * смуга «Зміст · 3. Навіщо ▾», дотик відкриває шторку з тим самим списком.
 *
 * Тексти (2026-12-07, перед перевіркою Creem) — ті самі, що на time2fest.com: файли `content/prelaunch/legal/*.md`
 * (розбір — `lib/prelaunch/legal.ts`), їх читає серверна сторінка (`lib/legal/sitePages.tsx`). Українська — за
 * адресою без префікса (`/privacy/`), інші мови — `/en/privacy/`, `/es/…`, `/fr/…`; під датою — посилання на інші мови.
 */
import { IS_DEMO_BUILD } from '@/lib/env';
import { useTranslations } from 'next-intl';
import { usePrefestSite } from '@/components/prefest/PrefestContext';
import { cn } from '@/components/primitives/cn';
import type { LegalDoc } from '@/lib/prelaunch/legal';
import { LEGAL_LOCALES, legalHref, otherLangHref, type LegalLocale } from '@/lib/legal/siteLinks';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { LegalDocView } from './LegalDocView';
import s from './legal.module.css';

/* eslint-disable @typescript-eslint/no-require-imports -- гілка іншого статусу не йде в пакет: умову обчислює збирач */
const PageFrame = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/shell/PageFrame') as typeof import('@/components/shell/PageFrame')).PageFrame;
const Footer = process.env.NEXT_PUBLIC_PRELAUNCH === '1' ? null : (require('@/components/shell/Footer') as typeof import('@/components/shell/Footer')).Footer;
/* eslint-enable @typescript-eslint/no-require-imports */

const OTHER_LANGS: Record<LegalLocale, string> = {
  uk: 'Цей документ іншими мовами:',
  en: 'This document in other languages:',
  es: 'Este documento en otros idiomas:',
  fr: 'Ce document dans d’autres langues :',
};
const LANG_NAMES: Record<LegalLocale, string> = { uk: 'Українська', en: 'English', es: 'Español', fr: 'Français' };

/** Тексту мовою сторінки немає (іспанська, французька) - показуємо англійський і кажемо мовою сторінки, що діє він. */
function EnglishNote({ lang }: { lang: string }) {
  const t = useTranslations('prelaunch.legal');
  return (
    <p className={s.short} lang={lang} data-legal-notice="">
      {t('englishNote')}
    </p>
  );
}

function OtherLangs({ doc, locale }: { doc: LegalDoc; locale: LegalLocale }) {
  return (
    <p className={s.short} data-legal-langs="">
      {OTHER_LANGS[locale]}{' '}
      {LEGAL_LOCALES.filter((l) => l !== locale).map((l, i) => (
        <span key={l}>
          {i ? ' · ' : null}
          {/* Інша мова - інша збірка з власним basePath: next/link додав би префікс поточної мови. */}
          <a href={otherLangHref(doc.href, l)} hrefLang={l} lang={l} className={cn('t2f-focus', s.link)}>
            {LANG_NAMES[l]}
          </a>
        </span>
      ))}
    </p>
  );
}

/** Один документ на обидва статуси: до свята `<main>` і підвал ставить каркас (`SiteShell`), на свято - `PageFrame` і сама сторінка. */
export function LegalPage({ doc, docs, locale = IS_DEMO_BUILD ? 'uk' : SITE_LOCALE }: { doc: LegalDoc; docs: readonly LegalDoc[]; locale?: LegalLocale }) {
  const site = usePrefestSite();
  const docLocale = doc.locale ?? locale;
  const notice = IS_DEMO_BUILD ? undefined : !PageFrame ? (
    docLocale !== locale ? <EnglishNote lang={locale} /> : undefined
  ) : (
    <OtherLangs doc={doc} locale={locale} />
  );
  const view = (
    <LegalDocView
      doc={doc}
      docs={docs}
      notice={notice}
      hrefFor={(href) => (PageFrame ? legalHref(href, locale) : site && href.startsWith('/') ? site.href(href) : href)}
      wrap={(content, toTop) =>
        Footer ? (
          <>
            <main id="content" tabIndex={-1} className={cn(s.main, 'focus:outline-none')} data-page="S-LEGAL" data-legal={doc.id}>
              {content}
            </main>
            <Footer />
            {toTop}
          </>
        ) : (
          <>
            <div className={s.main} data-legal={doc.id} lang={docLocale === locale ? undefined : docLocale}>
              {content}
            </div>
            {toTop}
          </>
        )
      }
    />
  );
  return PageFrame ? (
    <PageFrame attrs={{ lang: locale }} footer={false}>
      {view}
    </PageFrame>
  ) : (
    view
  );
}
