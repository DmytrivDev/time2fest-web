'use client';

/**
 * Вікно «Як купити пас у подарунок» (`O-GIFT-HOWTO`, SPEC-26 [Г13]): чотири кроки й примітка про одноразове посилання.
 * Десктоп — панель на місці картки оформлення (колонка), телефон — шторка (`OverlayManager`).
 */
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { authStyles as a } from '@/components/auth/AuthParts';
import { SideDialog } from '@/components/shell/SideDialog';
import { useOverlay } from '@/components/shell/OverlayManager';
import { formatUsd } from '@/lib/offers/format';
import { useSitePrices } from '@/lib/api/hooks/site';
import ps from '@/components/pass/pass.module.css';
import g from './gift.module.css';

export const GIFT_HOWTO_ID = 'O-GIFT-HOWTO';

function GiftHowToBody({ onClose }: { onClose: () => void }) {
  const t = useTranslations('gift.howto');
  const price = formatUsd(useSitePrices().pass);
  const steps = [1, 2, 3, 4] as const;
  return (
    <div className={g.howto} data-window={GIFT_HOWTO_ID}>
      <ol className={g.steps}>
        {steps.map((n) => (
          <li key={n}>
            <span className={g.stepTitle}>{t(`s${n}t`)}</span>
            <p className={g.stepText}>{t(`s${n}`, { price })}</p>
          </li>
        ))}
      </ol>
      <p className={g.howtoNote}>{t('note')}</p>
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.ghost)}
        style={{ marginTop: '1rem' }}
        onClick={onClose}
        data-action="howto-ok"
      >
        {t('ok')}
      </button>
    </div>
  );
}

/** Бічне вікно сайту (як меню: десктоп — панель праворуч, телефон — шторка) без OverlayManager на сторінці (повний сайт `/pass/`). */
export function GiftHowToSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('gift.howto');
  return (
    <SideDialog open={open} onOpenChange={onOpenChange} title={t('title')}>
      <GiftHowToBody onClose={() => onOpenChange(false)} />
    </SideDialog>
  );
}

/** Відкрити `O-GIFT-HOWTO` через OverlayManager (десктоп — на місці картки, телефон — шторка). */
export function useOpenGiftHowTo(): () => void {
  const t = useTranslations('gift.howto');
  const overlay = useOverlay();
  return useCallback(() => {
    const close = () => overlay.close(GIFT_HOWTO_ID);
    overlay.open({
      id: GIFT_HOWTO_ID,
      kind: 'form',
      chrome: 'board',
      title: (
        <span className={ps.windowTitle}>
          <Icon name="party" size={20} />
          {t('title')}
        </span>
      ),
      content: <GiftHowToBody onClose={close} />,
    });
  }, [overlay, t]);
}
