'use client';

import { useTranslations } from 'next-intl';
import { cn } from './cn';

/**
 * Розміри — діаметр кола (`ROUND_DIAMETER`): xs чат і чипи, card картки «Зараз і далі», pill фішки з ім’ям, sm рядки,
 * md ТВ і картка мапи, lg герой країни, xl шапка панелі автора.
 */
export type FlagSize = 'xs' | 'card' | 'pill' | 'sm' | 'md' | 'lg' | 'xl';

export interface FlagProps {
  /** ISO 3166-1 alpha-2 (`UA`), `GB-ENG`/`GB-SCT`/`GB-WLS`, `EU` або особливий прапор (`earth`, `un`, `pride`, …). */
  code: string;
  size?: FlagSize;
  /** Назва країни мовою інтерфейсу (без відмінювання): «Прапор: <країна>». */
  name?: string;
  /** Поруч є текст з назвою — прапор лише прикраса (aria-hidden). */
  decorative?: boolean;
  /** Діаметр у px замість розміру за `size` (підказка мапи: 22 і 24). */
  diameter?: number;
  className?: string;
}

/** Діаметр кола: `xs` — 16 px, як ширина колишнього прямокутного на макетах чату. */
const ROUND_DIAMETER: Record<FlagSize, number> = { xs: 16, card: 16, pill: 18, sm: 20, md: 26, lg: 48, xl: 40 };

/**
 * Шлях до круглого прапора (`public/flags/round`): ISO малими, `GB-ENG` → `gb-eng`, `EU` → `eu`. Особливі прапори (`earth`,
 * `un`, `pride`, `trans`, `bisexual`) - теж файли: інакше аватар у шапці й меню лишався без них (власник 2026-12-24).
 */
export function roundFlagSrc(code: string): string {
  return `/flags/round/${code.toLowerCase()}.svg`;
}

/**
 * P23. Прапор — SVG, не емодзі, завжди круглий (пакет `circle-flags`, файли в `public/flags/round`; рішення власника
 * 2026-11-13 «усі прапори на сайті — круглі», прямокутний варіант прибрано); тонка темна обводка однакова для всіх розмірів.
 */
export function Flag({ code, size = 'sm', name, decorative, diameter, className }: FlagProps) {
  const t = useTranslations('primitives.flag');
  const hidden = decorative ?? !name;
  const label = name ? t('label', { country: name }) : undefined;
  const d = diameter ?? ROUND_DIAMETER[size];
  return (
    <span
      className={cn('relative inline-block shrink-0 overflow-hidden rounded-full align-middle', className)}
      style={{ width: d, height: d }}
      role={hidden ? undefined : 'img'}
      aria-label={hidden ? undefined : label}
      aria-hidden={hidden ? true : undefined}
      data-flag={code}
      data-size={size}
      data-round="true"
    >
      {/* Статичний SVG із нашого домену: next/image для нього зайвий (експорт без оптимізації). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={roundFlagSrc(code)} alt="" draggable={false} decoding="async" className="block size-full" />
      <span className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-border" aria-hidden="true" />
    </span>
  );
}
