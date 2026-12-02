'use client';

/**
 * Формат часу 12/24 год на передстартовому сайті (кабінет → «Налаштування» → «Формат часу»). Пристрій пам’ятає вибір у
 * сторі кабінету (`stores/account`, localStorage) — тож він діє на кожній сторінці й після перезавантаження ще до
 * відповіді сервера; для того, хто увійшов, головне — `settings.hour12` профілю на сервері (`/api/me/profile`): щойно
 * профіль прийшов чи змінився, стор пристрою бере його значення (інший пристрій, інша вкладка).
 */
import { useEffect } from 'react';
import { useProfile, useSession } from '@/lib/api/hooks/auth';
import { DEFAULT_ACCOUNT, useAccountStore } from '@/stores/account';

/** Чинний формат: до гідратації — типовий (24 год, як у статичному HTML), далі — вибір людини. */
export function useHour12(hydrated: boolean): boolean {
  const local = useAccountStore((st) => st.hour12);
  const signedIn = (useSession().session?.user ?? null) !== null;
  const server = useProfile()?.settings.hour12;
  useEffect(() => {
    if (!signedIn || server === undefined) return;
    if (useAccountStore.getState().hour12 !== server) useAccountStore.getState().set('hour12', server);
  }, [signedIn, server]);
  return hydrated ? local : DEFAULT_ACCOUNT.hour12;
}
