/**
 * SPEC-19 notifications service (W7, P-4): the create path and the own-inbox operations.
 * `create`: pure `shouldCreate` (service kinds `pay`/`account` always; the other five need `enabled` and their toggle),
 * then a keyed insert; the event `added` goes out only when a row was really inserted, so a repeat of a key (or a
 * process that lost the race) publishes nothing. A suppressed item writes nothing: turning a kind on later does not
 * create it (AC-10). Metrics are log lines `{event:'metric'}` (NFR-11).
 */
import { applyNotifSettingsPatch, DEFAULT_NOTIF_SETTINGS, NOTIF_LIST_MAX } from '@time2fest/contracts';
import type { Notif, NotifReadTarget, NotifSettings, NotifSettingsPatch } from '@time2fest/contracts';
import { shouldCreate } from '../domain/notifications/settings';
import type { NewNotif, NotifClock, NotificationsStore, NotifLog, NotifPublisher } from './ports';

export interface NotificationsServiceDeps {
  store: NotificationsStore;
  publisher: NotifPublisher;
  clock: NotifClock;
  log: NotifLog;
}

/** `added` events of one `createMany` call published concurrently (Centrifugo HTTP API calls). */
const CREATE_MANY_PUBLISH_PARALLEL = 32;
/**
 * Rows per store call in `createMany` (= the store's rows per statement). Each chunk's `added` events go out as soon as
 * that chunk is stored, so a failing later chunk never leaves earlier stored rows without their realtime push (A19-03).
 */
const CREATE_MANY_CHUNK = 1_000;

export type CreateResult = { created: true } | { created: false; reason: 'suppressed' | 'duplicate' };

/** The wire item of a stored new notification (unread). */
export function toNotif(item: NewNotif): Notif {
  const { id, kind, params, href, createdAt, flag } = item;
  return { id, kind, params, href, createdAt, read: false, ...(flag !== undefined ? { flag } : {}) } as Notif;
}

export interface NotificationsService {
  create(subject: string, item: NewNotif): Promise<CreateResult>;
  /** Bulk create for the live job: settings are read per subject by the caller (`allowed`). */
  createMany(rows: readonly { subject: string; item: NewNotif }[]): Promise<number>;
  list(subject: string): Promise<Notif[]>;
  markRead(subject: string, target: NotifReadTarget): Promise<number>;
  getSettings(subject: string): Promise<NotifSettings>;
  patchSettings(subject: string, patch: NotifSettingsPatch): Promise<NotifSettings>;
}

export function createNotificationsService(deps: NotificationsServiceDeps): NotificationsService {
  const { store, publisher, clock, log } = deps;
  const metric = (name: string, fields: Record<string, unknown>) => {
    try {
      log.info({ event: 'metric', metric: name, ...fields });
    } catch {
      // A logger never throws.
    }
  };
  const settingsOf = async (subject: string): Promise<NotifSettings> => (await store.getSettings(subject)) ?? DEFAULT_NOTIF_SETTINGS;

  return {
    async create(subject, item) {
      if (!shouldCreate(await settingsOf(subject), item.kind, item.kind === 'live' ? item.params.stream?.class : undefined)) {
        metric('notif.suppressed', { kind: item.kind, reason: 'setting' });
        return { created: false, reason: 'suppressed' };
      }
      if (!(await store.insertIfAbsent(subject, item))) {
        metric('notif.suppressed', { kind: item.kind, reason: 'duplicate' });
        return { created: false, reason: 'duplicate' };
      }
      metric('notif.created', { kind: item.kind });
      await publisher.publish(subject, { type: 'added', item: toNotif(item) });
      return { created: true };
    },

    async createMany(rows) {
      let total = 0;
      for (let at = 0; at < rows.length; at += CREATE_MANY_CHUNK) {
        const part = rows.slice(at, at + CREATE_MANY_CHUNK);
        const inserted = await store.createMany(part);
        const byKey = new Map(part.map((r) => [`${r.subject}\u0000${r.item.id}`, r.item]));
        const created = inserted.flatMap((row) => {
          const item = byKey.get(`${row.subject}\u0000${row.id}`);
          return item === undefined ? [] : [{ subject: row.subject, item }];
        });
        // One metric line per kind and chunk (`count`), and the `added` events a few at a time: the live job hands
        // pages of 1 000 here, and one-by-one publishes dominated its NFR-4 budget (PA6 measure).
        const perKind = new Map<string, number>();
        for (const c of created) perKind.set(c.item.kind, (perKind.get(c.item.kind) ?? 0) + 1);
        for (const [kind, count] of perKind) metric('notif.created', { kind, count });
        for (let i = 0; i < created.length; i += CREATE_MANY_PUBLISH_PARALLEL) {
          await Promise.all(created.slice(i, i + CREATE_MANY_PUBLISH_PARALLEL).map((c) => publisher.publish(c.subject, { type: 'added', item: toNotif(c.item) })));
        }
        total += inserted.length;
      }
      return total;
    },

    list: (subject) => store.list(subject, NOTIF_LIST_MAX),

    async markRead(subject, target) {
      const changed = await store.markRead(subject, target, clock.now());
      if (changed.length > 0) await publisher.publish(subject, { type: 'read', target: target === 'all' ? 'all' : { ids: changed } });
      return changed.length;
    },

    getSettings: settingsOf,

    async patchSettings(subject, patch) {
      const next = applyNotifSettingsPatch(await settingsOf(subject), patch);
      await store.putSettings(subject, next, clock.now());
      await publisher.publish(subject, { type: 'settings', settings: next });
      return next;
    },
  };
}
