/**
 * The wire view of stored chat rows (pure mapping, no I/O; SPEC-16 A16-02 moved it out of the SQL adapter file).
 */
import type { ChatAuthorWire, ChatMessageWire, ChatReactionId, ChatReactionsWire } from '@time2fest/contracts';
import { isBrief } from '../domain/chat/quiet';
import type { ChatMessageRow, ChatReactionCounts } from './ports';

/** The placeholder id / nick / flag of an erased author on the wire (no real value is kept). */
export const DELETED_AUTHOR = 'deleted';

/** Counts for a broadcast: no `mine` (per-viewer fields never ride a channel event, AC-18). */
export function broadcastReactions(counts: ChatReactionCounts | undefined): ChatReactionsWire {
  const out: ChatReactionsWire = {};
  if (counts === undefined) return out;
  for (const [id, c] of Object.entries(counts) as [ChatReactionId, { count: number; mine: boolean }][]) {
    if (c.count > 0) out[id] = { count: c.count };
  }
  return out;
}

/**
 * The wire view of a stored row. Without `viewerSubjectId` it is the broadcast view (no `isMine`, no `mine`);
 * with it, the viewer's fields are added (history with a session, [П-6]). A deleted row keeps only its frame:
 * `deleted: true`, no text and no reply excerpt (AC-17). `quietMark`: the quiet-mode mark of the moment (percent); with
 * it a scored row carries `brief`.
 */
export function messageWireOf(row: ChatMessageRow, counts?: ChatReactionCounts, viewerSubjectId?: string | null, quietMark?: number): ChatMessageWire {
  const viewer = viewerSubjectId ?? null;
  const out: ChatMessageWire = { id: row.id, room: row.room, kind: row.kind, createdAt: row.createdAt, moderation: row.moderation };
  if (row.authorId !== null && row.nick !== null) {
    const author: ChatAuthorWire = {
      id: row.authorId,
      nick: row.nick,
      flagCode: row.flagCode ?? '',
      badges: row.badges.filter((b): b is 'pass' | 'vip' | 'owner' => b === 'pass' || b === 'vip' || b === 'owner'),
    };
    if (viewer !== null) author.isMine = row.subjectId === viewer;
    if (row.authorDeleted) author.deleted = true;
    out.author = author;
  } else if (row.authorDeleted) {
    // An erased author (W32, AC-39): no id, nick, flag or badges are kept; the wire schema needs non-empty
    // strings, so the frame carries neutral placeholders and `deleted: true` (the site shows «видалений»).
    out.author = { id: DELETED_AUTHOR, nick: DELETED_AUTHOR, flagCode: DELETED_AUTHOR, badges: [], deleted: true };
    if (viewer !== null) out.author.isMine = false;
  }
  if (row.system !== null) out.system = row.system;
  if (row.lang !== null) out.lang = row.lang;
  if (row.deletedAt !== null) {
    out.deleted = true;
    return out;
  }
  const brief = isBrief(row.depth, quietMark);
  if (brief !== undefined) out.brief = brief;
  if (row.text !== null) out.text = row.text;
  if (row.replyTo !== null) out.replyTo = row.replyTo;
  if (counts !== undefined) {
    if (viewer === null) out.reactions = broadcastReactions(counts);
    else {
      const reactions: ChatReactionsWire = {};
      for (const [id, c] of Object.entries(counts) as [ChatReactionId, { count: number; mine: boolean }][]) {
        if (c.count > 0) reactions[id] = { count: c.count, mine: c.mine };
      }
      out.reactions = reactions;
    }
  }
  return out;
}

/** The quiet-mode mark for these rows; not read when no row has a score. A failed read = no `brief`, never an error. */
export async function quietMarkFor(rows: readonly ChatMessageRow[], read: (() => Promise<number>) | undefined): Promise<number | undefined> {
  if (read === undefined || !rows.some((r) => r.depth !== null && r.depth !== undefined)) return undefined;
  return read().catch(() => undefined);
}
