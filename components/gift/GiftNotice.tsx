'use client';

/**
 * Після оплати подарунка на телефоні (SPEC-26 [Г12]): бічної панелі немає — над пасом стоїть плашка «Подарунок готовий»
 * з посиланням і PDF для кожного готового подарунка покупця, доки її не сховають («Сховати» — `localStorage`).
 * Десктоп (картка оформлення — права колонка, ≥ 1024) плашки не має: там «Подарунок готовий» показує сама картка.
 * Сертифікат з листа (`/pass/?gift=<id>`) відкриває цей подарунок: на десктопі — у картці, на телефоні — плашкою.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useHydrated } from '@/components/auth/session';
import { hideGiftNotice, isGiftNoticeHidden, GIFT_NOTICE_KEY } from '@/lib/gift/storage';
import { safeGet, safeSet } from '@/lib/storage/safe';
import { usePassStore } from '@/stores/pass';
import { GiftNoticeCard, takeGiftParam } from './GiftReady';
import { useGifts } from './useGifts';

/** Картка оформлення стоїть праворуч колонкою (сторінка паса, ≥ 1024). */
export const PASS_COLUMN_QUERY = '(min-width: 1024px)';
function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function')
    return () => undefined;
  const mq = window.matchMedia(PASS_COLUMN_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
const get = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(PASS_COLUMN_QUERY).matches
    : false;
export function usePassColumn(): boolean {
  return useSyncExternalStore(subscribe, get, () => false);
}

function unhide(id: string): void {
  try {
    const list = JSON.parse(safeGet('local', GIFT_NOTICE_KEY) ?? '[]') as unknown;
    if (Array.isArray(list))
      safeSet('local', GIFT_NOTICE_KEY, JSON.stringify(list.filter((x) => x !== id)));
  } catch {
    // пошкоджене сховище — нічого
  }
}

export function GiftNotices() {
  const hydrated = useHydrated();
  const column = usePassColumn();
  const { gifts } = useGifts();
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = takeGiftParam();
    if (!id) return;
    unhide(id);
    usePassStore.setState({ phase: 'giftReady', giftId: id, mode: 'gift' });
  }, []);
  // Щойно подарунок готовий (оплата в цьому вікні чи посилання з листа), телефон показує плашку: людина могла лишитися
  // внизу біля картки, де нічого не змінилось, і заплатити вдруге.
  const readyId = usePassStore((st) => (st.phase === 'giftReady' ? st.giftId : undefined));
  const readyShown = gifts.some((x) => x.id === readyId && x.status === 'ready' && !!x.link);
  useEffect(() => {
    if (!readyId || !readyShown || column) return;
    document.querySelector('[data-block="gift-notices"]')?.scrollIntoView({ block: 'start' });
  }, [readyId, readyShown, column]);
  if (!hydrated || column) return null;
  const shown = gifts.filter((x) => x.status === 'ready' && x.link && !isGiftNoticeHidden(x.id));
  if (!shown.length) return null;
  return (
    <div data-block="gift-notices" style={{ scrollMarginTop: '5rem' }}>
      {shown.map((gift) => (
        <GiftNoticeCard
          key={gift.id}
          gift={gift}
          onHide={() => {
            hideGiftNotice(gift.id);
            if (usePassStore.getState().giftId === gift.id) usePassStore.getState().reset();
            setTick((n) => n + 1);
          }}
        />
      ))}
    </div>
  );
}
