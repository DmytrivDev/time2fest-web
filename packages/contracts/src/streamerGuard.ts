/** Zod-free guard of the public streamer directory (SPEC-27); same rules as `streamer.schemas.ts`. The edge imports it by relative path. */
import { CHANNEL_NAME_MAX, CHANNEL_URL_MAX, STREAMER_PLATFORMS } from './streamer';

type Rec = Record<string, unknown>;
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= min;
const isStr = (x: unknown, min: number, max: number): x is string => typeof x === 'string' && x.length >= min && x.length <= max;
const onlyKeys = (o: Rec, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));

const STREAMER_KEYS = ['authorId', 'nick', 'flagCode', 'avatar', 'channel', 'owner', 'online'];
const AVATAR_PATH = /^\/api\/streamers\/avatar\/[A-Za-z0-9_-]{16,40}$/;
export const STREAMER_DIRECTORY_MAX = 2000;

function isChannel(x: unknown): boolean {
  return (
    isRec(x) &&
    onlyKeys(x, ['name', 'url', 'platform']) &&
    isStr(x.name, 1, CHANNEL_NAME_MAX) &&
    isStr(x.url, 1, CHANNEL_URL_MAX) &&
    x.url.startsWith('https://') &&
    (STREAMER_PLATFORMS as readonly unknown[]).includes(x.platform)
  );
}

function isStreamer(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, STREAMER_KEYS)) return false;
  if (!isStr(x.authorId, 1, 64) || !isStr(x.nick, 1, 64) || !isStr(x.flagCode, 0, 16)) return false;
  if (x.avatar !== undefined && !(typeof x.avatar === 'string' && AVATAR_PATH.test(x.avatar))) return false;
  if (x.channel !== undefined && !isChannel(x.channel)) return false;
  if (x.owner !== undefined && x.owner !== true) return false;
  return typeof x.online === 'boolean';
}

export function isStreamerDirectory(x: unknown): boolean {
  if (!isRec(x) || !onlyKeys(x, ['at', 'streamers', 'product']) || !isInt(x.at, 0)) return false;
  if (!Array.isArray(x.streamers) || x.streamers.length > STREAMER_DIRECTORY_MAX || !x.streamers.every(isStreamer)) return false;
  const p = x.product;
  if (p === undefined) return true;
  return (
    isRec(p) &&
    onlyKeys(p, ['price', 'priceVersion']) &&
    isInt(p.priceVersion, 1) &&
    isRec(p.price) &&
    onlyKeys(p.price, ['amount', 'currency']) &&
    isInt(p.price.amount, 0) &&
    p.price.currency === 'USD'
  );
}
