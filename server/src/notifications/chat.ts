/**
 * SPEC-19 W48 — the `reply` item from `chat.reply` (AC-55, EC-15, NFR-10), application ring. The event is published only
 * for a visible reply (a held one only on release), so a held message gives no item until it is released.
 * The person answered (`toSubject`) needs an active pass of the first open season; the `reply` toggle is the service's
 * settings gate. The item is `reply:<season>:<messageId>` with `params {messageId, nick, text}` (text cut to 90); the text
 * is read from the stored message (the event carries none) and never logged. A message gone or hidden since → nothing.
 * The store keeps only the message id of a reply row and resolves nick/text when the list is read (S19-22), so a reply
 * later removed by moderation, deleted, or written by an erased account disappears from the list with its text.
 */
import { firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import { notifKeys } from '../domain/notifications/keys';
import { CHAT_REPLY_TOPIC, type ChatReplyPayload } from '../chat/events';
import type { EventSubscriber, InternalEvent } from '../events/ports';
import type { RightsQuery } from '../rights/ports';
import { NOTIF_RETRY_DELAYS_MS, retryNotif } from './passport';
import { PASS_HOLDERS_CTE } from './live';
import type { NewNotif } from './ports';
import type { NotificationsService } from './service';

export const REPLY_TEXT_MAX = 90;

export interface ReplyNotifDeps {
  service: Pick<NotificationsService, 'create'>;
  db(): Promise<RightsQuery>;
  season(): SeasonCtx;
  /** Where the reply leads: the room's page (`world` → home, a country room → its country page). */
  hrefOf(room: string): Promise<string>;
  now(): number;
  log: { warn(fields: Record<string, unknown>): void };
  retryDelaysMs?: readonly number[];
}

/** At most 90 UTF-16 units, never ending inside a surrogate pair. */
export function replyText(text: string): string {
  const cut = text.slice(0, REPLY_TEXT_MAX);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function replyOf(payload: unknown): ChatReplyPayload | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  const ok = (k: string) => typeof p[k] === 'string' && p[k] !== '';
  return ok('toSubject') && ok('fromSubject') && ok('messageId') && ok('replyToId') && ok('room') ? (p as unknown as ChatReplyPayload) : null;
}

export async function deliverReply(deps: ReplyNotifDeps, p: ChatReplyPayload): Promise<void> {
  const q = await deps.db();
  const now = deps.now();
  const season = firstOpenSeason(now, deps.season());
  const pass = await q.query(`${PASS_HOLDERS_CTE} SELECT 1 FROM holders WHERE subject = $1 LIMIT 1`, [p.toSubject, season]);
  if (pass.rows.length === 0) return;
  const msg = await q.query<{ nick: string | null; text: string | null }>(
    `SELECT nick, text FROM chat_messages WHERE id = $1 AND moderation = 'ok' AND deleted_at IS NULL AND author_deleted = false`,
    [p.messageId],
  );
  const row = msg.rows[0];
  if (row === undefined || !row.nick || row.text === null) return;
  const item: NewNotif = {
    id: notifKeys.reply(season, p.messageId),
    kind: 'reply',
    season,
    params: { messageId: p.messageId, nick: row.nick.slice(0, 64), text: replyText(row.text) },
    href: await deps.hrefOf(p.room),
    createdAt: now,
  };
  await deps.service.create(p.toSubject, item);
}

export function createReplyNotifSubscriber(depsOf: () => Promise<ReplyNotifDeps>): EventSubscriber {
  return {
    key: 'notif-reply',
    topic: CHAT_REPLY_TOPIC,
    async handle(event: InternalEvent) {
      const p = replyOf(event.payload);
      if (p === null) return;
      let deps: ReplyNotifDeps | undefined;
      await retryNotif(
        async () => {
          deps = await depsOf();
          await deliverReply(deps, p);
        },
        () => deps?.retryDelaysMs ?? NOTIF_RETRY_DELAYS_MS,
        (f) => {
          try {
            deps?.log.warn(f);
          } catch {
            // A logger never throws.
          }
        },
        'notif-reply',
      );
    },
  };
}
