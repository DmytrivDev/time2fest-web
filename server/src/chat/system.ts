/**
 * The system-message interface of the chat (SPEC-15 [П-7]; AC-32, AC-51, [А8]). The only way other capabilities put
 * a system message into a room: `publishSystem` with one of the six allowed kinds and a deterministic id, and
 * `removeSystem`. `poll-open`, `toast` and `toast-midnight` (and any unknown kind) are refused with
 * `SystemKindRefused` and the `chat/system-skipped` alarm (no toasts this season, В1). The insert is
 * `ON CONFLICT (id) DO NOTHING`, and only the call that inserted publishes, so a retry with the same id adds no
 * message (AC-34, AC-37). System messages ignore the chat switch ([А8], EC-16). Never logs payload text (NFR-7).
 */
import { CHAT_SYSTEM_KINDS_ALLOWED, type ChatSystemWire } from '@time2fest/contracts';
import { chatSystemSchema } from '@time2fest/contracts/schemas';
import type { Alarm } from '../ports';
import type { RightsQuery } from '../rights/ports';
import type { ChatMessageRow, MessageStore } from './ports';
import { channelOfRoom, type ChatPublisher } from './publisher';

/** Message ids are 1..64 characters on the wire. */
const ID_MAX = 64;

export class SystemKindRefused extends Error {
  readonly kind: string;
  constructor(kind: string) {
    super(`chat: system kind refused: ${kind}`);
    this.name = 'SystemKindRefused';
    this.kind = kind;
  }
}

export interface PublishSystemInput {
  room: string;
  kind: string;
  /** The kind's fields without `kind` (validated by the contract schema). */
  payload: Record<string, unknown>;
  /** Deterministic id (`met:…`, `tp:…`, `gc:…`, `ann:…`). */
  id: string;
  createdAt: number;
}

export interface ChatSystemDeps {
  db: () => Promise<RightsQuery>;
  messages: Pick<MessageStore, 'insert'>;
  publisher: Pick<ChatPublisher, 'publishMessages' | 'publishDeleted'>;
  alarm: Alarm;
}

export interface ChatSystem {
  /** Inserts (idempotent by id) and publishes only when this call inserted. Throws on a refused kind or bad input. */
  publishSystem(input: PublishSystemInput): Promise<{ created: boolean; row: ChatMessageRow }>;
  /** Marks a system message deleted at `at` and publishes `deleted`; false when missing or already deleted. */
  removeSystem(id: string, at: number): Promise<boolean>;
}

const ALLOWED: ReadonlySet<string> = new Set(CHAT_SYSTEM_KINDS_ALLOWED);

export function createChatSystem(deps: ChatSystemDeps): ChatSystem {
  function refuse(kind: string, room: string): never {
    deps.alarm.raise({ level: 'log', source: 'chat', code: 'chat/system-skipped', details: { kind, room } });
    throw new SystemKindRefused(kind);
  }

  return {
    async publishSystem(input) {
      if (!ALLOWED.has(input.kind)) refuse(input.kind, input.room);
      if (channelOfRoom(input.room) === null) {
        deps.alarm.raise({ level: 'log', source: 'chat', code: 'chat/system-skipped', details: { kind: input.kind, room: 'invalid' } });
        throw new Error('chat: system message room is invalid');
      }
      if (input.id.length === 0 || input.id.length > ID_MAX) throw new Error('chat: system message id must be 1..64 characters');
      const system = chatSystemSchema.parse({ ...input.payload, kind: input.kind }) as ChatSystemWire;
      const db = await deps.db();
      const { row, created } = await deps.messages.insert(db, {
        id: input.id,
        room: input.room,
        kind: 'system',
        createdAt: input.createdAt,
        subjectId: null,
        authorId: null,
        nick: null,
        flagCode: null,
        badges: [],
        lang: null,
        text: null,
        replyTo: null,
        replyToSubject: null,
        system,
        moderation: 'ok',
      });
      if (created) await deps.publisher.publishMessages(input.room, [row]);
      return { created, row };
    },

    async removeSystem(id, at) {
      const db = await deps.db();
      const res = await db.query<{ room: string }>(
        `UPDATE chat_messages SET deleted_at = $2 WHERE id = $1 AND kind = 'system' AND deleted_at IS NULL RETURNING room`,
        [id, at],
      );
      const room = res.rows[0]?.room;
      if (room === undefined) return false;
      await deps.publisher.publishDeleted(room, id);
      return true;
    },
  };
}
