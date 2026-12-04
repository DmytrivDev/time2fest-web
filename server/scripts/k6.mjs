#!/usr/bin/env node
// @ts-check
/**
 * k6 runner for the realtime load scripts (SPEC-06 W42, AC-63 ... AC-65) and the moderation verdict
 * load (SPEC-09 NFR-1).
 *
 *   node scripts/k6.mjs --scenario moderation [--rate 3000/min] [--duration 5m] [--api-url URL]
 *   node scripts/k6.mjs --scenario presence [--part beats|claims|both] [--rate 200/s] [--claim-rate 100/s]
 *        [--duration 60s] [--subjects 1200] [--event evt_london_2027] [--api-url URL]   (SPEC-14 NFR-1, NFR-2;
 *        needs this worktree's served test-class server, e.g. `node scripts/stack.mjs serve`)
 *   node scripts/k6.mjs --scenario chat [--part send|traffic|history|all] [--smoke] [--rate 20/s] [--duration 60s]
 *        [--subjects 200] [--subscribers 1000] [--msg-rate 1000/min] [--reactions-per-min 10000] [--history-rate 50/s]
 *        [--room world] [--ramp 10s] [--ws-url URL] [--api-url URL]   (SPEC-15 NFR-1..4; served test-class server with
 *        the AI fake WITHOUT delay and real clock; `--smoke` = 10 s, 60 subjects, 50 subscribers)
 *   node scripts/k6.mjs --scenario payments [--part webhook|start|both] [--smoke] [--rate 20/s] [--start-rate 5/s]
 *        [--duration 10s|60s] [--api-url URL]   (SPEC-17 NFR-1 webhook, NFR-3 start; served test-class server with doors
 *        on and the Creem env of the fake: CREEM_API_KEY_TEST=creem_test_fake_api_key, CREEM_WEBHOOK_SECRET_TEST=
 *        whsec_fake_webhook_secret; the runner starts the fake itself; `--smoke` = 3 s webhook, 10 s start)
 *   node scripts/k6.mjs --scenario rating [--rate 200/s] [--duration 60s] [--subjects 1200] [--event evt_london_2027]
 *        [--api-url URL]   (SPEC-19 NFR-5: `PUT /api/me/rating-votes/:eventId`, p95 <= 300 ms; the runner makes guests with
 *        the stamp of the event, then freezes the clock after m + 15 s; needs this worktree's served test-class server)
 *   node scripts/k6.mjs --scenario steady|publish|storm --vus N [--ramp 30s] [--duration 90s]
 *        [--token anon|door:0.1] [--channels site:state,rttest:batch] [--rate 1000/min] [--origin URL]
 *        [--ws-url URL] [--api-url URL] [--network NAME] [--prefix TEXT] [--storm-at 40s] [--storm-window 5s]
 *
 * Local default: the k6 container joins the compose network and talks to `centrifugo:8000`.
 * Channel names get this worktree's prefix (AC-10 rule, test class). For a remote Centrifugo pass
 * `--ws-url`, `--api-url`, `--prefix ''` and `--network ''`; the API key then comes from
 * `T2F_CENTRIFUGO_API_KEY`. The key goes to a temp env file (never argv) that is deleted afterwards.
 *
 * `moderation` posts `{op:'verdict'}` to the test door `/api/_test/moderation` of this worktree's
 * server (test class, doors on, AI URLs pointing at the fake with a 200 ms delay). The k6 container
 * reaches the host through `host.docker.internal`; the door answers a loopback `Host` only, so the
 * script sends `Host: 127.0.0.1:<port>`. No secret is involved.
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { realtimeSecretsFile, ensureRealtimeSecrets } from './lib/realtimeSecrets.mjs';
import { resolveWorktree } from './lib/worktree.mjs';

export const K6_IMAGE = 'grafana/k6:2.4.0';
export const SCENARIOS = ['steady', 'publish', 'storm', 'moderation', 'presence', 'chat', 'payments', 'rating'];
/** Scenarios that talk to the server (its test doors or routes), not to Centrifugo. */
export const SERVER_SCENARIOS = ['moderation', 'presence', 'chat', 'payments', 'rating'];
/** The parts of the `chat` scenario (SPEC-15 NFR-1 send, NFR-2/3 traffic, NFR-4 history). */
export const CHAT_PARTS = ['send', 'traffic', 'history'];
/** SPEC-16 parts: only by name (`--part burst`), not in `all`. `trusted` runs through the spike door (NFR-3). */
export const CHAT_MODERATION_PARTS = ['burst', 'newauthors', 'trusted', 'translate'];
/** The parts of the `payments` scenario (SPEC-17 NFR-1 webhook, NFR-3 start). */
export const PAYMENTS_PARTS = ['webhook', 'start'];
/** The parts of the `presence` scenario (SPEC-14 NFR-1 beats, NFR-2 claims). */
export const PRESENCE_PARTS = ['beats', 'claims'];
const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** @param {string} scenario */
export const loadDirFor = (scenario) =>
  path.join(serverDir, 'load', scenario === 'presence' ? 'presence' : scenario === 'chat' ? 'chat' : scenario === 'payments' ? 'payments' : scenario === 'rating' ? 'rating' : SERVER_SCENARIOS.includes(scenario) ? 'moderation' : 'realtime');
/** The script file of a scenario inside its load directory (`presence` runs `beats`, then `claims`). @param {string} scenario */
export const scriptFor = (scenario) => (scenario === 'moderation' ? 'verdict' : scenario === 'presence' ? 'beats' : scenario === 'chat' ? 'send' : scenario === 'payments' ? 'webhook' : scenario === 'rating' ? 'vote' : scenario);
/** The script of a `chat` part (`newauthors` is the `burst` script with another profile; `trusted` has none). @param {string} part */
export const chatScriptFor = (part) => (part === 'newauthors' ? 'burst' : part);

/** @typedef {{ scenario: string, vus: number, ramp: string, duration: string, token: string, channels: string[], rate: string, origin: string, wsUrl: string | undefined, apiUrl: string | undefined, network: string | undefined, prefix: string | undefined, stormAt: string | undefined, stormWindow: string | undefined, claimRate: string, event: string, subjects: number, parts: string[], smoke: boolean, room: string, subscribers: number, msgRate: string, reactionsPerMin: number, historyRate: string, translateRate: string, startRate: string }} Args */

/**
 * @param {string[]} argv `--smoke` is a flag without a value
 * @returns {Args}
 */
export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const raw = {};
  const smoke = argv.includes('--smoke');
  argv = argv.filter((x) => x !== '--smoke');
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i] ?? '';
    const value = argv[i + 1];
    if (!flag.startsWith('--') || value === undefined) throw new Error(`bad argument near "${flag}"`);
    raw[flag.slice(2)] = value;
  }
  const scenario = raw.scenario ?? '';
  if (!SCENARIOS.includes(scenario)) throw new Error(`--scenario must be one of ${SCENARIOS.join('|')}`);
  const vus = Number(raw.vus ?? '10');
  if (!Number.isInteger(vus) || vus < 1) throw new Error('--vus must be a positive integer');
  const token = raw.token ?? 'anon';
  if (token !== 'anon' && !/^door:(0(\.\d+)?|1(\.0+)?)$/.test(token)) throw new Error('--token must be anon or door:<share 0-1>');
  const server = SERVER_SCENARIOS.includes(scenario);
  const channels = (raw.channels ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!server && channels.length === 0) throw new Error('--channels needs at least one channel');
  const presence = scenario === 'presence';
  const chat = scenario === 'chat';
  const payments = scenario === 'payments';
  const rating = scenario === 'rating';
  const rate = raw.rate ?? (presence || rating ? '200/s' : chat || payments ? '20/s' : server ? '3000/min' : '60/min');
  if (!/^\d+\/(s|sec|min|m|h)$/.test(rate)) throw new Error('--rate must be N/s, N/min or N/h');
  const claimRate = raw['claim-rate'] ?? '100/s';
  if (!/^\d+\/(s|sec|min|m|h)$/.test(claimRate)) throw new Error('--claim-rate must be N/s, N/min or N/h');
  const startRate = raw['start-rate'] ?? '5/s';
  if (!/^\d+\/(s|sec|min|m|h)$/.test(startRate)) throw new Error('--start-rate must be N/s, N/min or N/h');
  const event = raw.event ?? 'evt_london_2027';
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(event)) throw new Error('--event must be an event id');
  const subjects = Number(raw.subjects ?? (chat ? (smoke ? '60' : '200') : '1200'));
  if (!Number.isInteger(subjects) || subjects < 1 || subjects > 5000) throw new Error('--subjects must be 1..5000');
  const allParts = chat ? CHAT_PARTS : payments ? PAYMENTS_PARTS : PRESENCE_PARTS;
  const parts = (raw.part ?? (chat ? 'all' : 'both')) === (chat ? 'all' : 'both') ? allParts : [raw.part ?? ''];
  const known = chat ? [...CHAT_PARTS, ...CHAT_MODERATION_PARTS] : payments ? PAYMENTS_PARTS : PRESENCE_PARTS;
  if (!parts.every((p) => known.includes(p))) throw new Error(chat ? '--part must be send|traffic|history|burst|newauthors|trusted|translate|all' : payments ? '--part must be webhook|start|both' : '--part must be beats|claims|both');
  const msgRate = raw['msg-rate'] ?? '1000/min';
  const historyRate = raw['history-rate'] ?? '50/s';
  const translateRate = raw['translate-rate'] ?? '10/s';
  for (const r of [msgRate, historyRate, translateRate]) if (!/^\d+\/(s|sec|min|m|h)$/.test(r)) throw new Error('--msg-rate, --history-rate and --translate-rate must be N/s, N/min or N/h');
  const subscribers = Number(raw.subscribers ?? (smoke ? '50' : '1000'));
  if (!Number.isInteger(subscribers) || subscribers < 1 || subscribers > 5000) throw new Error('--subscribers must be 1..5000');
  const reactionsPerMin = Number(raw['reactions-per-min'] ?? '10000');
  if (!Number.isInteger(reactionsPerMin) || reactionsPerMin < 1) throw new Error('--reactions-per-min must be a positive integer');
  const room = raw.room ?? 'world';
  if (!/^(world|country:[A-Z]{2})$/.test(room)) throw new Error('--room must be world or country:<ISO>');
  if (raw['api-url'] !== undefined && !/^https?:\/\/[^/\s]+\/?$/.test(raw['api-url'])) throw new Error('--api-url must be an http(s) origin');
  return {
    scenario,
    vus,
    ramp: raw.ramp ?? '0s',
    // `payments`: empty = each part's own default (`paymentsDuration`).
    duration: raw.duration ?? (payments ? '' : chat && smoke ? '10s' : server && !presence && !chat && !rating ? '5m' : '60s'),
    token,
    channels,
    rate,
    origin: raw.origin ?? '',
    wsUrl: raw['ws-url'],
    apiUrl: raw['api-url'],
    network: raw.network,
    prefix: raw.prefix,
    stormAt: raw['storm-at'],
    stormWindow: raw['storm-window'],
    claimRate,
    event,
    subjects,
    parts,
    smoke,
    room,
    subscribers,
    msgRate,
    reactionsPerMin,
    historyRate,
    translateRate,
    startRate,
  };
}

/**
 * AC-10 (test class): `<namespace>:<prefix><rest>`, or `<prefix><name>` without a namespace.
 * @param {string} name
 * @param {string} prefix
 */
export function prefixChannel(name, prefix) {
  const i = name.indexOf(':');
  return i === -1 ? `${prefix}${name}` : `${name.slice(0, i + 1)}${prefix}${name.slice(i + 1)}`;
}

/** @param {string} text @returns {number} seconds */
export function toSeconds(text) {
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(text);
  if (!m) throw new Error(`bad duration "${text}"`);
  const n = Number(m[1]);
  /** @type {Record<string, number>} */
  const k = { ms: 0.001, s: 1, m: 60, h: 3600 };
  return n * (k[m[2] ?? 's'] ?? 1);
}

/**
 * The environment passed into the container (everything except the API key goes here too, but
 * the key is the only secret; it is written to the env file only).
 * @param {Args} a @param {string} prefix @param {{ network: string | undefined, wsUrl: string, apiUrl: string, tokensFile: string }} t
 * @returns {Record<string, string>}
 */
export function k6Env(a, prefix, t) {
  /** @type {Record<string, string>} */
  const env = {
    WS_URL: t.wsUrl,
    API_URL: t.apiUrl,
    VUS: String(a.vus),
    RAMP: a.ramp,
    DURATION: a.duration,
    TOKEN_SOURCE: a.token,
    CHANNELS: a.channels.map((c) => prefixChannel(c, prefix)).join(','),
    PUBLISH_RATE: a.rate,
  };
  if (t.tokensFile !== '') env.TOKENS_FILE = t.tokensFile;
  if (a.origin !== '') env.ORIGIN = a.origin;
  if (a.stormAt !== undefined) env.STORM_AT = a.stormAt;
  if (a.stormWindow !== undefined) env.STORM_WINDOW = a.stormWindow;
  return env;
}

/**
 * The environment of the `moderation` scenario: the server origin as the container sees it and the
 * loopback `Host` the door requires (the server's port on the host).
 * @param {Args} a @param {number} serverPort
 * @returns {Record<string, string>}
 */
export function moderationEnv(a, serverPort) {
  const apiUrl = (a.apiUrl ?? `http://host.docker.internal:${serverPort}`).replace(/\/+$/, '');
  const port = new URL(apiUrl).port || String(serverPort);
  return { API_URL: apiUrl, HOST_HEADER: `127.0.0.1:${port}`, RATE: a.rate, DURATION: a.duration };
}

/**
 * The `docker` argv. The key is in neither argv nor the env map: only the env file path is.
 * @param {{ scenario: string, loadDir: string, dataDir: string | undefined, envFile: string, network: string | undefined, image?: string, hostGateway?: boolean, script?: string }} o
 * @returns {string[]}
 */
export function buildDockerArgs(o) {
  return [
    'run',
    '--rm',
    ...(o.network ? ['--network', o.network] : []),
    ...(o.hostGateway ? ['--add-host', 'host.docker.internal:host-gateway'] : []),
    '-v',
    `${o.loadDir}:/scripts:ro`,
    ...(o.dataDir ? ['-v', `${o.dataDir}:/data:ro`] : []),
    '--env-file',
    o.envFile,
    o.image ?? K6_IMAGE,
    'run',
    '--quiet',
    `/scripts/${o.script ?? scriptFor(o.scenario)}.js`,
  ];
}


const envFileText = (/** @type {Record<string, string>} */ env) =>
  Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';

/**
 * Pre-fetches door tokens on the host (the door answers loopback `Host` only).
 * @param {number} port @param {number} count @param {number} ttl
 * @returns {Promise<string[]>}
 */
async function fetchDoorTokens(port, count, ttl) {
  /** @type {string[]} */
  const tokens = [];
  for (let i = 0; i < count; i += 20) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(20, count - i) }, async (_, j) => {
        const res = await fetch(`http://127.0.0.1:${port}/api/_test/realtime-token`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ subject: { kind: 'guest', id: `k6-${i + j}` }, ttlSeconds: ttl }),
        });
        const body = /** @type {{ ok?: boolean, value?: { token?: string } }} */ (await res.json());
        if (!res.ok || !body.value?.token) throw new Error(`token door answered ${res.status}`);
        return body.value.token;
      }),
    );
    tokens.push(...batch);
  }
  return tokens;
}

/**
 * The `moderation` run: no secret, no data mount, no compose network; the host through the gateway.
 * @param {Args} a @param {number} serverPort
 */
function runModeration(a, serverPort) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    const env = moderationEnv(a, serverPort);
    const envFile = path.join(tmp, 'k6.env');
    fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
    const args = buildDockerArgs({ scenario: a.scenario, loadDir: loadDirFor(a.scenario), dataDir: undefined, envFile, network: undefined, hostGateway: a.apiUrl === undefined });
    console.log(`k6 moderation: ${a.rate} verdicts for ${a.duration} against ${env.API_URL} (Host ${env.HOST_HEADER})`);
    const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
    process.exitCode = r.status ?? 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const PRESENCE_ORIGIN = 'http://localhost:3000';

/**
 * The environment of one `presence` part: the server origin as the container sees it, the loopback `Host`, the
 * event, the claim `at`, the rate and the duration. The subjects' cookies are a mounted file, never env.
 * @param {Args} a @param {number} serverPort @param {'beats' | 'claims'} part @param {number} moment
 * @returns {Record<string, string>}
 */
export function presenceEnv(a, serverPort, part, moment) {
  const apiUrl = (a.apiUrl ?? `http://host.docker.internal:${serverPort}`).replace(/\/+$/, '');
  const port = new URL(apiUrl).port || String(serverPort);
  return {
    API_URL: apiUrl,
    HOST_HEADER: `127.0.0.1:${port}`,
    ORIGIN: PRESENCE_ORIGIN,
    EVENT_ID: a.event,
    CLAIM_AT: String(moment),
    RATE: part === 'beats' ? a.rate : a.claimRate,
    DURATION: a.duration,
    SUBJECTS_FILE: '/data/subjects.json',
  };
}

/**
 * A loopback call of this worktree's server (doors answer a loopback `Host` only).
 * @param {number} port @param {string} p @param {unknown} body @param {string} [cookie] @param {string} [method]
 */
async function presencePost(port, p, body, cookie, method = 'POST') {
  /** @type {Response | undefined} */
  let res;
  // A connection dropped while the server drains a load backlog is retried (the calls are idempotent).
  for (let attempt = 1; !res; attempt += 1) {
    try {
      res = await fetch(`http://127.0.0.1:${port}${p}`, {
        method,
        headers: { 'content-type': 'application/json', origin: PRESENCE_ORIGIN, ...(cookie ? { cookie } : {}) },
        body: JSON.stringify(body),
      });
    } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((r) => setTimeout(r, 1_000 * attempt));
    }
  }
  const json = /** @type {{ ok?: boolean, value?: any, error?: { code?: string } }} */ (await res.json().catch(() => ({})));
  return { status: res.status, json, cookie: res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}

/**
 * Merges the `name=value` pairs of `fresh` over `base` (a later value of a name wins), as a cookie header.
 * @param {string} base @param {string} fresh
 */
export function mergeCookies(base, fresh) {
  /** @type {Map<string, string>} */
  const m = new Map();
  for (const part of [base, fresh].join('; ').split(';')) {
    const t = part.trim();
    const i = t.indexOf('=');
    if (i > 0) m.set(t.slice(0, i), t.slice(i + 1));
  }
  return [...m].map(([k, v]) => `${k}=${v}`).join('; ');
}

/**
 * A signed-in account: write probe (guest + device cookies), then sign-in by email code (`send-verification-otp`, the
 * `auth-last-code` door, `sign-in/email-otp`; the guest is merged into the account). Returns the cookie header.
 * @param {number} port @param {string} email
 */
async function signedInCookie(port, email) {
  const probe = await presencePost(port, '/api/_test/auth/write-probe', {});
  if (probe.status !== 200 || probe.cookie === '') throw new Error(`write-probe door answered ${probe.status}`);
  let cookie = probe.cookie;
  const sent = await presencePost(port, '/api/auth/email-otp/send-verification-otp', { email, intent: 'signin' }, cookie);
  if (sent.status !== 200) throw new Error(`send code answered ${sent.status} ${sent.json.error?.code ?? ''}`);
  cookie = mergeCookies(cookie, sent.cookie);
  const code = await presencePost(port, '/api/_test/auth/last-code', { to: email });
  const otp = code.json.value?.code;
  if (code.status !== 200 || typeof otp !== 'string') throw new Error(`auth-last-code door answered ${code.status}`);
  const signed = await presencePost(port, '/api/auth/sign-in/email-otp', { email, otp }, cookie);
  if (signed.status !== 200) throw new Error(`sign-in answered ${signed.status} ${signed.json.error?.code ?? ''}`);
  return mergeCookies(cookie, signed.cookie);
}

/**
 * Guests are created on a first write and limited to 60 per 10 min per client; a served test-class server has no
 * edge secret, so every local request is one client. Between batches the runner drops the guest-creation counters of
 * this worktree's Redis database (local stack only, test class).
 * @param {{ redisDb: number }} wt
 */
function clearGuestLimits(wt) {
  clearRateKeys(wt, '*rl:auth-guest-create*');
  // signing in by code (payments accounts): the code counters and the resend gap of the throwaway addresses
  clearRateKeys(wt, '*rl:auth-code*');
  clearRateKeys(wt, '*auth:gap:*');
}

/**
 * Drops this worktree's Redis counters matching `pattern` (local stack only, test class).
 * @param {{ redisDb: number }} wt @param {string} pattern
 */
function clearRateKeys(wt, pattern) {
  const id = spawnSync('docker', ['ps', '-q', '--filter', 'label=com.docker.compose.project=t2f', '--filter', 'label=com.docker.compose.service=redis'], {
    encoding: 'utf8',
  }).stdout.trim();
  if (!id) throw new Error('shared Redis container not found');
  const keys = spawnSync('docker', ['exec', id, 'redis-cli', '-n', String(wt.redisDb), '--scan', '--pattern', pattern], { encoding: 'utf8' })
    .stdout.split('\n')
    .map((k) => k.trim())
    .filter(Boolean);
  if (keys.length > 0) spawnSync('docker', ['exec', id, 'redis-cli', '-n', String(wt.redisDb), 'DEL', ...keys], { encoding: 'utf8' });
}

let sweeping = false;
/**
 * Async twin of `clearRateKeys` for sweeps that run while k6 is up: the in-process fake Creem must not be blocked by a
 * synchronous `docker exec`. One container shell call per sweep; an overlapping sweep is skipped.
 * @param {{ redisDb: number }} wt @param {string[]} patterns
 */
async function clearRateKeysAsync(wt, patterns) {
  if (sweeping) return;
  sweeping = true;
  try {
    const run = (/** @type {string[]} */ args) =>
      new Promise((resolve) => {
        const c = spawn('docker', args, { stdio: ['ignore', 'pipe', 'ignore'] });
        let out = '';
        c.stdout.on('data', (d) => (out += d));
        c.on('exit', () => resolve(out));
        c.on('error', () => resolve(''));
      });
    const id = String(await run(['ps', '-q', '--filter', 'label=com.docker.compose.project=t2f', '--filter', 'label=com.docker.compose.service=redis'])).trim();
    if (!id) return;
    const script = patterns.map((/** @type {string} */ p) => `redis-cli -n ${wt.redisDb} --scan --pattern '${p}' | xargs -r redis-cli -n ${wt.redisDb} DEL >/dev/null`).join('; ');
    await run(['exec', id, 'sh', '-c', script]);
  } finally {
    sweeping = false;
  }
}

/**
 * The `presence` run (SPEC-14 NFR-1, NFR-2) against this worktree's served test-class server: the event's moment from
 * the health door; guests through the write probe; the clock frozen at m − 10 s for the beats (inside the window)
 * and at m + 20 s for the claims (after the stamp moment; every subject beat first, so a claim is a grant or the
 * existing stamp). The clock goes back to real time afterwards.
 * @param {Args} a @param {{ ports: { server: number }, redisDb: number }} wt
 */
async function runPresence(a, wt) {
  const port = wt.ports.server;
  const health = await presencePost(port, '/api/_test/presence/health', { eventId: a.event });
  /** @type {number[]} */
  const moments = health.json.value?.moments ?? [];
  const moment = moments[moments.length - 1];
  if (health.status !== 200 || moment === undefined) throw new Error(`presence-health door answered ${health.status} for ${a.event}`);
  const clockTo = async (/** @type {number} */ at) => {
    const r = await presencePost(port, '/api/_test/clock', { at, frozen: true });
    if (r.status !== 200) throw new Error(`clock door answered ${r.status}`);
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    await clockTo(moment - 10_000);
    /** @type {string[]} */
    const subjects = [];
    for (let i = 0; i < a.subjects; i += 50) {
      clearGuestLimits(wt);
      const batch = await Promise.all(
        Array.from({ length: Math.min(50, a.subjects - i) }, async () => {
          const r = await presencePost(port, '/api/_test/auth/write-probe', {});
          if (r.status !== 200 || r.cookie === '') throw new Error(`write-probe door answered ${r.status}`);
          // One untimed beat each, so a claims-only run has proofs too.
          const b = await presencePost(port, '/api/presence', { eventIds: [a.event], source: 'tv' }, r.cookie);
          if (b.status !== 200) throw new Error(`first beat answered ${b.status} ${b.json.error?.code ?? ''}`);
          return r.cookie;
        }),
      );
      subjects.push(...batch);
    }
    clearGuestLimits(wt);
    fs.writeFileSync(path.join(tmp, 'subjects.json'), JSON.stringify(subjects), { mode: 0o600 });
    let failed = 0;
    for (const part of a.parts) {
      if (part === 'claims') await clockTo(moment + 20_000);
      const env = presenceEnv(a, port, /** @type {'beats' | 'claims'} */ (part), moment);
      const envFile = path.join(tmp, `${part}.env`);
      fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
      const args = buildDockerArgs({ scenario: a.scenario, script: part, loadDir: loadDirFor(a.scenario), dataDir: tmp, envFile, network: undefined, hostGateway: a.apiUrl === undefined });
      console.log(`k6 presence ${part}: ${env.RATE} for ${a.duration}, ${subjects.length} subjects, event ${a.event} (m=${new Date(moment).toISOString()}) against ${env.API_URL}`);
      const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
      if (r.status !== 0) failed = r.status ?? 1;
      console.log(`k6 presence ${part}: ${r.status === 0 ? 'thresholds passed' : `FAILED (exit ${r.status})`}`);
    }
    process.exitCode = failed;
  } finally {
    await presencePost(port, '/api/_test/clock', { at: Date.now(), speed: 1, frozen: false }).catch(() => undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * The environment of one `chat` part (SPEC-15 W52): the server origin as the container sees it, the loopback `Host`,
 * the room and the part's rates. `channel` (traffic only) is the room's Centrifugo channel from the history answer.
 * @param {Args} a @param {number} serverPort @param {string} part @param {string} [channel]
 * @returns {Record<string, string>}
 */
export function chatEnv(a, serverPort, part, channel = '') {
  const apiUrl = (a.apiUrl ?? `http://host.docker.internal:${serverPort}`).replace(/\/+$/, '');
  const port = new URL(apiUrl).port || String(serverPort);
  /** @type {Record<string, string>} */
  const env = { API_URL: apiUrl, HOST_HEADER: `127.0.0.1:${port}`, ORIGIN: PRESENCE_ORIGIN, ROOM: a.room, DURATION: a.duration };
  if (part === 'send') Object.assign(env, { RATE: a.rate, SUBJECTS_FILE: '/data/subjects.json' });
  if (part === 'history') env.HISTORY_RATE = a.historyRate;
  // SPEC-16 (the runner sets the AI fake's delay first): burst = 1 000/min with 70 % fresh authors; newauthors = 20/s, all fresh.
  if (part === 'burst') Object.assign(env, { RATE: a.msgRate, PROFILE: 'burst', SUBJECTS_FILE: '/data/subjects.json' });
  if (part === 'newauthors') Object.assign(env, { RATE: a.rate, PROFILE: 'newauthors', SUBJECTS_FILE: '/data/subjects.json' });
  if (part === 'translate') Object.assign(env, { RATE: a.translateRate, SUBJECTS_FILE: '/data/subjects.json' });
  if (part === 'traffic') {
    Object.assign(env, {
      WS_URL: a.wsUrl ?? 'ws://centrifugo:8000/connection/websocket',
      CHANNEL: channel,
      SUBSCRIBERS: String(a.subscribers),
      RAMP: a.ramp !== '0s' ? a.ramp : a.smoke ? '3s' : '10s',
      MSG_RATE: a.msgRate,
      REACTIONS_PER_MIN: String(a.reactionsPerMin),
    });
  }
  return env;
}

/**
 * Guests with a nick (write probe, then `PATCH /api/me/profile`); `pass` also gives each a device pass (door).
 * @param {number} port @param {{ redisDb: number }} wt @param {number} count @param {string} tag @param {boolean} [pass]
 * @returns {Promise<string[]>} the cookies
 */
async function makeGuests(port, wt, count, tag, pass = false) {
  /** @type {string[]} */
  const cookies = [];
  for (let i = 0; i < count; i += 50) {
    clearGuestLimits(wt);
    const batch = await Promise.all(
      Array.from({ length: Math.min(50, count - i) }, async (_, j) => {
        const n = i + j;
        const r = await presencePost(port, '/api/_test/auth/write-probe', {});
        if (r.status !== 200 || r.cookie === '') throw new Error(`write-probe door answered ${r.status}`);
        const p = await presencePost(port, '/api/me/profile', { nick: `${tag}${n}`.slice(0, 20), flagCode: 'UA' }, r.cookie, 'PATCH');
        if (p.status !== 200) throw new Error(`profile answered ${p.status} ${p.json.error?.code ?? ''}`);
        if (pass) {
          const g = await presencePost(port, '/api/_test/rights/pass-grant', { holder: { device: 'current', paymentEmail: `${tag}${n}@example.com` }, source: 'purchase', grantRef: `${tag}-${n}` }, r.cookie);
          if (g.status !== 200) throw new Error(`pass-grant door answered ${g.status} ${g.json.error?.code ?? ''}`);
        }
        return r.cookie;
      }),
    );
    cookies.push(...batch);
  }
  clearGuestLimits(wt);
  return cookies;
}

/** @param {number} port @param {Record<string, unknown>} body */
async function aiDoor(port, body) {
  const r = await presencePost(port, '/api/_test/chat/ai', body);
  if (r.status !== 200) throw new Error(`chat-ai door answered ${r.status} ${r.json.error?.code ?? ''}`);
}

/**
 * SPEC-16 parts (AC-56, NFR-1..4). The AI fake's delay is set first (burst/newauthors 800 ms, trusted 700 ms, translate
 * 1 s) and put back to `ok` afterwards. Returns 0 on pass.
 *  - `burst`: 1 000/min into the room, 70 % fresh authors (pool sizes from the planned sends), held rows sampled.
 *  - `newauthors`: `--rate` (default 20/s), every author fresh (NFR-1).
 *  - `trusted`: the spike door with trusted authors (NFR-3); the door returns counts, not latencies, so the check is that
 *    every send is `ok` (never held) and the whole run ends within the planned seconds plus the 2.5 s verdict bound.
 *  - `translate`: pass holders, half cached half uncached (NFR-4).
 * @param {Args} a @param {{ ports: { server: number }, redisDb: number }} wt @param {string} part @param {string} tmp
 * @returns {Promise<number>}
 */
async function runModerationPart(a, wt, part, tmp) {
  const port = wt.ports.server;
  const run = crypto.randomBytes(3).toString('hex');
  const seconds = Math.max(1, Math.round(toSeconds(a.duration)));
  try {
    await aiDoor(port, { ceiling: 'lifted', mode: 'slow', ms: part === 'trusted' ? 700 : part === 'translate' ? 1000 : 800 });
    if (part === 'trusted') {
      const perMinute = Math.min(6000, Math.floor(2000 * 60 / seconds), 1200);
      const t0 = Date.now();
      const r = await presencePost(port, '/api/_test/chat/spike', { room: a.room, perMinute, authors: 'trusted', seconds });
      const took = Date.now() - t0;
      const v = r.json.value ?? {};
      const held = v.accepted?.held ?? -1;
      // NFR: the burst itself keeps pace (the door's seeding of trusted authors and its ticker pass are not the send path).
      const burst = typeof v.burstMs === 'number' ? v.burstMs : took;
      const ok = r.status === 200 && held === 0 && (v.accepted?.hidden ?? 0) === 0 && burst <= seconds * 1000 + 2500;
      console.log(`CHAT-K6 trusted perMinute=${perMinute} seconds=${seconds} sent=${v.sent} accepted=${JSON.stringify(v.accepted)} refused=${JSON.stringify(v.refused)} tookMs=${took} burstMs=${v.burstMs}`);
      console.log(`k6 chat trusted: ${ok ? 'thresholds passed' : 'FAILED (held or hidden rows, or the burst too slow)'}`);
      return ok ? 0 : 1;
    }
    /** @type {unknown} */
    let data;
    if (part === 'translate') {
      const subjects = await makeGuests(port, wt, Math.min(a.subjects, 60), `T${run}`, true);
      const perHalf = Math.ceil((Number(a.translateRate.split('/')[0]) * (a.translateRate.endsWith('/min') ? seconds / 60 : seconds)) / 2) + 10;
      const messages = Array.from({ length: perHalf + 10 }, (_, j) => ({ text: `k6 translate seed ${run} ${j}`, nick: `Tr${j % 20}`, flagCode: 'UA' }));
      /** @type {string[]} */
      const ids = [];
      for (let i = 0; i < messages.length; i += 400) {
        const s = await presencePost(port, '/api/_test/chat/seed', { room: a.room, messages: messages.slice(i, i + 400) });
        if (s.status !== 200) throw new Error(`chat-seed door answered ${s.status}`);
        ids.push(...s.json.value.ids);
      }
      const cached = ids.slice(0, 10);
      const uncached = ids.slice(10);
      for (const id of cached) {
        const w = await presencePost(port, '/api/chat/translate', { messageId: id, to: 'fr' }, subjects[0]);
        if (w.status !== 200) throw new Error(`cache warm-up translate answered ${w.status} ${w.json.error?.code ?? ''}`);
      }
      data = { subjects, cached, uncached };
    } else {
      const total = Math.ceil((part === 'burst' ? Number(a.msgRate.split('/')[0]) * (a.msgRate.endsWith('/min') ? seconds / 60 : seconds) : Number(a.rate.split('/')[0]) * (a.rate.endsWith('/min') ? seconds / 60 : seconds)));
      const share = part === 'burst' ? 0.7 : 1;
      const fresh = Math.min(5000, Math.ceil((total * share) / (part === 'burst' ? 2 : 1)) + 5);
      data = { new: await makeGuests(port, wt, fresh, `B${run}`), warm: part === 'burst' ? await makeGuests(port, wt, Math.min(50, a.subjects), `W${run}`) : [] };
    }
    fs.writeFileSync(path.join(tmp, 'subjects.json'), JSON.stringify(data), { mode: 0o600 });
    const env = chatEnv(a, port, part);
    const envFile = path.join(tmp, `${part}.env`);
    fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
    const args = buildDockerArgs({ scenario: a.scenario, script: chatScriptFor(part), loadDir: loadDirFor(a.scenario), dataDir: tmp, envFile, network: undefined, hostGateway: a.apiUrl === undefined });
    console.log(`k6 chat ${part}: room ${a.room}, ${env.RATE} for ${a.duration}, AI delay set, against ${env.API_URL}`);
    if (part !== 'translate') {
      const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
      console.log(`k6 chat ${part}: ${r.status === 0 ? 'thresholds passed' : `FAILED (exit ${r.status})`}`);
      return r.status ?? 1;
    }
    // A served test-class server has no edge secret, so all k6 traffic is ONE client, while NFR-4 measures the server
    // under many pass holders. The per-client anti-bot row `chat-translate-ip` (60 a minute, owner 30.11) is checked by
    // the integration test; here its counter is dropped every 3 s (at 10/s that is 30 per window, under 60).
    clearRateKeys(wt, '*rl:chat-translate-ip*');
    const sweep = setInterval(() => clearRateKeys(wt, '*rl:chat-translate-ip*'), 3_000);
    const status = await new Promise((resolve) => {
      const child = spawn('docker', args, { stdio: 'inherit', shell: false });
      child.on('exit', (code) => resolve(code ?? 1));
      child.on('error', () => resolve(1));
    }).finally(() => clearInterval(sweep));
    console.log(`k6 chat ${part}: ${status === 0 ? 'thresholds passed' : `FAILED (exit ${status})`}`);
    return /** @type {number} */ (status);
  } finally {
    await aiDoor(port, { mode: 'ok' }).catch(() => undefined);
  }
}

/**
 * The `chat` run (SPEC-15 NFR-1..4) against this worktree's served test-class server (doors on, AI fake without
 * delay, Centrifugo up). Real clock. Send: guests with a nick (write probe, then `PATCH /api/me/profile`). History: the
 * room is seeded with 250 messages first. Traffic: the channel name comes from the history answer; the container
 * joins the compose network for the WebSocket and reaches the server through the host gateway.
 * @param {Args} a @param {{ ports: { server: number }, redisDb: number }} wt
 */
async function runChat(a, wt) {
  const port = wt.ports.server;
  const clock = await presencePost(port, '/api/_test/clock', { at: Date.now(), speed: 1, frozen: false });
  if (clock.status !== 200) throw new Error(`clock door answered ${clock.status}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    if (a.parts.includes('send')) {
      const run = crypto.randomBytes(3).toString('hex');
      /** @type {string[]} */
      const subjects = [];
      for (let i = 0; i < a.subjects; i += 50) {
        clearGuestLimits(wt);
        const batch = await Promise.all(
          Array.from({ length: Math.min(50, a.subjects - i) }, async (_, j) => {
            const r = await presencePost(port, '/api/_test/auth/write-probe', {});
            if (r.status !== 200 || r.cookie === '') throw new Error(`write-probe door answered ${r.status}`);
            const n = await presencePost(port, '/api/me/profile', { nick: `K6${run}${i + j}`, flagCode: 'UA' }, r.cookie, 'PATCH');
            if (n.status !== 200) throw new Error(`profile answered ${n.status} ${n.json.error?.code ?? ''}`);
            return r.cookie;
          }),
        );
        subjects.push(...batch);
      }
      clearGuestLimits(wt);
      fs.writeFileSync(path.join(tmp, 'subjects.json'), JSON.stringify(subjects), { mode: 0o600 });
    }
    if (a.parts.includes('history')) {
      for (let i = 0; i < 250; i += 125) {
        const messages = Array.from({ length: 125 }, (_, j) => ({ text: `k6 history seed ${i + j}`, nick: `Seed${(i + j) % 20}`, flagCode: 'UA' }));
        const r = await presencePost(port, '/api/_test/chat/seed', { room: a.room, messages });
        if (r.status !== 200) throw new Error(`chat-seed door answered ${r.status}`);
      }
    }
    let channel = '';
    if (a.parts.includes('traffic')) {
      const res = await fetch(`http://127.0.0.1:${port}/api/chat/rooms/${a.room}/history?limit=1`, { headers: { origin: PRESENCE_ORIGIN } });
      const body = /** @type {{ value?: { channel?: string } }} */ (await res.json().catch(() => ({})));
      channel = body.value?.channel ?? '';
      if (res.status !== 200 || channel === '') throw new Error(`history answered ${res.status} without a channel`);
    }
    let failed = 0;
    for (const part of a.parts) {
      if (CHAT_MODERATION_PARTS.includes(part)) {
        failed = (await runModerationPart(a, wt, part, tmp)) || failed;
        continue;
      }
      const p = /** @type {'send' | 'traffic' | 'history'} */ (part);
      const env = chatEnv(a, port, p, channel);
      const envFile = path.join(tmp, `${p}.env`);
      fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
      const args = buildDockerArgs({
        scenario: a.scenario,
        script: p,
        loadDir: loadDirFor(a.scenario),
        dataDir: p === 'send' ? tmp : undefined,
        envFile,
        network: p === 'traffic' ? 't2f_default' : undefined,
        hostGateway: a.apiUrl === undefined,
      });
      console.log(`k6 chat ${p}: room ${a.room}, ${a.duration}, against ${env.API_URL}${p === 'traffic' ? ` (channel ${channel}, ${a.subscribers} subscribers)` : ''}`);
      const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
      if (r.status !== 0) failed = r.status ?? 1;
      console.log(`k6 chat ${p}: ${r.status === 0 ? 'thresholds passed' : `FAILED (exit ${r.status})`}`);
    }
    process.exitCode = failed;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The fake Creem's published test values (`fakes/creem/server.mjs`): the served server must run with them. */
const FAKE_WEBHOOK_SECRET = 'whsec_fake_webhook_secret';
const FAKE_PRODUCT_ID = 'prod_fake_pass';
const PASS_TEXT_VERSION = '2026-12-03'; // the newest edition (S17-07: the previous one is refused 24 h after it)

/** @param {string} rate `N/unit` @returns {number} events per second */
export function ratePerSecond(rate) {
  const [n, unit] = rate.split('/');
  /** @type {Record<string, number>} */
  const k = { s: 1, sec: 1, min: 60, m: 60, h: 3600 };
  return Number(n) / (k[unit ?? 's'] ?? 1);
}

/**
 * The duration of a `payments` part: `--duration`, else the NFR run (webhook 10 s = 200 events at 20/s; start 60 s)
 * or the smoke run (3 s / 10 s).
 * @param {Args} a @param {'webhook' | 'start'} part
 */
export function paymentsDuration(a, part) {
  if (a.duration !== '') return a.duration;
  return part === 'webhook' ? (a.smoke ? '3s' : '10s') : a.smoke ? '10s' : '60s';
}

/** The number of events / distinct subjects a `payments` part needs (one per arrival). @param {Args} a @param {'webhook' | 'start'} part */
export function paymentsCount(a, part) {
  const rate = part === 'webhook' ? a.rate : a.startRate;
  return Math.max(1, Math.ceil(ratePerSecond(rate) * toSeconds(paymentsDuration(a, part))));
}

/**
 * The environment of one `payments` part (SPEC-17 W35). The subjects' cookies and the signed events are mounted
 * files, never env.
 * @param {Args} a @param {number} serverPort @param {'webhook' | 'start'} part @param {number} [priceVersion]
 * @returns {Record<string, string>}
 */
export function paymentsEnv(a, serverPort, part, priceVersion = 1) {
  const apiUrl = (a.apiUrl ?? `http://host.docker.internal:${serverPort}`).replace(/\/+$/, '');
  const port = new URL(apiUrl).port || String(serverPort);
  /** @type {Record<string, string>} */
  const env = { API_URL: apiUrl, HOST_HEADER: `127.0.0.1:${port}`, DURATION: paymentsDuration(a, part) };
  if (part === 'webhook') Object.assign(env, { RATE: a.rate, EVENTS_FILE: '/data/events.json' });
  else Object.assign(env, { RATE: a.startRate, ORIGIN: PRESENCE_ORIGIN, SUBJECTS_FILE: '/data/subjects.json', PRICE_VERSION: String(priceVersion), TEXT_VERSION: PASS_TEXT_VERSION, NONCE: crypto.randomBytes(4).toString('hex') });
  return env;
}

/**
 * One signed `checkout.completed` event per order id: the synthetic fixture with its own event, checkout, order,
 * transaction and customer ids, `request_id` / `metadata.orderId` = the order, signed (HMAC-SHA256 hex over the exact
 * bytes) with the fake's webhook secret.
 * @param {string[]} orderIds @param {string} secret @param {string} tag @param {Record<string, any>} template
 * @returns {{ body: string, sig: string }[]}
 */
export function signedEvents(orderIds, secret, tag, template) {
  return orderIds.map((orderId, i) => {
    const id = `${tag}${String(i).padStart(5, '0')}`;
    const ev = structuredClone(template);
    ev.id = `evt_${id}`;
    ev.created_at = Date.now();
    ev.object.id = `ch_${id}`;
    ev.object.request_id = orderId;
    ev.object.metadata = { orderId };
    ev.object.order.id = `ord_${id}`;
    ev.object.order.transaction = `tran_${id}`;
    ev.object.order.customer = `cust_${id}`;
    ev.object.customer.id = `cust_${id}`;
    const body = JSON.stringify(ev);
    return { body, sig: crypto.createHmac('sha256', secret).update(body).digest('hex') };
  });
}

/**
 * The `payments` run (SPEC-17 NFR-1, NFR-3) against this worktree's served test-class server: the fake Creem started
 * here (loopback) and registered through the `payments-config` door; the site record prepared through the `site`
 * door (pass product selected, `payments` and `pass` on); accounts signed in by email code (write probe, code door). Webhook: one real order per
 * event (`POST /api/checkout`), then signed events at the rate. Start: distinct signed-in accounts, the fake answers after 500 ms.
 * @param {Args} a @param {{ ports: { server: number }, redisDb: number }} wt
 */
async function runPayments(a, wt) {
  const port = wt.ports.server;
  const fakeMod = await import('../../fakes/creem/server.mjs');
  const fake = await fakeMod.startFakeCreem({ port: 0 });
  const control = (/** @type {Record<string, unknown>} */ knobs) =>
    fetch(`${fake.url}/_control/creem`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(knobs) });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    const clock = await presencePost(port, '/api/_test/clock', { at: Date.now(), speed: 1, frozen: false });
    if (clock.status !== 200) throw new Error(`clock door answered ${clock.status}`);
    const cfg = await presencePost(port, '/api/_test/payments-config', { fakeBase: fake.url, webhookUrl: `http://127.0.0.1:${port}/api/webhooks/creem` });
    if (cfg.status !== 200 || cfg.json.value?.creem !== 'on') throw new Error(`payments-config door answered ${cfg.status} (creem ${cfg.json.value?.creem}); run the server with the fake's CREEM_* values`);
    for (const body of [
      { action: 'reset' },
      { action: 'products', list: [{ key: 'pass', productId: FAKE_PRODUCT_ID, price: { amount: 700, currency: 'USD' } }] },
      { action: 'select', key: 'pass', productId: FAKE_PRODUCT_ID },
      { action: 'switch', key: 'payments', value: true, mode: 'manual' },
      { action: 'switch', key: 'pass', value: true, mode: 'manual' },
    ]) {
      const r = await presencePost(port, '/api/_test/site', body);
      if (r.status !== 200) throw new Error(`site door ${body.action} answered ${r.status} ${r.json.error?.code ?? ''}`);
    }
    const priceVersion = 1; // after the `reset` door the first selection has version 1

    /** Signed-in accounts (write probe + sign-in by email code); `startThem` also starts a pass checkout for each (an order per account). */
    const runNonce = crypto.randomBytes(4).toString('hex');
    const accounts = async (/** @type {number} */ count, /** @type {boolean} */ startThem) => {
      /** @type {string[]} */
      const cookies = [];
      /** @type {string[]} */
      const orders = [];
      // Prep starts come from one local client: batches of 8 stay under `checkout-start-ip` (10/min) and the counters
      // and the card-testing signal (20 new subjects / 10 min) are dropped between batches.
      const batch = startThem ? 8 : 25;
      for (let i = 0; i < count; i += batch) {
        clearGuestLimits(wt);
        if (startThem) {
          clearRateKeys(wt, '*rl:checkout-start*');
          clearRateKeys(wt, '*payments:card-testing*');
        }
        await Promise.all(
          Array.from({ length: Math.min(batch, count - i) }, async (_, j) => {
            const cookie = await signedInCookie(port, `k6-prep-${runNonce}-${i + j}@example.com`);
            cookies.push(cookie);
            if (!startThem) return;
            const body = { product: { kind: 'pass' }, returnPath: '/uk/pass', clientId: `k6-prep-${i + j}`, priceVersion, consent: { age18: true, immediateSupply: true, textVersion: PASS_TEXT_VERSION }, locale: 'uk' };
            const s = await presencePost(port, '/api/checkout', body, cookie);
            const id = s.json.value?.order?.id;
            if (s.status !== 200 || typeof id !== 'string') throw new Error(`checkout start answered ${s.status} ${s.json.error?.code ?? ''}`);
            orders.push(id);
          }),
        );
      }
      clearGuestLimits(wt);
      return { cookies, orders };
    };

    let failed = 0;
    for (const part of /** @type {('webhook' | 'start')[]} */ (a.parts)) {
      const count = paymentsCount(a, part);
      /** @type {ReturnType<typeof setInterval> | undefined} */
      let sweep;
      if (part === 'webhook') {
        await control({ slowMs: 0 });
        const { orders } = await accounts(count, true);
        const template = JSON.parse(fs.readFileSync(path.join(serverDir, '..', 'fakes', 'creem', 'fixtures', 'checkout-completed.synthetic.json'), 'utf8'));
        const events = signedEvents(orders, FAKE_WEBHOOK_SECRET, `k6${crypto.randomBytes(3).toString('hex')}`, template);
        fs.writeFileSync(path.join(tmp, 'events.json'), JSON.stringify(events), { mode: 0o600 });
        // `creem-webhook` is 600 a minute per client; a local run is one client, so its counters are dropped every 3 s.
        clearRateKeys(wt, '*rl:creem-webhook*');
        sweep = setInterval(() => clearRateKeys(wt, '*rl:creem-webhook*'), 3_000);
      } else {
        const { cookies } = await accounts(count + 3, false); // constant-arrival-rate may start 1-2 iterations over rate x duration
        fs.writeFileSync(path.join(tmp, 'subjects.json'), JSON.stringify(cookies), { mode: 0o600 });
        await control({ slowMs: 500 });
        // `checkout-start-ip` is 10 a minute per client (S17-01); a local run is one client, so its counters are dropped
        // every second (the start rate is 5/s).
        clearRateKeys(wt, '*rl:checkout-start*');
        // 50 new accounts from one client also trip the card-testing guard (20 new subjects / 10 min): its marks and the
        // tight row are dropped with them.
        sweep = setInterval(() => void clearRateKeysAsync(wt, ['*rl:checkout-start*', '*payments:card-testing*']), 1_000);
      }
      const env = paymentsEnv(a, port, part, priceVersion);
      const envFile = path.join(tmp, `${part}.env`);
      fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
      const args = buildDockerArgs({ scenario: a.scenario, script: part, loadDir: loadDirFor(a.scenario), dataDir: tmp, envFile, network: undefined, hostGateway: a.apiUrl === undefined });
      console.log(`k6 payments ${part}: ${env.RATE} for ${env.DURATION}, ${count} ${part === 'webhook' ? 'signed events' : 'subjects'}${part === 'start' ? ', fake slowMs 500' : ''} against ${env.API_URL}`);
      try {
        // async: the in-process fake Creem must keep answering while k6 runs (spawnSync would block its event loop)
        const r = await new Promise((resolve) => {
          const c = spawn('docker', args, { stdio: 'inherit', shell: false });
          c.on('exit', (status) => resolve({ status }));
          c.on('error', () => resolve({ status: 1 }));
        });
        if (r.status !== 0) failed = r.status ?? 1;
        console.log(`k6 payments ${part}: ${r.status === 0 ? 'thresholds passed' : `FAILED (exit ${r.status})`}`);
      } finally {
        if (sweep !== undefined) clearInterval(sweep);
        await control({ slowMs: 0 }).catch(() => undefined);
      }
    }
    process.exitCode = failed;
  } finally {
    await presencePost(port, '/api/_test/payments-config', { fakeBase: null }).catch(() => undefined);
    await fake.close().catch(() => undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * The `rating` run (SPEC-19 NFR-5) against this worktree's served test-class server: guests through the write probe, each
 * with the stamp of the event by the production path (a beat at m - 10 s, a claim at m + 20 s on the frozen clock); the
 * votes then run with the clock frozen at m + 20 s (the window is open). The clock goes back to real time afterwards.
 * @param {Args} a @param {{ ports: { server: number }, redisDb: number }} wt
 */
async function runRating(a, wt) {
  const port = wt.ports.server;
  const health = await presencePost(port, '/api/_test/presence/health', { eventId: a.event });
  /** @type {number[]} */
  const moments = health.json.value?.moments ?? [];
  const moment = moments[moments.length - 1];
  if (health.status !== 200 || moment === undefined) throw new Error(`presence-health door answered ${health.status} for ${a.event}`);
  const clockTo = async (/** @type {number} */ at) => {
    const r = await presencePost(port, '/api/_test/clock', { at, frozen: true });
    if (r.status !== 200) throw new Error(`clock door answered ${r.status}`);
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    await clockTo(moment - 10_000);
    /** @type {string[]} */
    const subjects = [];
    for (let i = 0; i < a.subjects; i += 50) {
      clearGuestLimits(wt);
      const batch = await Promise.all(
        Array.from({ length: Math.min(50, a.subjects - i) }, async () => {
          const r = await presencePost(port, '/api/_test/auth/write-probe', {});
          if (r.status !== 200 || r.cookie === '') throw new Error(`write-probe door answered ${r.status}`);
          const b = await presencePost(port, '/api/presence', { eventIds: [a.event], source: 'tv', openedAt: moment - 10_000 }, r.cookie);
          if (b.status !== 200) throw new Error(`first beat answered ${b.status} ${b.json.error?.code ?? ''}`);
          return r.cookie;
        }),
      );
      subjects.push(...batch);
    }
    await clockTo(moment + 20_000);
    for (let i = 0; i < subjects.length; i += 50) {
      clearGuestLimits(wt);
      await Promise.all(
        subjects.slice(i, i + 50).map(async (cookie) => {
          const c = await presencePost(port, '/api/me/stamps', { eventId: a.event, source: 'tv', at: moment + 20_000 }, cookie);
          if (c.status !== 200) throw new Error(`claim answered ${c.status} ${c.json.error?.code ?? ''}`);
        }),
      );
    }
    clearGuestLimits(wt);
    // `rating-vote-client` (S19-21) admits 10 distinct voters per event per client per hour and a local run is one client:
    // every subject casts a first vote here in batches of 8 (counter dropped before each), so the run itself only re-votes (free).
    for (let i = 0; i < subjects.length; i += 8) {
      clearRateKeys(wt, '*rl:rating-vote-client*');
      await Promise.all(
        subjects.slice(i, i + 8).map(async (cookie) => {
          const v = await presencePost(port, `/api/me/rating-votes/${a.event}`, { stars: 3 }, cookie, 'PUT');
          if (v.status !== 200) throw new Error(`admission vote answered ${v.status} ${v.json.error?.code ?? ''}`);
        }),
      );
    }
    clearRateKeys(wt, '*rl:rating-vote-client*');
    fs.writeFileSync(path.join(tmp, 'subjects.json'), JSON.stringify(subjects), { mode: 0o600 });
    const apiUrl = (a.apiUrl ?? `http://host.docker.internal:${port}`).replace(/\/+$/, '');
    const env = { API_URL: apiUrl, HOST_HEADER: `127.0.0.1:${new URL(apiUrl).port || String(port)}`, ORIGIN: PRESENCE_ORIGIN, EVENT_ID: a.event, RATE: a.rate, DURATION: a.duration, SUBJECTS_FILE: '/data/subjects.json' };
    const envFile = path.join(tmp, 'vote.env');
    fs.writeFileSync(envFile, envFileText(env), { mode: 0o600 });
    const args = buildDockerArgs({ scenario: a.scenario, loadDir: loadDirFor(a.scenario), dataDir: tmp, envFile, network: undefined, hostGateway: a.apiUrl === undefined });
    console.log(`k6 rating: ${env.RATE} for ${a.duration}, ${subjects.length} subjects, event ${a.event} (m=${new Date(moment).toISOString()}) against ${env.API_URL}`);
    const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
    console.log(`k6 rating: ${r.status === 0 ? 'thresholds passed' : `FAILED (exit ${r.status})`}`);
    process.exitCode = r.status ?? 1;
  } finally {
    await presencePost(port, '/api/_test/clock', { at: Date.now(), speed: 1, frozen: false }).catch(() => undefined);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const wt = resolveWorktree(serverDir, process.env);
  if (a.scenario === 'presence') return runPresence(a, wt);
  if (a.scenario === 'chat') return runChat(a, wt);
  if (a.scenario === 'payments') return runPayments(a, wt);
  if (a.scenario === 'rating') return runRating(a, wt);
  if (SERVER_SCENARIOS.includes(a.scenario)) return runModeration(a, wt.ports.server);
  const local = a.wsUrl === undefined;
  const prefix = a.prefix ?? (local ? wt.channelPrefix : '');
  const network = a.network ?? (local ? 't2f_default' : undefined);
  const apiKey =
    process.env.T2F_CENTRIFUGO_API_KEY ||
    ensureRealtimeSecrets(realtimeSecretsFile(serverDir, process.env)).T2F_CENTRIFUGO_API_KEY;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `t2f-k6-${crypto.randomBytes(4).toString('hex')}-`));
  try {
    /** @type {string | undefined} */
    let dataDir;
    let tokensFile = '';
    if (a.token !== 'anon') {
      const share = Number(a.token.slice('door:'.length));
      const count = Math.ceil(share * a.vus);
      const ttl = Math.min(4500, Math.ceil(toSeconds(a.ramp) + toSeconds(a.duration)) + 300);
      const tokens = count > 0 ? await fetchDoorTokens(wt.ports.server, count, ttl) : [];
      dataDir = tmp;
      fs.writeFileSync(path.join(tmp, 'tokens.json'), JSON.stringify(tokens), { mode: 0o600 });
      tokensFile = '/data/tokens.json';
    }
    const env = k6Env(a, prefix, {
      network,
      wsUrl: a.wsUrl ?? 'ws://centrifugo:8000/connection/websocket',
      apiUrl: a.apiUrl ?? 'http://centrifugo:8000',
      tokensFile,
    });
    const envFile = path.join(tmp, 'k6.env');
    fs.writeFileSync(envFile, envFileText({ ...env, API_KEY: apiKey }), { mode: 0o600 });
    const args = buildDockerArgs({ scenario: a.scenario, loadDir: loadDirFor(a.scenario), dataDir, envFile, network });
    console.log(`k6 ${a.scenario}: ${a.vus} connections, ramp ${a.ramp}, duration ${a.duration}, channels ${env.CHANNELS}`);
    const r = spawnSync('docker', args, { stdio: 'inherit', shell: false });
    process.exitCode = r.status ?? 1;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 2;
  });
}
