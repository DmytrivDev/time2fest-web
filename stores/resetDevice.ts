/**
 * «Скинути стан гостя» (машина часу, `window.__t2f.resetGuest`) — увесь стан сайту на пристрої, як у новому браузері
 * (правка власника 2026-11-10: раніше скидався лише `t2f:guest:v1`, а вхід і пас акаунта лишались, і пас повертався
 * з наступним входом). Скидає: гостя (пас на пристрої, графік, штампи, кімнату, нік, згоду cookies), вхід і імітований
 * сервер акаунтів (`t2f:auth:v1`: акаунти, паси, лист, пас у подарунок до тосту), незавершені оплати пасу й тосту,
 * свої тости,
 * налаштування кабінету, чату, сповіщення, режим вечірки. Машину часу й перемикачі тестової панелі не чіпає.
 */
import { resetGuest } from '@/stores/guest';
import { useAccountStore } from '@/stores/account';
import { useChatPrefs } from '@/stores/chatPrefs';
import { NOTIF_TOGGLE_KINDS, useNotifStore } from '@/stores/notifications';
import { usePassStore } from '@/stores/pass';
import { useToastStore } from '@/stores/toast';
import { useTvPrefs } from '@/stores/tv';
import { API_MODE } from '@/lib/api/mode';
import { getService } from '@/lib/api/services';
import { resetStampClaims } from '@/lib/api/hooks/passport';

/** Префікс ключів сайту в `localStorage`. */
const PREFIX = 't2f:';

export function resetDeviceState(): void {
  // «Сервер» імітації (незавершені оплати, акаунти й паси) — через сервіси, без імпорту імітації (запобіжник збірки).
  if (API_MODE === 'sim') {
    getService('checkout').dev?.reset();
    getService('auth').devReset?.();
  }
  usePassStore.getState().reset();
  useToastStore.getState().reset();
  useToastStore.setState({ said: [] });
  useAccountStore.getState().reset();
  useChatPrefs.getState().reset();
  useNotifStore.setState({ items: [], seen: [], enabled: true, kinds: Object.fromEntries(NOTIF_TOGGLE_KINDS.map((k) => [k, true])) as Record<(typeof NOTIF_TOGGLE_KINDS)[number], boolean> });
  useTvPrefs.setState({ show: 'all', welcomed: false });
  resetGuest();
  // Штампи, що чекали підтвердження сервера, належали попередньому гостю.
  resetStampClaims();
  // Сховища вище щойно записали типові значення — прибираємо й їх: після перезавантаження сайт як уперше.
  try {
    for (const key of Object.keys(window.localStorage)) if (key.startsWith(PREFIX)) window.localStorage.removeItem(key);
  } catch {
    /* сховище недоступне — у пам’яті вже скинуто */
  }
}
