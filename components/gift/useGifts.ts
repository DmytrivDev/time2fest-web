'use client';

/**
 * Подарунки покупця (SPEC-26): список з посиланнями для друга (`checkout.gifts()`), перечитується після кожної події
 * замовлення (оплату підтвердили, гроші повернули) і після входу. Без акаунта — порожньо.
 */
import { useCallback, useEffect, useState } from 'react';
import { getService } from '@/lib/api/services';
import type { Gift } from '@/lib/api/contracts/checkout';
import { useOrderUpdates } from '@/lib/api/hooks/checkout';
import { useSession } from '@/lib/api/hooks/auth';

export interface GiftsState {
  gifts: readonly Gift[];
  loaded: boolean;
  refresh(): void;
}

export function useGifts(): GiftsState {
  const userId = useSession().session?.user?.email ?? null;
  const [data, setData] = useState<{ user: string; gifts: readonly Gift[] } | null>(null);
  const [round, setRound] = useState(0);
  const refresh = useCallback(() => setRound((r) => r + 1), []);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    void getService('checkout')
      .gifts()
      .then((res) => {
        if (live)
          setData((prev) => ({
            user: userId,
            gifts: res.ok ? res.value : prev?.user === userId ? prev.gifts : [],
          }));
      });
    return () => {
      live = false;
    };
  }, [userId, round]);
  useOrderUpdates((o) => {
    if (o.gift) refresh();
  });
  // Без акаунта подарунків немає; список іншого акаунта (після виходу й входу) не показуємо.
  if (!userId) return { gifts: [], loaded: true, refresh };
  const mine = data?.user === userId ? data : null;
  return { gifts: mine?.gifts ?? [], loaded: mine !== null, refresh };
}
