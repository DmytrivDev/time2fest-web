'use client';

/**
 * Передстартова збірка: «Оформити пас» відкриває ту саму картку оформлення, що на сторінці «Новорічний пас» (`PassBuy`:
 * вхід у картці, далі згоди й оплата на сторінці Creem) — вікном `O-PASS-BUY`, як на сайті свята: десктоп — прикріплена
 * бічна панель праворуч (пакет 3.1), телефон — шторка (пакет 3.3, рішення власника 2026-12-02). Модуль стоїть на місці
 * `@/components/pass/PassWindow` (`resolveAlias` у `next.config.ts`): без відтворювача ефіру в пакеті. «Що дає пас» /
 * «Детальніше» — сторінка паса мовою сторінки.
 */
import { createElement, useCallback, type MouseEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { PassBuy, usePassView } from '@/components/pass/PassBuy';
import { PassPerksCompact } from '@/components/pass/PassPerks';
import s from '@/components/pass/pass.module.css';
import { Icon } from '@/components/primitives/Icon';
import { useOverlay } from '@/components/shell/OverlayManager';
import { useSitePath } from '@/lib/auth/paths';
import { usePassStore } from '@/stores/pass';
import { trackPassCta } from '@/lib/analytics/passCta';

export const PASS_WINDOW_ID = 'O-PASS-BUY';
export const PASS_HREF = '/pass/';

/** Вміст вікна — як у вікна пасу сайту свята: коротко що дає пас і картка оформлення. */
function PassWindowContent({ onClose }: { onClose: () => void }) {
  const view = usePassView();
  const form = view === 'guest' || view === 'signed' || view === 'opening';
  return createElement(
    'div',
    { 'data-window': PASS_WINDOW_ID, 'data-view': view, className: s.window },
    form ? createElement(PassPerksCompact) : null,
    createElement(PassBuy, { variant: 'stream', onDone: onClose }),
  );
}

/** Вікно оформлення паса. */
export function useOpenPassWindow(): () => void {
  const t = useTranslations('pass.window');
  const overlay = useOverlay();
  return useCallback(() => {
    usePassStore.getState().startSelf();
    const close = () => overlay.close(PASS_WINDOW_ID);
    overlay.open({
      id: PASS_WINDOW_ID,
      kind: 'form',
      chrome: 'board',
      coral: true,
      title: createElement('span', { className: s.windowTitle }, createElement(Icon, { name: 'ticket', size: 20 }), t('title')),
      // Закрили після оплати — наступне відкриття почнеться з «Пас уже є», а не з успіху.
      onClose: () => {
        if (usePassStore.getState().phase === 'success') usePassStore.getState().reset();
      },
      content: createElement(PassWindowContent, { onClose: close }),
    });
  }, [overlay, t]);
}

/** «Що дає пас» / «Детальніше»: сторінка паса мовою сторінки. */
export function usePassDetails(): () => void {
  const router = useRouter();
  const path = useSitePath();
  return useCallback(() => {
    trackPassCta('pass_details', typeof document === 'undefined' ? null : document.activeElement);
    router.push(path('pass'));
  }, [router, path]);
}

/** «Оформити пас» звідусіль: вікно оформлення (посилання — без переходу за його адресою). */
export function useGetPass(): (e?: MouseEvent) => void {
  const open = useOpenPassWindow();
  return useCallback(
    (e?: MouseEvent) => {
      e?.preventDefault();
      trackPassCta('get_pass', (e?.currentTarget as Element | undefined) ?? (typeof document === 'undefined' ? null : document.activeElement), e?.nativeEvent);
      open();
    },
    [open],
  );
}
