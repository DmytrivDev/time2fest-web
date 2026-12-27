/**
 * Контракт домену «Сповіщення» (`docs/backend/frontend-seam.md`, розділ «notifications»). Перенесено першим — зразок
 * для інших доменів: компоненти → `lib/api/hooks/notifications` → цей інтерфейс → адаптер `sim` чи `http`.
 *
 * Хто створює сповіщення: сервер (штамп видано, відповідь у чаті, трансляція з графіка почалась, досягнення паспорта).
 * У `sim` це робить `lib/api/sim/NotificationsGenerator` у браузері. Налаштування сервер теж враховує сам: вимкнений
 * тип не створюється (і не йде поштою чи push).
 */
import type { ApiResult, Unsubscribe } from '../result';
import type { Notif, NotifEvent, NotifReadTarget, NotifSettings, NotifSettingsPatch } from '@time2fest/contracts';

// One copy of the wire vocabulary: `packages/contracts/src/notifications.ts` (SPEC-19). Reducers stay pure and shared.
export {
  ACCOUNT_ACTIONS,
  DEFAULT_NOTIF_SETTINGS,
  GOAL_WHATS,
  NOTIF_KINDS,
  NOTIF_LIST_MAX,
  NOTIF_STREAM_CLASSES,
  NOTIF_STREAM_SWITCH,
  NOTIF_SWITCHES,
  NOTIF_TOGGLE_KINDS,
  PAY_CHANGES,
  PAY_REASONS,
  applyNotifEvent,
  applyNotifSettingsPatch,
  newestFirst,
  notifSettingsFrom,
} from '@time2fest/contracts';
export type {
  Notif,
  NotifEvent,
  NotifKind,
  NotifParams,
  NotifParamsByKind,
  NotifReadBody,
  NotifReadTarget,
  NotifSettings,
  NotifSettingsPatch,
  NotifStream,
  NotifStreamClass,
  NotifSwitch,
  NotifToggleKind,
} from '@time2fest/contracts';

/** `Omit` that keeps the per-kind `params` union intact. */
export type NotifWithout<K extends PropertyKey> = Notif extends infer N ? (N extends unknown ? Omit<N, K> : never) : never;

export interface NotificationsService {
  /** Список, нові зверху (останні 60). `GET /api/me/notifications`. */
  list(): Promise<ApiResult<readonly Notif[]>>;
  /** Realtime: нові, прочитані на іншому пристрої, зміна налаштувань. */
  subscribe(onEvent: (event: NotifEvent) => void): Unsubscribe;
  /** Позначити прочитаними. `POST /api/me/notifications/read` `{ ids } | { all: true }`. */
  markRead(target: NotifReadTarget): Promise<ApiResult<void>>;
  /** `GET /api/me/notification-settings`. */
  getSettings(): Promise<ApiResult<NotifSettings>>;
  /** `PATCH /api/me/notification-settings` — повертає збережене. */
  updateSettings(patch: NotifSettingsPatch): Promise<ApiResult<NotifSettings>>;
}
