/**
 * Owner announcements (SPEC-15 W28, [П-9], [А11]; AC-35, AC-36, NFR-6). An announcement is a system message
 * `announcement {text}` in World only (never a country room), with id `ann:<uuid>`, no author and no flag, published
 * through the system-message interface (so it reaches subscribers by the batched publisher, ≤3 s). The text is
 * 1…500 characters, stored and published as plain text exactly as given (no markup, no link check, no autolinks: the
 * site renders it as text). Removing marks it deleted and publishes `deleted`. Only announcement ids are accepted.
 * The owner check and the audit journal are the caller's (`admin/chatEndpoints.ts`).
 */
import type { RightsQuery } from '../rights/ports';
import type { ChatMessageStore } from './store';
import type { ChatSystem } from './system';

export const ANNOUNCEMENT_ROOM = 'world';
export const ANNOUNCEMENT_PREFIX = 'ann:';
/** How many recent announcements the owner's slice lists. */
export const ANNOUNCEMENT_LIST_LIMIT = 20;

export interface AnnouncementView {
  id: string;
  text: string;
  createdAt: number;
  deletedAt: number | null;
}

export interface AnnouncementDeps {
  system: Pick<ChatSystem, 'publishSystem' | 'removeSystem'>;
  db: () => Promise<RightsQuery>;
  messages: Pick<ChatMessageStore, 'systemRows'>;
  now(): number;
  newId(): string;
}

export interface ChatAnnouncements {
  /**
   * Publishes into World; `null` when the text is blank (whitespace only). `audit` (the caller's journal row) runs
   * BEFORE the store with the final id and time (S15-07): if it throws, nothing is published (the owner's retry posts
   * exactly one announcement); a publish that fails after it leaves only an audit row of the attempt, never a live
   * announcement without one.
   */
  publish(text: string, audit?: (a: AnnouncementView) => Promise<void>): Promise<AnnouncementView | null>;
  /** Marks an announcement deleted and publishes `deleted`; false when unknown, not an announcement or already removed. */
  remove(id: string): Promise<boolean>;
  /** The most recent announcements, newest first (removed ones included, with `deletedAt`). */
  list(): Promise<AnnouncementView[]>;
}

export const isAnnouncementId = (id: string): boolean => id.startsWith(ANNOUNCEMENT_PREFIX) && id.length > ANNOUNCEMENT_PREFIX.length && id.length <= 64;

export function createChatAnnouncements(deps: AnnouncementDeps): ChatAnnouncements {
  return {
    async publish(text, audit) {
      if (text.trim().length === 0) return null;
      const id = `${ANNOUNCEMENT_PREFIX}${deps.newId()}`;
      const createdAt = deps.now();
      const view: AnnouncementView = { id, text, createdAt, deletedAt: null };
      if (audit !== undefined) await audit(view);
      await deps.system.publishSystem({ room: ANNOUNCEMENT_ROOM, kind: 'announcement', payload: { text }, id, createdAt });
      return view;
    },

    async remove(id) {
      if (!isAnnouncementId(id)) return false;
      return deps.system.removeSystem(id, deps.now());
    },

    async list() {
      const rows = await deps.messages.systemRows(await deps.db(), ANNOUNCEMENT_ROOM, 'announcement', ANNOUNCEMENT_LIST_LIMIT);
      return rows.map((r) => ({ id: r.id, text: r.system?.kind === 'announcement' ? r.system.text : '', createdAt: r.createdAt, deletedAt: r.deletedAt }));
    },
  };
}
