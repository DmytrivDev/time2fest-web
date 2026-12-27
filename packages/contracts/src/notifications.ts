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

/** SPEC-21b: what has gone on air for a place of the schedule: its main celebration, a local TV channel, a webcam. */
export const NOTIF_STREAM_CLASSES = ['main', 'tv', 'webcam'] as const;
export type NotifStreamClass = (typeof NOTIF_STREAM_CLASSES)[number];
/** The switch of each class; all three stand under `live` and do nothing while it is off. */
export const NOTIF_STREAM_SWITCH = { main: 'streamMain', tv: 'streamTv', webcam: 'streamWebcam' } as const satisfies Record<NotifStreamClass, string>;
export type NotifStreamSwitch = (typeof NOTIF_STREAM_SWITCH)[NotifStreamClass];
export type NotifSwitch = NotifToggleKind | NotifStreamSwitch;
export const NOTIF_SWITCHES: readonly NotifSwitch[] = [...NOTIF_TOGGLE_KINDS, ...NOTIF_STREAM_CLASSES.map((c) => NOTIF_STREAM_SWITCH[c])];

/**
 * `?v=` of the list and settings requests. The guards of a site built before SPEC-21b refuse a whole answer over one
 * unknown field, so the new fields go only to a site that asks for them.
 */
export const NOTIF_WIRE_VERSION = '2';

/** A stream that has gone on air. `city` = a city outside the catalog; absent = the event's own. */
export interface NotifStream {
  class: NotifStreamClass;
  city?: { uk: string; en: string; es: string; fr: string };
}

export const PAY_CHANGES = ['paid', 'refund-started', 'refunded'] as const;
export type PayChange = (typeof PAY_CHANGES)[number];
export const PAY_REASONS = ['pass-owned', 'mismatch', 'merchant', 'dispute'] as const;
export type PayReason = (typeof PAY_REASONS)[number];
export const GOAL_WHATS = ['countries', 'zones'] as const;
export type GoalWhat = (typeof GOAL_WHATS)[number];
export const ACCOUNT_ACTIONS = ['setup'] as const;
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

export interface NotifParamsByKind {
  /** With `stream` = a stream is on air; without = the reminder 15 minutes before midnight. */
  live: { eventId: string; flagCode: string; midnight: number; stream?: NotifStream };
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
  kinds: Record<NotifSwitch, boolean>;
}

export interface NotifSettingsPatch {
  enabled?: boolean;
  kinds?: Partial<Record<NotifSwitch, boolean>>;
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
  // Webcams run round the clock, so their notifications wait for the person's own yes.
  kinds: { live: true, stamp: true, reply: true, goal: true, streak: true, streamMain: true, streamTv: true, streamWebcam: false },
};

/** Stored or received settings as this version knows them: a missing switch takes its default, an unknown one is dropped. */
export function notifSettingsFrom(raw: { enabled: boolean; kinds: Readonly<Record<string, boolean | undefined>> }): NotifSettings {
  const kinds = Object.fromEntries(NOTIF_SWITCHES.map((k) => [k, raw.kinds[k] ?? DEFAULT_NOTIF_SETTINGS.kinds[k]]));
  return { enabled: raw.enabled, kinds: kinds as Record<NotifSwitch, boolean> };
}

/** The list for a site built before SPEC-21b: a main stream reads as the old `live` item, TV and webcams stay out. */
export function notifsForOldSite(items: readonly Notif[]): Notif[] {
  return items.flatMap((n) => {
    if (n.kind !== 'live' || !n.params.stream) return [n];
    const { eventId, flagCode, midnight } = n.params;
    return n.params.stream.class === 'main' ? [{ ...n, params: { eventId, flagCode, midnight } }] : [];
  });
}

/** The settings for a site built before SPEC-21b: its five switches only. */
export function notifSettingsForOldSite(s: NotifSettings): { enabled: boolean; kinds: Record<NotifToggleKind, boolean> } {
  return { enabled: s.enabled, kinds: Object.fromEntries(NOTIF_TOGGLE_KINDS.map((k) => [k, s.kinds[k]])) as Record<NotifToggleKind, boolean> };
}

/** Newest first by the server's time; items of one moment keep the order they came in. */
export function newestFirst(items: readonly Notif[]): readonly Notif[] {
  return items.every((x, i) => i === 0 || items[i - 1]!.createdAt >= x.createdAt) ? items : [...items].sort((a, b) => b.createdAt - a.createdAt);
}

/** Apply an event to a list (pure: client cache and tests). */
export function applyNotifEvent(items: readonly Notif[], event: NotifEvent): readonly Notif[] {
  switch (event.type) {
    case 'snapshot':
      return newestFirst(event.items);
    case 'added':
      return items.some((x) => x.id === event.item.id) ? items : newestFirst([event.item, ...items]);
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
  return { enabled: patch.enabled ?? s.enabled, kinds: { ...s.kinds, ...patch.kinds } as Record<NotifSwitch, boolean> };
}
