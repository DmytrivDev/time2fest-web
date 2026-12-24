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
import { cn } from '@/components/primitives/cn';
import { Footer } from '@/components/shell/Footer';
import { PageFrame } from '@/components/shell/PageFrame';
import type { LegalDoc } from '@/lib/legal/docs';
import { LEGAL_LOCALES, legalHref, otherLangHref, type LegalLocale } from '@/lib/legal/siteLinks';
import { SITE_LOCALE } from '@/lib/i18n/siteLocale';
import { LegalDocView } from './LegalDocView';
import s from './legal.module.css';

const OTHER_LANGS: Record<LegalLocale, string> = {
  uk: 'Цей документ іншими мовами:',
  en: 'This document in other languages:',
  es: 'Este documento en otros idiomas:',
  fr: 'Ce document dans d’autres langues :',
};
const LANG_NAMES: Record<LegalLocale, string> = { uk: 'Українська', en: 'English', es: 'Español', fr: 'Français' };

export function LegalPage({ doc, docs, locale = IS_DEMO_BUILD ? 'uk' : SITE_LOCALE }: { doc: LegalDoc; docs: readonly LegalDoc[]; locale?: LegalLocale }) {
  const langs = (
    <p className={s.short} data-legal-langs="">
      {OTHER_LANGS[locale]}{' '}
      {LEGAL_LOCALES.filter((l) => l !== locale).map((l, i) => (
        <span key={l}>
          {i ? ' · ' : null}
          {/* Інша мова — інша збірка з власним basePath: next/link додав би префікс поточної мови (блок є лише на повному сайті). */}
          <a href={otherLangHref(doc.href, l)} hrefLang={l} lang={l} className={cn('t2f-focus', s.link)}>
            {LANG_NAMES[l]}
          </a>
        </span>
      ))}
    </p>
  );

  return (
    <PageFrame attrs={{ lang: locale }} footer={false}>
      <LegalDocView
        doc={doc}
        docs={docs}
        notice={IS_DEMO_BUILD ? undefined : langs}
        hrefFor={(href) => legalHref(href, locale)}
        wrap={(content, toTop) => (
          <>
            <main
              id="content"
              tabIndex={-1}
              className={cn(s.main, 'focus:outline-none')}
              data-page="S-LEGAL"
              data-legal={doc.id}
            >
              {content}
            </main>
            <Footer />
            {toTop}
          </>
        )}
      />
    </PageFrame>
  );
}
