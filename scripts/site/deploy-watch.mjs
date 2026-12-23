#!/usr/bin/env node
// @ts-check
// Сторож викладання (2026-12-23): поки йде `deploy:site`, по колу запитує сторінки хоста й УСІ їхні `/_next/static`
// (скрипти, стилі, шрифти зі стилів) і рахує відповіді не-200. Доказ, що двокрокове викладання не дає 404 на шматках.
//   node scripts/site/deploy-watch.mjs [--origin https://rehearsal.time2fest.com] [--pages /,/uk/]
//                                      [--duration 900] [--interval 2] [--log <file.jsonl>] [--until-file <path>]
// --until-file: зупинитися, щойно файл з'явиться (кінець викладання в workflow), і підбити підсумок.
// --builds <a,b>: збірки, між якими йде викладання (record.json чи тека пакета); мітка сторінки тоді — package-id тієї
// збірки, де є ВСІ її шматки й стилі (`pkg:<sha12>`, обидві — `pkg:a+b`); без них — `set:<хеш>` повного набору.
// Код виходу: 0 — жодного не-200 на шматках і сторінках; 1 — були; 2 — помилка аргументів.
// Нічого не змінює: лише GET.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { servedFiles, staticRefs } from './deploy-steps.mjs';
import { PACKAGE_ID_FILE, walk } from './package-id.mjs';

export const DEFAULT_ORIGIN = 'https://rehearsal.time2fest.com';

/**
 * @typedef {{ origin: string, pages: string[], durationS: number, intervalS: number, logFile: string | null, untilFile: string | null, builds: string[] }} WatchArgs
 * @typedef {{ id: string, files: Set<string> }} KnownBuild
 * @typedef {{ t: string, page: string, build: string | null, url: string, status: number }} Miss
 */

/** @param {string[]} argv @returns {WatchArgs} */
export function parseArgs(argv) {
  const valued = ['--origin', '--pages', '--duration', '--interval', '--log', '--until-file', '--builds'];
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (!valued.includes(a)) throw new Error(`unknown argument: ${a}`);
    if (!argv[i + 1] || String(argv[i + 1]).startsWith('--')) throw new Error(`${a} needs a value`);
    i += 1;
  }
  const val = (/** @type {string} */ n) => (argv.includes(n) ? String(argv[argv.indexOf(n) + 1]) : undefined);
  const origin = (val('--origin') ?? DEFAULT_ORIGIN).replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error(`--origin must be like https://host, got ${origin}`);
  const pages = (val('--pages') ?? '/,/uk/').split(',').map((p) => p.trim()).filter(Boolean);
  if (!pages.length || pages.some((p) => !p.startsWith('/'))) throw new Error('--pages: comma-separated paths starting with /');
  const num = (/** @type {string} */ n, /** @type {number} */ d) => {
    const v = val(n);
    if (v === undefined) return d;
    const x = Number(v);
    if (!Number.isFinite(x) || x <= 0) throw new Error(`${n} must be a positive number`);
    return x;
  };
  return { origin, pages, durationS: num('--duration', 900), intervalS: num('--interval', 2), logFile: val('--log') ?? null, untilFile: val('--until-file') ?? null, builds: (val('--builds') ?? '').split(',').filter(Boolean) };
}

/**
 * Збірка для міток: `record.json` викладання (власні + перенесені файли) чи тека пакета.
 * @param {string} spec
 * @returns {KnownBuild}
 */
export function loadBuild(spec) {
  if (statSync(spec).isDirectory()) {
    const id = (() => {
      try {
        return String(JSON.parse(readFileSync(join(spec, PACKAGE_ID_FILE), 'utf8')).sha256);
      } catch {
        return spec;
      }
    })();
    return { id, files: new Set(walk(spec)) };
  }
  const rec = JSON.parse(readFileSync(spec, 'utf8'));
  return { id: String(rec.packageId.sha256), files: new Set(servedFiles(rec).keys()) };
}

/**
 * Мітка збірки сторінки — за ПОВНИМ набором її `/_next/static` (скрипти й стилі), не за одним файлом: однаковий за
 * вмістом CSS буває в кількох збірках. Відомі збірки (`builds`) — мітка `pkg:<sha12>` тієї, де є всі шматки сторінки
 * (`pkg:a+b`, якщо в обох; `set:<хеш>?`, якщо в жодній); інакше `set:<8 hex>` відсортованого набору.
 * @param {string[]} refs
 * @param {KnownBuild[]} [builds]
 */
export function buildIdOf(refs, builds = []) {
  const set = [...new Set(refs)].sort();
  if (!set.length) return null;
  const tag = `set:${createHash('sha256').update(set.join('\n')).digest('hex').slice(0, 8)}`;
  if (!builds.length) return tag;
  const rels = set.map((r) => r.replace(/^\//, ''));
  const owners = builds.filter((b) => rels.every((r) => b.files.has(r))).map((b) => b.id.slice(0, 12));
  return owners.length ? `pkg:${owners.join('+')}` : `${tag}?`;
}

/**
 * @param {typeof globalThis.fetch} fetch
 * @param {string} url
 * @returns {Promise<{ status: number, text: string | null }>}
 */
async function get(fetch, url, wantText = false) {
  try {
    const r = await fetch(url, { headers: { 'user-agent': 't2f-deploy-watch', 'cache-control': 'no-cache' }, redirect: 'follow' });
    if (wantText && r.status === 200) return { status: r.status, text: await r.text() };
    await r.arrayBuffer().catch(() => null);
    return { status: r.status, text: null };
  } catch {
    return { status: 0, text: null };
  }
}

/**
 * Один обхід: кожна сторінка, усі її `/_next/static`, а для `.css` — ще й `url(/_next/static/…)` з тіла.
 * @param {{ fetch: typeof globalThis.fetch, origin: string, pages: string[], now?: () => Date, builds?: KnownBuild[] }} o
 * @returns {Promise<{ requests: number, misses: Miss[], builds: Record<string, string | null> }>}
 */
export async function watchRound(o) {
  const now = o.now ?? (() => new Date());
  /** @type {Miss[]} */
  const misses = [];
  /** @type {Record<string, string | null>} */
  const builds = {};
  let requests = 0;
  for (const page of o.pages) {
    const p = await get(o.fetch, `${o.origin}${page}`, true);
    requests += 1;
    if (p.status !== 200 || p.text === null) {
      misses.push({ t: now().toISOString(), page, build: null, url: page, status: p.status });
      builds[page] = null;
      continue;
    }
    const refs = staticRefs(p.text);
    const build = buildIdOf(refs, o.builds);
    builds[page] = build;
    const queue = [...refs];
    const seen = new Set(queue);
    await Promise.all(
      Array.from({ length: Math.min(8, queue.length) }, async () => {
        for (let u = queue.shift(); u !== undefined; u = queue.shift()) {
          const r = await get(o.fetch, `${o.origin}${u}`, u.endsWith('.css'));
          requests += 1;
          if (r.status !== 200) misses.push({ t: now().toISOString(), page, build, url: u, status: r.status });
          if (r.text) {
            for (const inner of staticRefs(r.text)) {
              if (!seen.has(inner)) {
                seen.add(inner);
                queue.push(inner);
              }
            }
          }
        }
      }),
    );
  }
  return { requests, misses, builds };
}

/**
 * Підсумок: кількість обходів, запитів, промахів і унікальні адреси з першим/останнім часом.
 * @param {{ requests: number, misses: Miss[] }[]} rounds
 */
export function summarize(rounds) {
  /** @type {Map<string, { url: string, statuses: Set<number>, count: number, first: string, last: string, pages: Set<string>, builds: Set<string> }>} */
  const byUrl = new Map();
  let requests = 0;
  let misses = 0;
  for (const r of rounds) {
    requests += r.requests;
    for (const m of r.misses) {
      misses += 1;
      const e = byUrl.get(m.url) ?? { url: m.url, statuses: new Set(), count: 0, first: m.t, last: m.t, pages: new Set(), builds: new Set() };
      e.statuses.add(m.status);
      e.count += 1;
      e.last = m.t;
      e.pages.add(m.page);
      if (m.build) e.builds.add(m.build);
      byUrl.set(m.url, e);
    }
  }
  const urls = [...byUrl.values()].map((e) => ({ ...e, statuses: [...e.statuses], pages: [...e.pages], builds: [...e.builds] }));
  return { rounds: rounds.length, requests, misses, notFound: urls.filter((u) => u.statuses.includes(404)).length, urls };
}

/**
 * @param {string[]} argv
 * @param {{ fetch?: typeof globalThis.fetch, log?: (s: string) => void, sleep?: (ms: number) => Promise<unknown>, now?: () => number }} [deps]
 */
export async function runWatch(argv, deps = {}) {
  const log = deps.log ?? ((s) => console.log(s));
  const fetch = deps.fetch ?? globalThis.fetch;
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  /** @type {WatchArgs} */
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    log(`deploy-watch — ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  log(`deploy-watch — ${args.origin} ${args.pages.join(' ')} every ${args.intervalS} s for ${args.durationS} s`);
  /** @type {KnownBuild[]} */
  let builds;
  try {
    builds = args.builds.map(loadBuild);
  } catch (e) {
    log(`deploy-watch — --builds: ${e instanceof Error ? e.message : e}`);
    return 2;
  }
  if (builds.length) log(`deploy-watch — labels by package: ${builds.map((b) => b.id.slice(0, 12)).join(', ')}`);
  const start = now();
  const rounds = [];
  /** @type {Record<string, string | null>} */
  let lastBuilds = {};
  while (now() - start < args.durationS * 1000 && !(args.untilFile && existsSync(args.untilFile))) {
    const t0 = now();
    const r = await watchRound({ fetch, origin: args.origin, pages: args.pages, now: () => new Date(now()), builds });
    rounds.push(r);
    const changed = JSON.stringify(r.builds) !== JSON.stringify(lastBuilds);
    lastBuilds = r.builds;
    const stamp = new Date(t0).toISOString().slice(11, 19);
    if (r.misses.length || changed) {
      const b = Object.entries(r.builds).map(([p, id]) => `${p}=${id ?? '?'}`).join(' ');
      log(`${stamp} ${r.requests} req, ${r.misses.length} not 200 [${b}]`);
      for (const m of r.misses) log(`  ${m.status} ${m.url} (page ${m.page}, build ${m.build ?? '?'})`);
    }
    if (args.logFile) appendFileSync(args.logFile, `${JSON.stringify({ t: new Date(t0).toISOString(), ...r })}\n`);
    const left = args.intervalS * 1000 - (now() - t0);
    if (left > 0) await sleep(left);
  }
  const s = summarize(rounds);
  log(`\ndeploy-watch — ${s.rounds} rounds, ${s.requests} requests, ${s.misses} not 200 (${s.notFound} URLs with 404)`);
  for (const u of s.urls) log(`  ${u.statuses.join('/')} ×${u.count} ${u.url} ${u.first.slice(11, 19)}–${u.last.slice(11, 19)} pages ${u.pages.join(',')} builds ${u.builds.join(',')}`);
  return s.misses ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(await runWatch(process.argv.slice(2)));
}
