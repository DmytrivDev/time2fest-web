/**
 * `pnpm --dir server youtube:smoke` (SPEC-22b): the smoke test of the real YouTube adapter. Run by the session inside
 * the server container after the owner put `T2F_YOUTUBE_API_KEY` in.
 *
 * Makes ONE `videos.list` call (1 unit) for one known public video id from `data/streams.json` through the process's
 * own YouTube source (`LiveWiring.statuses`, the same one the poller uses), after the quota rules allow it, and charges
 * the unit to the day's `queries` counter.
 *
 * Output: one line — `youtube-smoke: ok 2xx` or `youtube-smoke: error <code>`. Never the key, the URL, the video id or
 * the response body. Exit codes: 0 ok, 2 refused (no source, no video id, quota rule), 1 failed.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realClock } from '../clock';
import type { LiveConfig } from '../domain/live/config';
import { allow, quotaDay, type CallerContext } from '../domain/live/quota';
import type { QuotaStore, VideoStatusSource } from '../live/ports';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const STREAMS_JSON = path.resolve(serverDir, '../data/streams.json');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The first YouTube video id of `data/streams.json` (chain order, then source order); `null` if none. */
export function firstVideoId(text: string): string | null {
  try {
    const data = JSON.parse(text) as { chains?: { sources?: { platform?: unknown; videoId?: unknown }[] }[] };
    for (const chain of data.chains ?? []) {
      for (const s of chain.sources ?? []) {
        if (s.platform === 'youtube' && typeof s.videoId === 'string' && VIDEO_ID.test(s.videoId)) return s.videoId;
      }
    }
  } catch {
    /* an unreadable file is "no id" */
  }
  return null;
}

export interface SmokePorts {
  source?: VideoStatusSource;
  quota: QuotaStore;
  cfg: LiveConfig;
  caller: CallerContext;
  close(): Promise<void>;
}

export interface SmokeOptions {
  streamsText: string;
  now: () => number;
  out(line: string): void;
}

export async function runYoutubeSmoke(ports: SmokePorts, opts: SmokeOptions): Promise<number> {
  const say = (s: string) => opts.out(`youtube-smoke: ${s}`);
  try {
    if (!ports.source) {
      say('error no-source');
      return 2;
    }
    const videoId = firstVideoId(opts.streamsText);
    if (videoId === null) {
      say('error no-video-id');
      return 2;
    }
    const now = opts.now();
    const day = quotaDay(now, ports.cfg.dayTimeZone);
    const decision = allow(await ports.quota.read(day), 'statuses', now, ports.cfg, ports.caller);
    if (!decision.ok) {
      say(`error ${decision.reason}`);
      return 2;
    }
    // The unit is charged failed or not (AC-31), before the call, as the poller does.
    await ports.quota.charge(day, decision.bucket, decision.units);
    const result = await ports.source.list([videoId]);
    if ('error' in result) {
      say(`error ${result.error}`);
      return 1;
    }
    say(result.items.length > 0 ? 'ok 2xx' : 'error not-found');
    return result.items.length > 0 ? 0 : 1;
  } catch {
    say('error failed');
    return 1;
  } finally {
    await ports.close().catch(() => undefined);
  }
}

async function openPorts(): Promise<SmokePorts> {
  const [{ createDeps, payloadOf }, { liveOf }] = await Promise.all([import('../container'), import('../endpoints/deps')]);
  const deps = createDeps(process.env);
  const live = liveOf(deps);
  const payload = payloadOf(deps);
  return {
    ...(live.statuses ? { source: live.statuses } : {}),
    quota: live.quota,
    cfg: live.cfg,
    caller: live.caller,
    close: () =>
      payload()
        .then((p) => p.destroy())
        .catch(() => undefined),
  };
}

async function main(): Promise<number> {
  const envFile = path.join(serverDir, '.env.local');
  if (process.env.DATABASE_URI === undefined && fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const streamsText = fs.existsSync(STREAMS_JSON) ? fs.readFileSync(STREAMS_JSON, 'utf8') : '';
  return runYoutubeSmoke(await openPorts(), { streamsText, now: () => realClock.now(), out: (l) => process.stdout.write(`${l}\n`) });
}

const isEntry = process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      process.stdout.write(`youtube-smoke: error ${err instanceof Error ? err.name : 'failed'}\n`);
      process.exit(1);
    },
  );
}
