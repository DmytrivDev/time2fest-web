import type { FunnelDataset } from './funnel';
import type { StateKv } from './siteState';
import type { StatsNamespace } from './visits';

// Bindings, vars and secrets of the edge Worker (wrangler.json; secret via `wrangler secret put`).
export type EdgeEnvName = 'test' | 'rehearsal' | 'prelaunch' | 'production';

export interface EdgeEnv {
  EDGE_ENV: EdgeEnvName;
  /** Origin base URL; absent in `prelaunch` (no origin at all). */
  ORIGIN_URL?: string;
  /** Shared secret sent to the origin as `x-t2f-edge`; never logged. */
  T2F_EDGE_SECRET?: string;
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** Головний хост (за замовчуванням time2fest.com): на будь-якому іншому відповіді йдуть з `X-Robots-Tag: noindex`. */
  MAIN_HOST?: string;
  /** Analytics Engine, датасет `t2f_funnel` (лічильник воронки `POST /api/step`, 2026-12-22): лише production. Немає → 204 без запису. */
  FUNNEL?: FunnelDataset;
  /** Лічильник відвідувань (Worker `t2f-stats`, `visits.ts`): rehearsal і production. Немає → відвідування не рахуються. */
  STATS?: StatsNamespace;
  /** R2 bucket of the environment (SPEC-08): site copy and red button. Absent → neither is read. */
  SITE_BUCKET?: SiteBucket;
  /** Environment prefix of the bucket keys (same as the server's `T2F_R2_PREFIX`), e.g. `test/`. */
  R2_PREFIX?: string;
  /**
   * SPEC-22a: bucket for the origin-check state (`<OPS_R2_PREFIX>ops/origin-check.json`) where SITE_BUCKET is not
   * bound (production). Absent → the cron falls back to SITE_BUCKET + R2_PREFIX.
   */
  OPS_BUCKET?: OpsBucket;
  /** Prefix of `OPS_BUCKET` keys, same as the server's `T2F_R2_PREFIX` (e.g. `production/`). */
  OPS_R2_PREFIX?: string;
  /** Telegram bot of the alarms (same bot and chat as the server, SPEC-13b); secrets, never logged. */
  T2F_TELEGRAM_BOT_TOKEN?: string;
  T2F_TELEGRAM_CHAT_ID?: string;
  /** `off` - тривоги краю в Telegram вимкнено (власник 2027-01-01, після свята); перевірки й стан пишуться далі. */
  T2F_ALARMS?: string;
  /** Ключ запасного сервісу погоди WeatherAPI.com (`weatherBackup.ts`); секрет, у журнал не йде. Немає - без запасного. */
  T2F_WEATHER_BACKUP_KEY?: string;
  /** Workers KV зі станом сайту (`prefest` | `festive`, ключ `state`): rehearsal і production. Немає → завжди `prefest`, `/api/state` — 404. */
  SITE_STATE?: StateKv;
  /** Клас хоста для сторінок пакета (`production` | `rehearsal`, `hostConfig.ts`); немає — сторінки без вставки. */
  HOST_CLASS?: string;
  /** Адреса Centrifugo для сторінок цього хоста (`wss://…`); немає — сайт без realtime. */
  REALTIME_URL?: string;
  /** `1` — хост відкритий пошуковикам (лише production); інакше noindex у заголовку й `<meta>`. */
  SITE_INDEXABLE?: string;
}

/** The subset of an R2 binding the edge uses. */
export interface SiteBucket {
  get(key: string): Promise<{ text(): Promise<string> } | null>;
}

/** The subset of an R2 binding the origin check uses (read and write of one small JSON object). */
export interface OpsBucket extends SiteBucket {
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
}

/** The subset of the Workers Cache API the edge uses (the default cache in the runtime, see `publicCache.ts`). */
export interface EdgeCache {
  match(key: Request): Promise<Response | undefined>;
  put(key: Request, res: Response): Promise<void>;
}

/** Runtime capabilities injected by `index.ts`, so the handler stays testable in Node. */
export interface EdgeDeps {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  now: () => number;
  /** `request.cf` subset; undefined outside Cloudflare. */
  cf?: { country?: string } | undefined;
  /** Cache of public addresses (SPEC-08); absent → public addresses are served without a cache. */
  cache?: EdgeCache;
  /** Keeps background work alive after the response (`ctx.waitUntil`); absent → fire and forget. */
  waitUntil?: (work: Promise<unknown>) => void;
}

/** Shape every `R2_PREFIX` must have: one lowercase segment and a trailing slash (never the bucket root). */
export const R2_PREFIX_PATTERN = /^[a-z0-9_]+\/$/;

/**
 * The bucket and its prefix, or null (fail closed) when the bucket is unbound or `R2_PREFIX` is missing or
 * malformed: the edge never reads keys outside its environment's prefix.
 */
export function siteBucketOf(
  env: Pick<EdgeEnv, 'SITE_BUCKET' | 'R2_PREFIX'>,
): { bucket: SiteBucket; prefix: string } | null {
  const { SITE_BUCKET: bucket, R2_PREFIX: prefix } = env;
  if (!bucket || typeof prefix !== 'string' || !R2_PREFIX_PATTERN.test(prefix)) return null;
  return { bucket, prefix };
}

/**
 * The bucket and prefix of the ops state (SPEC-22a): `OPS_BUCKET` + `OPS_R2_PREFIX`, else `SITE_BUCKET` +
 * `R2_PREFIX` when that binding can also write; null (fail closed) on a missing or malformed prefix.
 */
export function opsBucketOf(
  env: Pick<EdgeEnv, 'OPS_BUCKET' | 'OPS_R2_PREFIX' | 'SITE_BUCKET' | 'R2_PREFIX'>,
): { bucket: OpsBucket; prefix: string } | null {
  if (env.OPS_BUCKET) {
    const prefix = env.OPS_R2_PREFIX;
    return typeof prefix === 'string' && R2_PREFIX_PATTERN.test(prefix) ? { bucket: env.OPS_BUCKET, prefix } : null;
  }
  const site = siteBucketOf(env);
  if (!site || typeof (site.bucket as Partial<OpsBucket>).put !== 'function') return null;
  return { bucket: site.bucket as OpsBucket, prefix: site.prefix };
}
