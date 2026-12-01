/**
 * Передстартова збірка: тестової панелі немає. Модуль стоїть на місці `@/stores/testControls` (`resolveAlias` у
 * `next.config.ts`): вхід (`useAuthFlow`) читає перемикачі в їхньому типовому стані, а демо-сповіщення й читання машини
 * часу (`lib/notifications/demo`) у пакет не йдуть. Перемикачі нічого не змінюють.
 */
import { create } from 'zustand';
import type { TestControlsState } from '@/stores/testControls';

export type { TestControlsState };

const noop = () => undefined;

export const useTestControls = create<TestControlsState>()(() => ({
  payResult: 'success',
  chatAvailable: true,
  offlineSimulated: false,
  slowForcedSec: 0,
  emptyCountry: false,
  authUnavailable: false,
  googleCancelled: false,
  googleRedirect: false,
  notifications: 0,
  setPayResult: noop,
  setChatAvailable: noop,
  setOfflineSimulated: noop,
  setSlowForcedSec: noop,
  setEmptyCountry: noop,
  setAuthUnavailable: noop,
  setGoogleCancelled: noop,
  setGoogleRedirect: noop,
  setNotifications: noop,
}));
