'use client';

/**
 * «Мої подарунки» в шапці власника паса після свята (рішення власника 2027-01-02): значок із числом подарунків на сторінці.
 * На телефоні стає на місце «Мого графіка»: усі значки в рядок не вміщаються, а графік після свята лишається в меню.
 */
import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { useStamps } from '@/lib/api/hooks/passport';
import h from './header.module.css';
import s from './headerGifts.module.css';

/** Посвідчення й наступний Новий рік є в кожного з пасом; плакат і картка складаються зі штампів. */
export const giftCount = (stamps: number) => (stamps ? 4 : 2);

export function HeaderGifts({ current }: { current: boolean }) {
  const t = useTranslations('menu');
  const count = giftCount(useStamps().length);
  return (
    <NextLink
      href="/my-gifts/"
      aria-current={current ? 'page' : undefined}
      aria-label={`${t('gifts')}: ${count}`}
      title={t('gifts')}
      className={cn('t2f-focus', h.icon, h.ring, s.gifts)}
      data-action="header-gifts"
    >
      <Icon name="gift" size={18} />
      <span aria-hidden="true" className={cn(h.badge, s.count)}>
        {count}
      </span>
    </NextLink>
  );
}
