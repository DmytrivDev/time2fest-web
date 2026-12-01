'use client';

/**
 * Стан №9 «Оплату повернено, пас вимкнено» на сторінці паса: та сама плашка, що й у кабінеті (`PassPlaque`, «pdz-09»),
 * але без кнопок («Оформити пас» тут — сама форма оплати нижче). Окремий файл, щоб не тягнути `PassWindow` (цикл імпортів).
 */

import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { useSession } from '@/lib/api/hooks/auth';
import s from './account.module.css';

export function PassRefundedPlaque() {
  const t = useTranslations('account.pass');
  const refunded = useSession().session?.passRefund?.status === 'refunded';
  if (!refunded) return null;
  return (
    <div className={cn(s.plaque, s.plaqueOff)} data-block="pass-plaque" data-pass="refunded">
      <span aria-hidden="true" className={s.plaqueIcon}>
        <Icon name="ticket" size={22} />
      </span>
      <div className={s.plaqueText}>
        <div className={s.plaqueTitle}>
          {t('title')}
          <span className={cn(s.status, s.statusOff)}>{t('off')}</span>
        </div>
        <p className={s.plaqueHint}>{t('refundedText')}</p>
      </div>
    </div>
  );
}
