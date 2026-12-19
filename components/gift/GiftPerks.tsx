'use client';

/**
 * «Що дає пас» на сторінці друга (SPEC-26, правка власника 2026-12-19): ненав'язливе посилання під квитком відкриває
 * можливості паса (ті самі, що в «Усе про пас»), але без «Оформити пас» - це подарунок, головна дія лишається
 * «Отримати пас». З OverlayManager - вікно сайту (десктоп - панель, телефон - шторка), без нього - бічне вікно `SideDialog`.
 */
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { authStyles as a } from '@/components/auth/AuthParts';
import { AlsoInPass, MainFeatures, usePassFeatures } from '@/components/pass/PassInfo';
import { cn } from '@/components/primitives/cn';
import { Icon } from '@/components/primitives/Icon';
import { SideDialog } from '@/components/shell/SideDialog';
import { useHasOverlayManager, useOverlay } from '@/components/shell/OverlayManager';
import g from './gift.module.css';

export const GIFT_PERKS_ID = 'O-GIFT-PERKS';

function GiftPerksBody({ onClose }: { onClose: () => void }) {
  const t = useTranslations('gift.howto');
  const { main, also } = usePassFeatures();
  return (
    <div className="flex flex-col gap-4 px-4 pb-4 pt-3.5" data-window={GIFT_PERKS_ID}>
      <MainFeatures items={main} />
      <AlsoInPass items={also} />
      <button
        type="button"
        className={cn('t2f-focus', a.btn, a.ghost)}
        onClick={onClose}
        data-action="perks-ok"
      >
        {t('ok')}
      </button>
    </div>
  );
}

export function GiftPerksLink() {
  const t = useTranslations('gift.claim');
  const overlay = useOverlay();
  const managed = useHasOverlayManager();
  const [sheet, setSheet] = useState(false);
  const open = () => {
    if (!managed) return setSheet(true);
    const close = () => overlay.close(GIFT_PERKS_ID);
    overlay.open({
      id: GIFT_PERKS_ID,
      kind: 'form',
      chrome: 'board',
      title: t('perks'),
      content: <GiftPerksBody onClose={close} />,
    });
  };
  return (
    <>
      <button
        type="button"
        className={cn('t2f-focus', g.howtoLink, g.claimPerks)}
        onClick={open}
        data-action="gift-perks"
      >
        <Icon name="help" size={16} />
        {t('perks')}
      </button>
      {managed ? null : (
        <SideDialog open={sheet} onOpenChange={setSheet} title={t('perks')}>
          <GiftPerksBody onClose={() => setSheet(false)} />
        </SideDialog>
      )}
    </>
  );
}
