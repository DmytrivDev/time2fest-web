/**
 * SPEC-22a AC-24 / [А6] — the pure part of `fault-drill.mjs`: argument parsing, the class guard and the NFR-14 plan of
 * every dependency row. No I/O here, so the unit test covers it without Docker or a network.
 */

export const DEPS = ['postgres', 'redis', 'centrifugo', 'ai', 'mail', 'creem', 'youtube'];

/** The dependencies that are one container of the node's compose project (the script stops and starts them). */
/** @type {Record<string, string>} */
const CONTAINERS = { postgres: 'postgres', redis: 'redis', centrifugo: 'centrifugo' };

/** Hosts an operator must cut for the external rows (the script never touches the network of the node itself). */
/** @type {Record<string, { what: string, how: string }>} */
const EXTERNAL = {
  ai: { what: 'the AI providers (api.anthropic.com and the second provider)', how: 'block outbound HTTPS to them in the node firewall, or point T2F_AI_ANTHROPIC_URL at an unroutable address and restart the app' },
  mail: { what: 'the mail provider (Resend and the fallback SMTP)', how: 'block outbound HTTPS/SMTP to them in the node firewall, or set the provider key to an invalid value and restart the app' },
  creem: { what: 'the payment provider API (api.creem.io)', how: 'block outbound HTTPS to api.creem.io in the node firewall' },
  youtube: { what: 'the YouTube Data API (www.googleapis.com)', how: 'block outbound HTTPS to www.googleapis.com in the node firewall' },
};

/** The NFR-14 columns of each row as a checklist (texts for the operator and the report). */
/** @type {Record<string, string[]>} */
const CHECKLIST = {
  postgres: [
    'works: countdown (/api/time), live/public snapshots from the edge and R2, pulses, realtime',
    'fails with `unavailable` (503): chat, vote, schedule, sign-in, checkout start; `claim` answers `unavailable` (client keeps the stamp and retries)',
    'rate limits keep working; the Creem webhook answers an error and Creem retries; reconciliation FR-PAY-16 after recovery',
  ],
  redis: [
    'works: countdown, live, reading',
    'pulses, email code request, checkout start, translate answer `unavailable`; chat and pulses are limited by the in-memory limits of the node',
    'the event window counts as downtime (FR-STAMP-12); the stamp is not lost; webhooks do not depend on Redis',
  ],
  centrifugo: [
    'works: everything except live delivery',
    'the chat window shows «Chat unavailable»',
    'clients poll `site` and the chains (FR-RT-08); payment status is polled',
  ],
  ai: [
    'works: chat on the fallback filter with slow mode',
    'translate answers `unavailable`; a toast uses the fallback filter and AI re-check (FR-MOD-02)',
  ],
  mail: [
    'works: everything except mail',
    'email code request answers `unavailable`; reminders are skipped',
    'refund mails are retried, then an alarm',
  ],
  creem: [
    'works: everything except payments',
    'checkout start answers `unavailable` / `payments-off` after the autopause (3 failures in 60 s)',
    'webhooks and reconciliation run after recovery; `payments/autoresume` after 5 min of healthy checks',
  ],
  youtube: [
    'works: chains with the stored statuses',
    'the stale-statuses rule applies (FR-LIVE-22): `live/statuses-stale` page inside a window',
  ],
};

/** Public probes: `/api/time` answers 200 in every row; `/api/live/chains` needs the database only. */
/** @type {Record<string, { path: string, expect: number[] }[]>} */
const PROBES = {
  postgres: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [503] },
  ],
  redis: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
  centrifugo: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
  ai: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
  mail: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
  creem: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
  youtube: [
    { path: '/api/time', expect: [200] },
    { path: '/api/live/chains', expect: [200] },
  ],
};

export class FaultDrillError extends Error {
  /** @param {string} message @param {number} [code] exit code */
  constructor(message, code = 2) {
    super(message);
    this.name = 'FaultDrillError';
    this.code = code;
  }
}

export const USAGE = 'usage: fault-drill.mjs --dep postgres|redis|centrifugo|ai|mail|creem|youtube --minutes N [--base-url URL] [--interval-sec S] [--dry-run]';

/**
 * @param {string[]} argv arguments after the script name
 * @returns {{ dep: string, minutes: number, baseUrl: string, intervalSec: number, dryRun: boolean }}
 */
export function parseArgs(argv) {
  const out = { dep: '', minutes: 0, baseUrl: 'http://127.0.0.1:3000', intervalSec: 15, dryRun: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const take = () => {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new FaultDrillError(`${a} needs a value. ${USAGE}`);
      i += 1;
      return v;
    };
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--dep') out.dep = take();
    else if (a === '--minutes') out.minutes = Number(take());
    else if (a === '--base-url') out.baseUrl = take();
    else if (a === '--interval-sec') out.intervalSec = Number(take());
    else throw new FaultDrillError(`unknown argument ${a}. ${USAGE}`);
    seen.add(a);
  }
  if (!DEPS.includes(out.dep)) throw new FaultDrillError(`--dep must be one of ${DEPS.join('|')}. ${USAGE}`);
  if (!seen.has('--minutes') || !Number.isFinite(out.minutes) || out.minutes <= 0 || out.minutes > 60) {
    throw new FaultDrillError(`--minutes must be a number in (0, 60]. ${USAGE}`);
  }
  if (!Number.isFinite(out.intervalSec) || out.intervalSec < 1) throw new FaultDrillError(`--interval-sec must be ≥ 1. ${USAGE}`);
  let url;
  try {
    url = new URL(out.baseUrl);
  } catch {
    throw new FaultDrillError(`--base-url is not a URL. ${USAGE}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FaultDrillError(`--base-url must be http(s). ${USAGE}`);
  out.baseUrl = url.origin;
  return out;
}

/**
 * The class guard ([А6]): only the `rehearsal` node is ever faulted. The `test` class is allowed with `--dry-run` only
 * (the plan is printed, nothing is stopped), so the unit and CI runs can exercise the script.
 * @param {string | undefined} cls `T2F_ENV`
 * @param {boolean} dryRun
 */
export function assertClass(cls, dryRun) {
  if (cls === 'rehearsal') return;
  if (cls === 'test' && dryRun) return;
  throw new FaultDrillError(
    `refused: class «${cls ?? '(T2F_ENV not set)'}» — a fault drill runs only in class rehearsal (class test needs --dry-run)`,
    3,
  );
}

/** The compose service of the app on the node (`infra/ops/node/compose.yml`); its env holds the real class. */
export const APP_SERVICE = 'server';
/** Production hosts (security review S3); the rehearsal ones (`rehearsal.`, `o-rehearsal.`) are not on this list. */
export const PRODUCTION_HOSTS = ['time2fest.com', 'www.time2fest.com', 'o.time2fest.com', 'admin.time2fest.com'];
const PRODUCTION_WORDS = ['t2f_production', 'production'];

/**
 * The class the running app container reports (`printenv T2F_ENV`) must be `rehearsal` too: `T2F_ENV` of the shell
 * alone could be set by mistake on the production node (security review S3).
 * @param {string | undefined} containerCls trimmed output of `printenv T2F_ENV` in the app container
 */
export function assertContainerClass(containerCls) {
  if (containerCls === 'rehearsal') return;
  throw new FaultDrillError(
    `refused: the app container «${APP_SERVICE}» reports class «${containerCls || '(none)'}» — a fault drill runs only on the rehearsal node`,
    3,
  );
}

/**
 * Refuses any target that looks like production: a production host in `--base-url`, or `production` /
 * `t2f_production` in the host, the compose project or the compose file path (security review S3).
 * @param {{ baseUrl: string, composeProject: string, composeFile: string }} target
 */
export function assertNotProduction({ baseUrl, composeProject, composeFile }) {
  const host = new URL(baseUrl).hostname.toLowerCase();
  const hit =
    (PRODUCTION_HOSTS.includes(host) && `host ${host}`) ||
    [
      ['host', host],
      ['compose project', composeProject],
      ['compose file', composeFile],
    ]
      .map(([what, value]) => {
        const v = String(value ?? '').toLowerCase();
        const word = PRODUCTION_WORDS.find((w) => v.includes(w));
        return word ? `${what} «${value}» contains «${word}»` : '';
      })
      .find(Boolean);
  if (hit) throw new FaultDrillError(`refused: production target (${hit}) — a fault drill runs only on the rehearsal node`, 3);
}

/** @param {string} dep */
export function planFor(dep) {
  const service = CONTAINERS[dep];
  return {
    dep,
    kind: service === undefined ? 'external' : 'container',
    service: service ?? null,
    external: EXTERNAL[dep] ?? null,
    checklist: CHECKLIST[dep] ?? [],
    probes: PROBES[dep] ?? [],
  };
}
