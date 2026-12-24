'use client';

/** До свята: вікна сайту на місці картки оформлення (`#chat-slot` менеджера вікон) і стеження за оплатою (на свято його веде `PassShell`). */
import { useEffect, type ReactNode } from 'react';
import { ReturnNotice } from '@/components/checkout/ReturnNotice';
import pl from '@/components/prelaunch/site.module.css';
import { useOrderUpdates } from '@/lib/api/hooks/checkout';
import { refreshAfterPayment } from '@/lib/prelaunch/deviceSession';
import { resumePassFlow } from '@/stores/pass';
import ps from './pass.module.css';

/** Оплата пасу: відновлення незавершеної оплати після перезавантаження; замовлення оплачено — свіжа сесія пристрою й сповіщення (4.23). */
function PaymentSync() {
  useEffect(() => {
    void resumePassFlow();
  }, []);
  useOrderUpdates((o) => {
    if (o.status === 'paid' || o.status === 'refunded') refreshAfterPayment();
  });
  return null;
}

/** Над сторінкою: повернення з Creem (`?order=`) у її полях; новий акаунт після входу лишається на оформленні (6.1). */
export function PassTop() {
  return (
    <>
      <ReturnNotice frame={ps.notice} profileStep="none" />
      <PaymentSync />
    </>
  );
}

export const buyCardClass = pl.buyCard;

export function PassSide({ children }: { children: ReactNode }) {
  return (
    <>
      <div id="chat" className={pl.passSide} data-chat-hidden="true">
        <div id="chat-slot" className={pl.passSlot} />
      </div>
      <div className={pl.passBuyBody}>{children}</div>
    </>
  );
}
