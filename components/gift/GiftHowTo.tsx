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
import ps from '@/components/pass/pass.module.css';
import c from '@/components/pass/passCard.module.css';
import { StreamerHowToSteps } from '@/components/streamers/StreamerHowToSteps';
import g from './gift.module.css';
import { GiftSteps } from './GiftSection';

export const GIFT_HOWTO_ID = 'O-GIFT-HOWTO';
/** «Що дає пас для стрімера» (власник 2026-12-23): те саме вікно з переліком паса для стрімера. */
export const STREAMER_HOWTO_ID = 'O-STREAMER-HOWTO';
export type HowToKind = 'gift' | 'streamer';

function HowToBody({ kind, onClose }: { kind: HowToKind; onClose: () => void }) {
  const t = useTranslations('gift.howto');
  const ts = useTranslations('streamer.howto');
  const streamer = kind === 'streamer';
  return (
    <div className={cn(g.howto, c.howto)} data-window={streamer ? STREAMER_HOWTO_ID : GIFT_HOWTO_ID}>
      {/* Ті самі кроки, що в секції «Пас у подарунок» сторінки паса - одна версія тексту. */}
      {streamer ? <StreamerHowToSteps /> : <GiftSteps compact />}
      <p className={g.howtoNote}>{streamer ? ts('note') : t('note')}</p>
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
export function HowToSheet({
  kind,
  open,
  onOpenChange,
}: {
  kind: HowToKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('gift.howto');
  const ts = useTranslations('streamer.howto');
  return (
    <SideDialog open={open} onOpenChange={onOpenChange} title={kind === 'streamer' ? ts('title') : t('title')} bodyClass={cn('t2f-chat-log', c.flush)}>
      <HowToBody kind={kind} onClose={() => onOpenChange(false)} />
    </SideDialog>
  );
}

/** Відкрити вікно через OverlayManager (десктоп — на місці картки, телефон — шторка). */
export function useOpenHowTo(kind: HowToKind): () => void {
  const t = useTranslations('gift.howto');
  const ts = useTranslations('streamer.howto');
  const overlay = useOverlay();
  return useCallback(() => {
    const streamer = kind === 'streamer';
    const id = streamer ? STREAMER_HOWTO_ID : GIFT_HOWTO_ID;
    const close = () => overlay.close(id);
    overlay.open({
      id,
      kind: 'form',
      chrome: 'board',
      title: (
        <span className={ps.windowTitle}>
          <Icon name={streamer ? 'broadcast' : 'party'} size={20} />
          {streamer ? ts('title') : t('title')}
        </span>
      ),
      content: <HowToBody kind={kind} onClose={close} />,
    });
  }, [kind, overlay, t, ts]);
}
