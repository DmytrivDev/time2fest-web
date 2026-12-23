'use client';

/**
 * Стан №9 «Оплату повернено, пас вимкнено» на сторінці паса: та сама плашка, що й у кабінеті (`PassPlaque`, «pdz-09»),
 * але без кнопок («Оформити пас» тут — сама форма оплати нижче). Окремий файл, щоб не тягнути `PassWindow` (цикл імпортів).
 */

import { useTranslations } from 'next-intl';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { useSession } from '@/lib/api/hooks/auth';
import { useMyStreamer } from '@/lib/api/hooks/streamers';
import c from '@/components/pass/passCard.module.css';
import s from './account.module.css';

export function PassRefundedPlaque() {
  const t = useTranslations('account.pass');
  const session = useSession().session;
  const { ready, streamer } = useMyStreamer();
  // Активний пас будь-якого виду важить більше за давнє повернення; без входу про чиєсь повернення не кажемо (власник 2026-12-23).
  if (!session?.user || session.passRefund?.status !== 'refunded' || session.hasPass || !ready || streamer) return null;
  return (
    <div className={cn(s.plaque, s.plaqueOff, c.refunded)} data-block="pass-plaque" data-pass="refunded">
      <span aria-hidden="true" className={s.plaqueIcon}>
        <Icon name="ticket" size={22} />
      </span>
      <div className={cn(s.plaqueText, c.refundedText)}>
        {/* Вузька права колонка сторінки паса: квиток угорі, під ним назва з позначкою (власник 2026-12-23). */}
        <div className={cn(s.plaqueTitle, s.plaqueTitleStack, c.refundedTitle)}>
          {t('title')}
          <span className={cn(s.status, s.statusOff)}>{t('off')}</span>
        </div>
        <p className={cn(s.plaqueHint, c.refundedHint)}>{t('refundedText')}</p>
      </div>
    </div>
  );
}
