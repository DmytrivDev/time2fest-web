/**
 * Zod-free, import-free guards for the chat wire (SPEC-15). Same rules as `chat.schemas.ts`
 * (the contracts test proves they agree). Return types are structural twins of `chat.ts`.
 */
type Rec = Record<string, unknown>;

const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isMs = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isStr = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const optBool = (x: unknown) => x === undefined || typeof x === 'boolean';

const REACTIONS = [
  'clap', 'heart', 'glasses', 'fireworks', 'laugh', 'hug', 'party', 'champagne', 'sparkles', 'pray', 'loveeyes', 'fire', 'applause',
  'starstruck', 'smile', 'sad', 'tree', 'thumbs', 'raised', 'dancer', 'dancing', 'gift', 'star', 'earth', 'yellowheart',
];
const GENDERS = ['m', 'f', 'n', 'pl'];
const MESSAGE_KEYS = ['id', 'room', 'kind', 'createdAt', 'author', 'text', 'replyTo', 'reactions', 'system', 'moderation', 'deleted', 'lang', 'brief'];
const AUTHOR_KEYS = ['id', 'nick', 'flagCode', 'badges', 'isMine', 'deleted'];

function isAuthor(x: unknown): boolean {
  return (
    isRec(x) &&
    onlyKeys(x, AUTHOR_KEYS) &&
    isStr(x.id, 1, 64) &&
    isStr(x.nick, 1, 64) &&
    isStr(x.flagCode, 1, 16) &&
    Array.isArray(x.badges) &&
    x.badges.length <= 4 &&
    x.badges.every((b) => b === 'pass' || b === 'vip' || b === 'owner') &&
    optBool(x.isMine) &&
    (x.deleted === undefined || x.deleted === true)
  );
}

function isReactions(x: unknown): boolean {
  if (!isRec(x)) return false;
  return Object.entries(x).every(
    ([k, v]) => REACTIONS.includes(k) && isRec(v) && onlyKeys(v, ['count', 'mine']) && isMs(v.count) && optBool(v.mine),
  );
}

function isSystem(x: unknown): boolean {
  if (!isRec(x)) return false;
  switch (x.kind) {
    case 'country-midnight':
      return (
        onlyKeys(x, ['kind', 'countries', 'eventIds']) &&
        Array.isArray(x.countries) &&
        x.countries.length <= 256 &&
        x.countries.every(
          (c) => isRec(c) && onlyKeys(c, ['iso', 'gender']) && isStr(c.iso, 1, 16) && (c.gender === null || GENDERS.includes(c.gender as string)),
        ) &&
        Array.isArray(x.eventIds) &&
        x.eventIds.length <= 256 &&
        x.eventIds.every((e) => isStr(e, 1, 128))
      );
    case 'greetings-counter':
      return (
        onlyKeys(x, ['kind', 'count', 'flagCodes', 'eventId']) &&
        isMs(x.count) &&
        Array.isArray(x.flagCodes) &&
        x.flagCodes.length <= 5 &&
        x.flagCodes.every((f) => isStr(f, 1, 16)) &&
        isStr(x.eventId, 1, 128)
      );
    case 'slow-mode':
      return onlyKeys(x, ['kind', 'seconds']) && isMs(x.seconds);
    case 'rating-leader':
      return (
        onlyKeys(x, ['kind', 'eventId', 'city', 'flagCode', 'score']) &&
        isStr(x.eventId, 1, 128) &&
        isStr(x.city, 1, 128) &&
        isStr(x.flagCode, 1, 16) &&
        typeof x.score === 'number' &&
        x.score >= 0
      );
    case 'announcement':
      return onlyKeys(x, ['kind', 'text']) && isStr(x.text, 1, 500);
    case 'time-pending':
      return onlyKeys(x, ['kind', 'eventId']) && isStr(x.eventId, 1, 128);
    default:
      return false;
  }
}

export interface ChatMessageLike {
  id: string;
  room: string;
  kind: 'regular' | 'system';
  createdAt: number;
  moderation: 'ok' | 'hidden' | 'held';
  author?: unknown;
  text?: string;
  replyTo?: { id: string; nick: string; excerpt: string };
  reactions?: unknown;
  system?: unknown;
  deleted?: boolean;
  lang?: string;
  brief?: boolean;
}

export function isChatMessage(x: unknown): x is ChatMessageLike {
  if (!isRec(x) || !onlyKeys(x, MESSAGE_KEYS)) return false;
  if (!isStr(x.id, 1, 64) || !isStr(x.room, 1, 64) || !isMs(x.createdAt)) return false;
  if (x.kind !== 'regular' && x.kind !== 'system') return false;
  if (x.moderation !== 'ok' && x.moderation !== 'hidden' && x.moderation !== 'held') return false;
  if (x.author !== undefined && !isAuthor(x.author)) return false;
  if (x.text !== undefined && typeof x.text !== 'string') return false;
  if (x.replyTo !== undefined) {
    const r = x.replyTo;
    if (!isRec(r) || !onlyKeys(r, ['id', 'nick', 'excerpt']) || !isStr(r.id, 1, 64) || typeof r.nick !== 'string' || typeof r.excerpt !== 'string') return false;
  }
  if (x.reactions !== undefined && !isReactions(x.reactions)) return false;
  if (x.system !== undefined && !isSystem(x.system)) return false;
  if (!optBool(x.deleted) || !optBool(x.brief)) return false;
  if (x.lang !== undefined && !isStr(x.lang, 2, 35)) return false;
  return true;
}

export function isChatHistory(x: unknown): x is { messages: ChatMessageLike[]; viewerAuthorId?: string; channel: string; slowModeSeconds?: number } {
  return (
    isRec(x) &&
    onlyKeys(x, ['messages', 'viewerAuthorId', 'channel', 'slowModeSeconds']) &&
    (x.slowModeSeconds === undefined || (isMs(x.slowModeSeconds) && x.slowModeSeconds >= 1 && x.slowModeSeconds <= 3600)) &&
    Array.isArray(x.messages) &&
    x.messages.length <= 200 &&
    x.messages.every(isChatMessage) &&
    (x.viewerAuthorId === undefined || isStr(x.viewerAuthorId, 1, 64)) &&
    isStr(x.channel, 1, 128)
  );
}

export type ChatEventLike =
  | { type: 'messages'; messages: ChatMessageLike[] }
  | { type: 'update'; room?: string; id: string; patch: { reactions?: unknown; moderation?: 'ok' | 'hidden' | 'held'; createdAt?: number } }
  | { type: 'deleted'; id: string }
  | { type: 'slow-mode'; seconds: number };

export function isChatEvent(x: unknown): x is ChatEventLike {
  if (!isRec(x)) return false;
  switch (x.type) {
    case 'messages':
      return onlyKeys(x, ['type', 'messages']) && Array.isArray(x.messages) && x.messages.length <= 500 && x.messages.every(isChatMessage);
    case 'update': {
      if (!onlyKeys(x, ['type', 'room', 'id', 'patch']) || !isStr(x.id, 1, 64) || !isRec(x.patch)) return false;
      if (x.room !== undefined && !isStr(x.room, 1, 64)) return false;
      const p = x.patch;
      return (
        onlyKeys(p, ['reactions', 'moderation', 'createdAt']) &&
        (p.reactions === undefined || isReactions(p.reactions)) &&
        (p.createdAt === undefined || isMs(p.createdAt)) &&
        (p.moderation === undefined || p.moderation === 'ok' || p.moderation === 'hidden' || p.moderation === 'held')
      );
    }
    case 'deleted':
      return onlyKeys(x, ['type', 'id']) && isStr(x.id, 1, 64);
    case 'slow-mode':
      return onlyKeys(x, ['type', 'seconds']) && isMs(x.seconds);
    default:
      return false;
  }
}
