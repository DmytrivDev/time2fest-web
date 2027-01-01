'use client';

import { useTranslations } from 'next-intl';
import { cn } from './cn';
import { Icon } from './Icon';
import { PASS_AFTER } from '@/lib/pass/sale';

export interface PassMarkProps {
  /**
   * `filled` — золотий значок біля ніку в чаті (стилі вбудовані); `outline` — тихіший значок у тості: вигляд
   * (коло, рамка, розмір 16 px) задає `className` з `toast.module.css`.
   */
  variant?: 'filled' | 'outline';
  className?: string;
}

/** Значок «Новорічний пас» біля імені автора (чат, тост): квиток у колі, підпис — «VIP» зі `primitives.badge`. */
export function PassMark({ variant = 'filled', className }: PassMarkProps) {
  const t = useTranslations('primitives.badge');
  const outline = variant === 'outline';
  // Власник 2027-01-01: хто має пас першого сезону - «1-й сезон» біля імені. Усі паси досі - першого сезону; перед
  // продажем на 2027/28 сезон має приходити з сервера (docs/backlog.md).
  const first = PASS_AFTER && !outline;
  const label = t(first ? 'firstSeasonFull' : 'vip');
  if (first)
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        data-first-season=""
        className={cn('-ms-px flex h-4 shrink-0 items-center rounded-full bg-highlight text-on-highlight', className)}
        style={{ gap: 3, padding: '0 7px 0 5px', fontSize: 11, lineHeight: '16px', fontWeight: 800, whiteSpace: 'nowrap' }}
      >
        <Icon name="ticket" size={12} strokeWidth={2.4} />
        {t('firstSeason')}
      </span>
    );
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        outline ? null : '-ms-px flex size-4 shrink-0 items-center justify-center rounded-full bg-highlight text-on-highlight',
        className,
      )}
    >
      {outline ? <Icon name="ticket" size={12} strokeWidth={2.4} /> : <Icon name="ticket" size={16} className="size-3" />}
    </span>
  );
}
