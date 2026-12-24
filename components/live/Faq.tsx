'use client';

/**
 * «Питання й відповіді» (C19, C20). Сайт (обидва статуси) — картки «Коротко про головне» з головної, однакові на всіх
 * сторінках (рішення власника 2026-11-19 і 2026-12-24). Демо — секція з `h2` і склеєний Accordion.
 * Тексти питань — без відмінювання назв (шаблони «<Країна> · …»).
 */
import { useId } from 'react';
import { useTranslations } from 'next-intl';
import { Accordion } from '@/components/primitives/Accordion';
import { cn } from '@/components/primitives/cn';
import { PrefestFaqList } from '@/components/prefest/PrefestFaq';
import { FULL_SITE_BUILD } from '@/lib/i18n/basePath';
import { PREFEST } from '@/lib/site/status';
import live from './live.module.css';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface FaqProps {
  items: readonly FaqItem[];
  /** `2` — дві колонки від десктопа (список країн). */
  columns?: 1 | 2;
  className?: string;
}

export function Faq({ items, columns = 1, className }: FaqProps) {
  const tNav = useTranslations('nav');
  const headingId = useId();
  if (!items.length) return null;
  if (PREFEST || FULL_SITE_BUILD) {
    return (
      <PrefestFaqList
        stacks
        title={tNav('faq')}
        items={items.map((it) => ({ id: it.id, question: it.question, answer: it.answer }))}
        {...(className ? { className } : {})}
      />
    );
  }
  const toData = (list: readonly FaqItem[]) => list.map((it) => ({ value: it.id, title: it.question, content: it.answer }));
  const half = Math.ceil(items.length / 2);
  return (
    <section aria-labelledby={headingId} data-faq="" className={cn('flex flex-col gap-3', className)}>
      <h2 id={headingId} className="text-headline-sm text-text">
        {tNav('faq')}
      </h2>
      {columns === 2 ? (
        <div className={cn('grid gap-3 lg:grid-cols-2 lg:items-start', live.faqGrid)}>
          <Accordion items={toData(items.slice(0, half))} />
          {items.length > half ? <Accordion items={toData(items.slice(half))} /> : null}
        </div>
      ) : (
        <Accordion items={toData(items)} />
      )}
    </section>
  );
}
