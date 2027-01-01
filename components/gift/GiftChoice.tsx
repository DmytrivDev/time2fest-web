'use client';

/**
 * Пас у подарунок (SPEC-26) — частини картки оформлення: перемикач «Собі / У подарунок» з посиланням «Як купити пас у
 * подарунок» (вікно `O-GIFT-HOWTO`) і поля подарунка (ім’я друга - за бажанням, підпис - обов’язково). Стан — `stores/pass`.
 */
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useHasOverlayManager } from '@/components/shell/OverlayManager';
import { SegmentedControl } from '@/components/primitives/SegmentedControl';
import { TextField } from '@/components/primitives/TextField';
import { Icon } from '@/components/primitives/Icon';
import { GIFT_NAME_MAX, GIFT_SIGNATURE_MAX } from '@/lib/api/contracts/checkout';
import { useMyStreamer, useStreamerProduct } from '@/lib/api/hooks/streamers';
import { usePassStore, type PassMode } from '@/stores/pass';
import { PASS_AFTER } from '@/lib/pass/sale';
import { HowToSheet, useOpenHowTo } from './GiftHowTo';
import g from './gift.module.css';

export function GiftChoice() {
  const t = useTranslations('gift.choice');
  const ts = useTranslations('streamer.buy');
  const tw = useTranslations('streamer.howto');
  const mode = usePassStore((st) => st.mode);
  // «Для стрімера» (SPEC-27) - лише поки пас для стрімера в продажу; зник з продажу - знову «Собі».
  const { product, loading } = useStreamerProduct();
  // Хто вже має пас для стрімера, другого не купує: лишаються «Собі» і «У подарунок».
  const owned = useMyStreamer().streamer !== null;
  const streamer = !owned && (!!product || (mode === 'streamer' && loading));
  useEffect(() => {
    if (mode === 'streamer' && !streamer) usePassStore.getState().setMode('self');
  }, [mode, streamer]);
  const howto = mode === 'streamer' ? 'streamer' : 'gift';
  const openWindow = useOpenHowTo(howto);
  const managed = useHasOverlayManager();
  const [sheet, setSheet] = useState(false);
  const openHowTo = managed ? openWindow : () => setSheet(true);
  // Після свята - лише собі: подарунок і пас для стрімера потрібні на саме свято.
  useEffect(() => {
    if (PASS_AFTER && mode !== 'self') usePassStore.getState().setMode('self');
  }, [mode]);
  if (PASS_AFTER) return null;
  return (
    <div className={g.choice} data-row="gift-choice" data-options={streamer ? 3 : 2}>
      <SegmentedControl
        label={t('label')}
        value={mode}
        onValueChange={(v) => v && usePassStore.getState().setMode(v as PassMode)}
        options={[
          { value: 'self', label: t('self') },
          { value: 'gift', label: t('gift') },
          ...(streamer ? [{ value: 'streamer', label: ts('option') }] : []),
        ]}
      />
      <button type="button" className={`t2f-focus ${g.howtoLink}`} onClick={openHowTo} data-action={`${howto}-howto`}>
        <Icon name="help" size={16} />
        {howto === 'streamer' ? tw('title') : t('howto')}
      </button>
      {managed ? null : <HowToSheet kind={howto} open={sheet} onOpenChange={setSheet} />}
    </div>
  );
}

export function GiftFields() {
  const t = useTranslations('gift.form');
  const gift = usePassStore((st) => st.gift);
  const set = usePassStore((st) => st.setGift);
  return (
    <div className={g.fields} data-row="gift-fields">
      <TextField
        label={t('recipientLabel')}
        hint={t('recipientHint')}
        value={gift.recipientName}
        maxLength={GIFT_NAME_MAX}
        counter
        autoComplete="off"
        onChange={(e) => set({ recipientName: e.target.value })}
        data-field="gift-recipient"
      />
      <TextField
        label={t('signatureLabel')}
        hint={t('signatureHint')}
        value={gift.signature}
        maxLength={GIFT_SIGNATURE_MAX}
        counter
        autoComplete="name"
        onChange={(e) => set({ signature: e.target.value })}
        data-field="gift-signature"
      />
    </div>
  );
}
