'use client';

/** Скільки людей зараз на сайті - плашка між «Весь світ у 2027» і наступним блоком; бачить лише акаунт проєкту (2027-01-02). */
import { useTranslations } from 'next-intl';
import { useOwnerOnline } from '@/lib/api/hooks/live';
import s from './ownerOnline.module.css';

export function OwnerOnline() {
  const t = useTranslations('player');
  const count = useOwnerOnline();
  if (count === undefined) return null;
  return (
    <div className={s.gap} data-block="owner-online">
      <p className={s.pill}>
        <i aria-hidden="true" />
        {t('ownerOnline', { count })}
      </p>
    </div>
  );
}
