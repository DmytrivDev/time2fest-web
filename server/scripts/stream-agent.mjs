// @ts-check
/**
 * Client of the stream-search agent (SPEC-21a AC-34, NFR-5). Plain Node, no dependencies, same command on Windows and Linux:
 *   node server/scripts/stream-agent.mjs <channels | candidates [--state s] [--event e] [--cursor c]
 *                                        | propose (--video id | --channel id) [--event e] [--evidence url] [--note text]
 *                                        | propose --facebook url --event e --evidence url [--city name] [--start ISO time] [--note text]
 *                                        | gaps [--hours N] | review-queue | picture --video id
 *                                        | verdict --video id --verdict fit|not|unsure --picture frame|cover|unclear
 *                                          --confidence 0..1 --shows text [--city name]
 *                                        | run>
 * Reads ONLY T2F_STREAM_AGENT_BASE_URL, T2F_STREAM_AGENT_KEY, T2F_STREAM_AGENT_ACCESS_CLIENT_ID and
 * T2F_STREAM_AGENT_ACCESS_CLIENT_SECRET from the environment. The values are never printed: a failure names the
 * variable, or the server's error code (reason, retryAfterMs), nothing else. Prints the JSON `value` of a good answer.
 * `T2F_STREAM_AGENT_AUTH=proxy` (Anthropic's cloud): the agent key is neither needed nor read; the proxy of
 * HTTPS_PROXY adds it to the request (one secret per host). The two ACCESS values are sent when they are set: alone they
 * open nothing. Node's fetch ignores that variable by itself, so the command starts itself again
 * with NODE_USE_ENV_PROXY=1, or uses curl on an older Node.
 * Exit codes: 0 ok, 1 refused or unreachable, 2 usage error or a missing variable.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ENV_NAMES = /** @type {const} */ ([
  'T2F_STREAM_AGENT_BASE_URL',
  'T2F_STREAM_AGENT_KEY',
  'T2F_STREAM_AGENT_ACCESS_CLIENT_ID',
  'T2F_STREAM_AGENT_ACCESS_CLIENT_SECRET',
]);
/** The variables whose values must never leave the PC in a request argument (S21-02). */
export const SECRET_ENV_NAMES = /** @type {const} */ ([
  'T2F_STREAM_AGENT_KEY',
  'T2F_STREAM_AGENT_ACCESS_CLIENT_ID',
  'T2F_STREAM_AGENT_ACCESS_CLIENT_SECRET',
]);

/** Relative to the web root; `run` reads it and passes it by stdin, the session never reads files. */
export const PROMPT_FILE = 'agents/stream-search/prompt.md';
export const RUN_LIMIT_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 30_000;
/** How the prompt names this client; `run` replaces it with the absolute command. */
export const PROMPT_SELF = 'node server/scripts/stream-agent.mjs';
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const WEB_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..', '..');

/**
 * The client as the launched session must call it: absolute path (the session runs in an empty temp cwd), forward slashes.
 * @param {string} scriptPath
 */
export function selfCommand(scriptPath) {
  return `node "${scriptPath.replace(/\\/g, '/')}"`;
}

/**
 * The only tools the launched session may use: this client's three commands and opening web pages.
 * @param {string} self
 */
export function allowedTools(self) {
  return [`Bash(${self} channels)`, `Bash(${self} candidates *)`, `Bash(${self} propose *)`, 'WebFetch'];
}

/** Denied even though WebFetch is allowed (S21-05): YouTube pages (API policy) and services on the owner's PC. */
export const DISALLOWED_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Edit',
  'Write',
  'NotebookEdit',
  'WebSearch',
  'Task',
  'WebFetch(domain:youtube.com)',
  'WebFetch(domain:www.youtube.com)',
  'WebFetch(domain:m.youtube.com)',
  'WebFetch(domain:music.youtube.com)',
  'WebFetch(domain:youtu.be)',
  'WebFetch(domain:localhost)',
  'WebFetch(domain:127.0.0.1)',
  'WebFetch(domain:[::1])',
  'WebFetch(domain:0.0.0.0)',
];

/**
 * Pure: the argv of the `claude` process for `run` (S21-01). The prompt goes by stdin. Only Bash and WebFetch exist
 * in the session; no MCP servers, no user/project/local settings (so no hooks, plugins, permission rules from them).
 * @param {string} [self]
 * @returns {string[]}
 */
export function buildRunArgv(self = selfCommand(SCRIPT_PATH)) {
  return [
    '-p',
    '--input-format',
    'text',
    '--tools',
    'Bash,WebFetch',
    '--allowedTools',
    allowedTools(self).join(','),
    '--disallowedTools',
    DISALLOWED_TOOLS.join(','),
    '--permission-mode',
    'dontAsk',
    '--setting-sources',
    '',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
  ];
}

/**
 * The prompt with the client named by its absolute command.
 * @param {string} text
 * @param {string} self
 */
export function promptFor(text, self) {
  return text.split(PROMPT_SELF).join(self);
}

/**
 * Resolves the claude executable without a shell (S21-04). On Windows the npm shim `claude.cmd` cannot be spawned
 * without a shell, so it finds `claude.exe` on PATH or the binary the shim points to.
 * @param {NodeJS.Platform} platform
 * @param {string | undefined} pathVar
 * @param {(p: string) => boolean} [exists]
 * @returns {string | undefined}
 */
export function resolveClaude(platform, pathVar, exists = existsSync) {
  if (platform !== 'win32') return 'claude';
  const dirs = (pathVar ?? '').split(';').filter(Boolean);
  for (const d of dirs) {
    const exe = path.win32.join(d, 'claude.exe');
    if (exists(exe)) return exe;
    if (exists(path.win32.join(d, 'claude.cmd'))) {
      const bin = path.win32.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
      if (exists(bin)) return bin;
    }
  }
  return undefined;
}

/**
 * The value of a secret variable inside any argument (S21-02): the agent may have been steered to expand `$T2F_...`.
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 */
export function holdsSecret(argv, env) {
  const values = SECRET_ENV_NAMES.map((n) => env[n]).filter((v) => typeof v === 'string' && v.length > 0);
  return argv.some((a) => values.some((v) => a.includes(/** @type {string} */ (v))));
}

/**
 * @param {string[]} argv
 * @param {string[]} flags allowed `--name value` flags
 * @returns {{ f: Record<string, string>, error?: string }}
 */
function parseFlags(argv, flags) {
  /** @type {Record<string, string>} */
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i] ?? '';
    if (!a.startsWith('--') || !flags.includes(a.slice(2))) return { f: out, error: `unknown argument ${a}` };
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) return { f: out, error: `${a} needs a value` };
    out[a.slice(2)] = v;
    i += 1;
  }
  return { f: out };
}

/**
 * A Facebook live: the server reads the address, knows nothing else about it and asks the owner.
 * @param {Record<string, string>} f
 * @returns {{ method: 'POST', path: string, body: Record<string, string> } | { error: string }}
 */
function facebookRequest(f) {
  if (/^(https?:\/\/)?(www\.)?fb\.watch\//i.test(f.facebook ?? '')) {
    return { error: 'a short fb.watch link does not tell the video: give the full address, https://www.facebook.com/<page>/videos/<number>' };
  }
  if (!f.event || !f.evidence) return { error: '--facebook needs --event and --evidence' };
  /** @type {Record<string, string>} */
  const body = { facebookUrl: f.facebook ?? '', eventId: f.event, evidenceUrl: f.evidence };
  if (f.city) body.city = f.city;
  if (f.start) {
    const at = Date.parse(f.start);
    if (!Number.isFinite(at) || !/(Z|[+-]\d\d:\d\d)$/.test(f.start)) return { error: '--start is a time with its zone, like 2026-12-31T22:30:00Z' };
    body.startsAt = new Date(at).toISOString();
  }
  if (f.note) body.note = f.note;
  return { method: 'POST', path: '/cms-api/stream-agent/candidates', body };
}

/**
 * @param {string[]} argv
 * @returns {{ method: 'GET' | 'POST', path: string, query?: Record<string, string>, body?: Record<string, string | number> } | { error: string }}
 */
export function buildRequest(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'channels') {
    return rest.length ? { error: 'channels takes no arguments' } : { method: 'GET', path: '/cms-api/stream-agent/channels' };
  }
  if (cmd === 'candidates') {
    const { f, error } = parseFlags(rest, ['state', 'event', 'cursor']);
    if (error) return { error };
    /** @type {Record<string, string>} */
    const query = {};
    if (f.state) query.state = f.state;
    if (f.event) query.eventId = f.event;
    if (f.cursor) query.cursor = f.cursor;
    return { method: 'GET', path: '/cms-api/stream-agent/candidates', query };
  }
  if (cmd === 'propose') {
    const { f, error } = parseFlags(rest, ['video', 'channel', 'facebook', 'event', 'evidence', 'note', 'city', 'start']);
    if (error) return { error };
    if ([f.video, f.channel, f.facebook].filter(Boolean).length !== 1) return { error: 'propose needs exactly one of --video, --channel, --facebook' };
    if (f.facebook) return facebookRequest(f);
    if (f.city || f.start) return { error: '--city and --start go with --facebook only' };
    /** @type {Record<string, string>} */
    const body = f.video ? { videoId: f.video } : { channelId: f.channel ?? '' };
    if (f.event) body.eventId = f.event;
    if (f.evidence) body.evidenceUrl = f.evidence;
    if (f.note) body.note = f.note;
    return { method: 'POST', path: '/cms-api/stream-agent/candidates', body };
  }
  if (cmd === 'gaps') {
    const { f, error } = parseFlags(rest, ['hours']);
    if (error) return { error };
    return { method: 'GET', path: '/cms-api/stream-agent/gaps', ...(f.hours ? { query: { hours: f.hours } } : {}) };
  }
  if (cmd === 'review-queue') {
    return rest.length ? { error: 'review-queue takes no arguments' } : { method: 'GET', path: '/cms-api/stream-agent/review-queue' };
  }
  if (cmd === 'verdict') {
    const names = ['video', 'verdict', 'picture', 'confidence', 'shows'];
    const { f, error } = parseFlags(rest, [...names, 'city']);
    if (error) return { error };
    const absent = names.filter((n) => !f[n]);
    if (absent.length) return { error: `verdict needs ${absent.map((n) => `--${n}`).join(', ')}` };
    const confidence = Number(f.confidence);
    if (!(confidence >= 0 && confidence <= 1)) return { error: '--confidence is a number from 0 to 1' };
    return {
      method: 'POST',
      path: '/cms-api/stream-agent/verdict',
      body: { videoId: f.video ?? '', verdict: f.verdict ?? '', picture: f.picture ?? '', confidence, shows: f.shows ?? '', ...(f.city ? { city: f.city } : {}) },
    };
  }
  return { error: 'usage: channels | candidates | propose | gaps | review-queue | picture | verdict | run' };
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PICTURE_HOST = 'https://i.ytimg.com';
const PICTURE_MAX_BYTES = 1_500_000;

/** YouTube marks a picture with the second it was made: earlier than the start of the broadcast = a cover. */
export function madeAt(/** @type {string | null} */ etag) {
  const s = Number(/^"?(\d{10})"?$/.exec(etag ?? '')?.[1] ?? NaN);
  return Number.isFinite(s) ? new Date(s * 1000).toISOString() : null;
}

/**
 * `picture --video <id>`: the picture of a stream, large or else small, into a new file of the temp folder. One
 * host, no request header of ours. Prints `{ videoId, path, size, madeAt }`.
 * @param {string[]} argv
 * @param {typeof fetch} fetchImpl
 * @param {{ out: (s: string) => void, err: (s: string) => void }} io
 */
async function picture(argv, fetchImpl, io) {
  const { f, error } = parseFlags(argv, ['video']);
  const id = f.video ?? '';
  if (error || !VIDEO_ID.test(id)) {
    io.err(`${error ?? 'picture needs --video <11 characters>'}\n`);
    return 2;
  }
  for (const size of ['hq720_live', 'hqdefault_live']) {
    try {
      const res = await fetchImpl(`${PICTURE_HOST}/vi/${id}/${size}.jpg`, { redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      const bytes = Buffer.from(await res.arrayBuffer());
      if (!res.ok || bytes.length > PICTURE_MAX_BYTES || bytes[0] !== 0xff || bytes[1] !== 0xd8) continue;
      const file = path.join(tmpdir(), `t2f-${id}-${Date.now()}.jpg`);
      writeFileSync(file, bytes, { flag: 'wx' });
      io.out(`${JSON.stringify({ videoId: id, path: file, size: size === 'hq720_live' ? 'large' : 'small', madeAt: madeAt(res.headers.get('etag')) })}\n`);
      return 0;
    } catch {
      /* the next size */
    }
  }
  io.err(`${JSON.stringify({ code: 'no-picture' })}\n`);
  return 1;
}

/** The agent key is added by the proxy (Anthropic's cloud), this process never has it. */
export const isProxyAuth = (/** @type {Record<string, string | undefined>} */ env) => env.T2F_STREAM_AGENT_AUTH === 'proxy';

/**
 * How requests go through HTTPS_PROXY in the proxy mode: `direct` (nothing to do), `restart` with NODE_USE_ENV_PROXY=1,
 * or `curl` on a Node without that switch (before 22.21 and 24.0).
 * @param {Record<string, string | undefined>} env
 * @param {string} version `process.versions.node`
 * @returns {'direct' | 'restart' | 'curl'}
 */
export function proxyWay(env, version) {
  if (!isProxyAuth(env)) return 'direct';
  const [major = 0, minor = 0] = version.split('.').map(Number);
  if (major < 22 || major === 23 || (major === 22 && minor < 21)) return 'curl';
  return env.NODE_USE_ENV_PROXY === '1' ? 'direct' : 'restart';
}

/**
 * The part of `fetch` this client uses, through curl (it honours HTTPS_PROXY). The body goes by stdin.
 * @param {string | URL} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: string }} [init]
 */
async function curlFetch(url, init = {}) {
  const args = ['--silent', '--max-time', String(REQUEST_TIMEOUT_MS / 1000), '--proto', '=https,http', '--request', init.method ?? 'GET', '--write-out', '\n%{http_code}'];
  for (const [k, v] of Object.entries(init.headers ?? {})) args.push('--header', `${k}: ${v}`);
  if (init.body !== undefined) args.push('--data-binary', '@-');
  const child = spawn('curl', [...args, '--', String(url)], { stdio: ['pipe', 'pipe', 'ignore'], shell: false });
  child.stdin.on('error', () => {});
  child.stdin.end(init.body ?? '');
  /** @type {Buffer[]} */
  const chunks = [];
  child.stdout.on('data', (c) => chunks.push(c));
  const code = await new Promise((resolve, reject) => child.on('error', reject).on('close', resolve));
  if (code !== 0) throw new Error('curl');
  const all = Buffer.concat(chunks);
  const cut = all.lastIndexOf(10);
  const status = Number(all.subarray(cut + 1).toString());
  const body = all.subarray(0, cut);
  return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(body.toString('utf8')), arrayBuffer: async () => body };
}

/**
 * @typedef {{ argv: string[], cwd: string, input: string }} RunSpec
 * @typedef {(spec: RunSpec) => { on: Function, kill?: Function }} SpawnImpl
 */

/**
 * @param {Record<string, string | undefined>} env
 * @param {(s: string) => void} err
 * @param {SpawnImpl} [spawnImpl]
 * @returns {Promise<number>}
 */
function runClaude(env, err, spawnImpl) {
  const self = selfCommand(SCRIPT_PATH);
  const argv = buildRunArgv(self);
  let input;
  try {
    input = promptFor(readFileSync(path.join(WEB_ROOT, PROMPT_FILE), 'utf8'), self);
  } catch {
    err(`cannot read ${PROMPT_FILE}\n`);
    return Promise.resolve(2);
  }
  // An empty directory outside the repository: nothing for the session to read, no CLAUDE.md or project settings.
  const cwd = mkdtempSync(path.join(tmpdir(), 't2f-stream-agent-'));
  const cleanup = () => {
    try {
      rmSync(cwd, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  };
  /** @type {any} */
  let child;
  if (spawnImpl) child = spawnImpl({ argv, cwd, input });
  else {
    const exe = resolveClaude(process.platform, process.env.PATH ?? process.env.Path);
    if (!exe) {
      cleanup();
      err('claude executable not found on PATH\n');
      return Promise.resolve(2);
    }
    child = spawn(exe, argv, { cwd, stdio: ['pipe', 'inherit', 'inherit'], env: { ...process.env, ...env }, shell: false });
    child.stdin?.end(input);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => child.kill?.(), RUN_LIMIT_MS);
    child.on('error', () => {
      clearTimeout(timer);
      cleanup();
      resolve(1);
    });
    child.on('close', (/** @type {number | null} */ code) => {
      clearTimeout(timer);
      cleanup();
      resolve(code === 0 ? 0 : 1);
    });
  });
}

/**
 * @param {string[]} argv arguments after the script name
 * @param {Record<string, string | undefined>} env
 * @param {typeof fetch} fetchImpl
 * @param {{ out: (s: string) => void, err: (s: string) => void, spawnImpl?: SpawnImpl }} io
 * @returns {Promise<number>} exit code
 */
export async function main(argv, env, fetchImpl, io) {
  const { out, err } = io;
  const usage = (/** @type {string} */ message) => {
    err(`${message}\n`);
    return 2;
  };
  const proxy = isProxyAuth(env);
  const missing = (proxy ? ['T2F_STREAM_AGENT_BASE_URL'] : ENV_NAMES).filter((n) => !env[n]);
  if (missing.length) return usage(`missing environment: ${missing.join(', ')}`);
  if (argv[0] === 'run') return argv.length === 1 ? runClaude(env, err, io.spawnImpl) : usage('run takes no arguments');
  // Never send a secret's value to the server, never echo it (S21-02).
  if (holdsSecret(argv, env)) return usage('refused: an argument holds the value of a secret variable');
  if (argv[0] === 'picture') return picture(argv.slice(1), fetchImpl, io);
  const req = buildRequest(argv);
  if ('error' in req) return usage(req.error);

  let url;
  try {
    url = new URL(req.path, /** @type {string} */ (env.T2F_STREAM_AGENT_BASE_URL));
  } catch {
    return usage('T2F_STREAM_AGENT_BASE_URL is not a valid URL');
  }
  for (const [k, v] of Object.entries(req.query ?? {})) url.searchParams.set(k, v);
  /** @type {Record<string, string>} */
  const headers = { Accept: 'application/json' };
  if (!proxy) headers.Authorization = `admins API-Key ${env.T2F_STREAM_AGENT_KEY}`;
  if (env.T2F_STREAM_AGENT_ACCESS_CLIENT_ID) headers['CF-Access-Client-Id'] = env.T2F_STREAM_AGENT_ACCESS_CLIENT_ID;
  if (env.T2F_STREAM_AGENT_ACCESS_CLIENT_SECRET) headers['CF-Access-Client-Secret'] = env.T2F_STREAM_AGENT_ACCESS_CLIENT_SECRET;
  if (req.body) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetchImpl(url, {
      method: req.method,
      headers,
      body: req.body ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    /** @type {any} */
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* not JSON */
    }
    if (res.ok && json && json.ok === true) {
      out(`${JSON.stringify(json.value)}\n`);
      return 0;
    }
    // Only the code, the reason word and retryAfterMs: never the body, which a proxy could fill with anything.
    const e = json && typeof json === 'object' && json.error && typeof json.error === 'object' ? json.error : {};
    const code = typeof e.code === 'string' && /^[a-z-]{1,40}$/.test(e.code) ? e.code : `http-${res.status}`;
    const retry = typeof e.retryAfterMs === 'number' ? e.retryAfterMs : undefined;
    const reason = typeof e.reason === 'string' && /^[a-z-]{1,40}$/.test(e.reason) ? e.reason : undefined;
    err(`${JSON.stringify({ code, ...(reason ? { reason } : {}), ...(retry === undefined ? {} : { retryAfterMs: retry }) })}\n`);
    return 1;
  } catch {
    err(`${JSON.stringify({ code: 'unreachable' })}\n`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const argv = process.argv.slice(2);
  const way = proxyWay(process.env, process.versions.node);
  if (way === 'restart') {
    const child = spawn(process.execPath, [SCRIPT_PATH, ...argv], { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' }, shell: false });
    process.exitCode = await new Promise((resolve) => child.on('error', () => resolve(1)).on('close', (code) => resolve(code ?? 1)));
  } else {
    process.exitCode = await main(argv, process.env, way === 'curl' ? /** @type {any} */ (curlFetch) : fetch, {
      out: (s) => process.stdout.write(s),
      err: (s) => process.stderr.write(s),
    });
  }
}
