/**
 * Notifications wire vocabulary (SPEC-19). Types, constants and pure reducers only: zod-free, re-exported from `index.ts`.
 * The service interface stays in `lib/api/contracts/notifications.ts`; schemas are in `notifications.schemas.ts`.
 * The server sends data (ids, codes, numbers, reasons), the site builds the texts (spec [А2]); only `reply` carries user text.
 */

/** All kinds. `pay` and `account` are service kinds: always on, not in settings, never mailed (spec [А1]). */
export const NOTIF_KINDS = ['live', 'stamp', 'reply', 'goal', 'streak', 'pay', 'account'] as const;
export type NotifKind = (typeof NOTIF_KINDS)[number];

/** Kinds the person can switch in settings. */
export const NOTIF_TOGGLE_KINDS = ['live', 'stamp', 'reply', 'goal', 'streak'] as const;
export type NotifToggleKind = (typeof NOTIF_TOGGLE_KINDS)[number];

export const PAY_CHANGES = ['paid', 'refund-started', 'refunded'] as const;
export type PayChange = (typeof PAY_CHANGES)[number];
export const PAY_REASONS = ['pass-owned', 'mismatch', 'account-deleted', 'merchant', 'dispute'] as const;
export type PayReason = (typeof PAY_REASONS)[number];
export const GOAL_WHATS = ['countries', 'zones'] as const;
export type GoalWhat = (typeof GOAL_WHATS)[number];
export const ACCOUNT_ACTIONS = ['setup'] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

export interface NotifParamsByKind {
  live: { eventId: string; flagCode: string; midnight: number };
  stamp: { eventId: string; flagCode: string };
  reply: { messageId: string; nick: string; text: string };
  goal: { count: number; what: GoalWhat };
  streak: { count: number };
  pay: { change: PayChange; reason?: PayReason; orderId: string };
  account: { action: AccountAction };
}
export type NotifParams = NotifParamsByKind[NotifKind];

interface NotifBase {
  /** Stable key with the season (`stamp:<season>:<eventId>` ...): one item per event, the server dedups by it. */
  id: string;
  createdAt: number;
  read: boolean;
  /** Where the action leads (site path). */
  href: string;
  /** Flag on the badge (ISO). */
  flag?: string;
}

export type Notif = { [K in NotifKind]: NotifBase & { kind: K; params: NotifParamsByKind[K] } }[NotifKind];

export interface NotifSettings {
  /** "All notifications". */
  enabled: boolean;
  kinds: Record<NotifToggleKind, boolean>;
}

export interface NotifSettingsPatch {
  enabled?: boolean;
  kinds?: Partial<Record<NotifToggleKind, boolean>>;
}

export type NotifReadTarget = { ids: readonly string[] } | 'all';

/**
 * Realtime events (http: personal channel `notif:user#<subject>`; sim: store subscription).
 * `snapshot` is the full list (after a reconnect without history).
 */
export type NotifEvent =
  | { type: 'added'; item: Notif }
  | { type: 'read'; target: NotifReadTarget }
  | { type: 'snapshot'; items: readonly Notif[] }
  | { type: 'settings'; settings: NotifSettings };

/** Body of `POST /api/me/notifications/read`. */
export type NotifReadBody = { ids: string[] } | { all: true };

export const NOTIF_LIST_MAX = 60;

export const DEFAULT_NOTIF_SETTINGS: NotifSettings = {
  enabled: true,
  kinds: Object.fromEntries(NOTIF_TOGGLE_KINDS.map((k) => [k, true])) as Record<NotifToggleKind, boolean>,
};

/** Apply an event to a list (pure: client cache and tests). */
export function applyNotifEvent(items: readonly Notif[], event: NotifEvent): readonly Notif[] {
  switch (event.type) {
    case 'snapshot':
      return event.items;
    case 'added':
      return items.some((x) => x.id === event.item.id) ? items : [event.item, ...items];
    case 'read': {
      const target = event.target;
      if (target === 'all') return items.map((x) => (x.read ? x : { ...x, read: true }));
      const ids = new Set(target.ids);
      return items.map((x) => (ids.has(x.id) && !x.read ? { ...x, read: true } : x));
    }
    default:
      return items;
  }
}

/** Apply a settings change (optimistic, as the server will do). */
export function applyNotifSettingsPatch(s: NotifSettings, patch: NotifSettingsPatch): NotifSettings {
  return { enabled: patch.enabled ?? s.enabled, kinds: { ...s.kinds, ...patch.kinds } as Record<NotifToggleKind, boolean> };
}
