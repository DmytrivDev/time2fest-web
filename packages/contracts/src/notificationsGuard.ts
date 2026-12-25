/**
 * Zod-free, import-free guards for the notifications wire (SPEC-19). Same rules as `notifications.schemas.ts`
 * (the contracts test proves they agree).
 */
type Rec = Record<string, unknown>;

const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isMs = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;
const isPos = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0;
const isStr = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const hasAll = (o: Rec, keys: readonly string[]) => keys.every((k) => k in o);
const TOGGLES = ['live', 'stamp', 'reply', 'goal', 'streak'];
const STREAM_SWITCHES = ['streamMain', 'streamTv', 'streamWebcam'];
const SWITCHES = [...TOGGLES, ...STREAM_SWITCHES];
const STREAM_CLASSES = ['main', 'tv', 'webcam'];
const LANGS = ['uk', 'en', 'es', 'fr'];
const CHANGES = ['paid', 'refund-started', 'refunded'];
const REASONS = ['pass-owned', 'mismatch', 'merchant', 'dispute'];
const BASE_KEYS = ['id', 'kind', 'createdAt', 'read', 'params', 'href', 'flag'];

function streamOk(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['class', 'city']) || typeof x.class !== 'string' || !STREAM_CLASSES.includes(x.class)) return false;
  const city = x.city;
  return city === undefined || (isRec(city) && onlyKeys(city, LANGS) && LANGS.every((l) => isStr(city[l], 1, 120)));
}

function paramsOk(kind: unknown, p: unknown): boolean {
  if (!isRec(p)) return false;
  switch (kind) {
    case 'live':
      return onlyKeys(p, ['eventId', 'flagCode', 'midnight', 'stream']) && hasAll(p, ['eventId', 'flagCode', 'midnight']) && isStr(p.eventId, 1, 128) && isStr(p.flagCode, 1, 16) && isMs(p.midnight) && (p.stream === undefined || streamOk(p.stream));
    case 'stamp':
      return onlyKeys(p, ['eventId', 'flagCode']) && hasAll(p, ['eventId', 'flagCode']) && isStr(p.eventId, 1, 128) && isStr(p.flagCode, 1, 16);
    case 'reply':
      return onlyKeys(p, ['messageId', 'nick', 'text']) && hasAll(p, ['messageId', 'nick', 'text']) && isStr(p.messageId, 1, 128) && isStr(p.nick, 1, 64) && isStr(p.text, 0, 90);
    case 'goal':
      return onlyKeys(p, ['count', 'what']) && hasAll(p, ['count', 'what']) && isPos(p.count) && (p.what === 'countries' || p.what === 'zones');
    case 'streak':
      return onlyKeys(p, ['count']) && 'count' in p && isPos(p.count);
    case 'pay':
      return (
        onlyKeys(p, ['change', 'reason', 'orderId']) &&
        hasAll(p, ['change', 'orderId']) &&
        typeof p.change === 'string' &&
        CHANGES.includes(p.change) &&
        (p.reason === undefined || (typeof p.reason === 'string' && REASONS.includes(p.reason))) &&
        isStr(p.orderId, 1, 128)
      );
    case 'account':
      return onlyKeys(p, ['action']) && p.action === 'setup';
    default:
      return false;
  }
}

export function isNotif(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, BASE_KEYS) || !hasAll(x, ['id', 'kind', 'createdAt', 'read', 'params', 'href'])) return false;
  return isStr(x.id, 1, 128) && isMs(x.createdAt) && typeof x.read === 'boolean' && isStr(x.href, 1, 512) && (x.flag === undefined || isStr(x.flag, 1, 16)) && paramsOk(x.kind, x.params);
}

export function isNotifList(x: unknown): boolean {
  return Array.isArray(x) && x.length <= 60 && x.every(isNotif);
}

export function isNotifSettings(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['enabled', 'kinds']) || !hasAll(x, ['enabled', 'kinds']) || typeof x.enabled !== 'boolean' || !isRec(x.kinds)) return false;
  const kinds = x.kinds;
  return onlyKeys(kinds, SWITCHES) && TOGGLES.every((k) => typeof kinds[k] === 'boolean') && STREAM_SWITCHES.every((k) => kinds[k] === undefined || typeof kinds[k] === 'boolean');
}

export function isNotifSettingsPatch(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['enabled', 'kinds'])) return false;
  if (x.enabled !== undefined && typeof x.enabled !== 'boolean') return false;
  if (x.kinds === undefined) return true;
  return isRec(x.kinds) && onlyKeys(x.kinds, SWITCHES) && Object.values(x.kinds).every((v) => typeof v === 'boolean');
}

export function isNotifReadBody(x: unknown): boolean {
  if (!isRec(x)) return false;
  if ('all' in x) return onlyKeys(x, ['all']) && x.all === true;
  return onlyKeys(x, ['ids']) && Array.isArray(x.ids) && x.ids.length >= 1 && x.ids.length <= 60 && x.ids.every((i) => isStr(i, 1, 128));
}

export function isNotifEvent(x: unknown): boolean {
  if (!isRec(x)) return false;
  switch (x.type) {
    case 'added':
      return onlyKeys(x, ['type', 'item']) && isNotif(x.item);
    case 'read': {
      if (!onlyKeys(x, ['type', 'target'])) return false;
      const t = x.target;
      if (t === 'all') return true;
      return isRec(t) && onlyKeys(t, ['ids']) && Array.isArray(t.ids) && t.ids.length <= 60 && t.ids.every((i) => isStr(i, 1, 128));
    }
    case 'snapshot':
      return onlyKeys(x, ['type', 'items']) && isNotifList(x.items);
    case 'settings':
      return onlyKeys(x, ['type', 'settings']) && isNotifSettings(x.settings);
    default:
      return false;
  }
}
