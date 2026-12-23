#!/usr/bin/env node
// Перевірка стану сайту ззовні (2026-12-22): кожна адреса з sitemap.xml хоста (усі мови) і їхні батьківські адреси
// (базові сторінки багатопоясних країн у sitemap не входять) мають віддавати сторінку того стану, який стоїть у KV.
//   node scripts/site/state-check.mjs <base> <prefest|festive> [--concurrency 4] [--also /about/,/uk/about/] [--no-parents] [--limit N]
// Приклад: node scripts/site/state-check.mjs https://rehearsal.time2fest.com festive
//
// Ознаки стану — у розмітці сторінки без <script> (дані RSC у скриптах не рахуються):
// - prefest: `<html … data-locale-status=…>` (layout передстарту, app/[locale]/layout.pl.tsx) — є на кожній його сторінці;
// - festive: `data-header-dock`, `data-footer-live` чи `data-live-announcer` (оболонка святкового сайту) і без ознаки prefest.
// Адреса з sitemap мусить дати 200; батьківська може дати 3xx (переадресація, як `/country/` → `/countries/`) — її пропускаємо.
// Вихід: 0 — усе збігається; 1 — є розбіжності; 2 — помилка запуску.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const FEST_MARKERS = ['data-header-dock', 'data-footer-live', 'data-live-announcer'];

/** Розмітка без `<script>…</script>`. */
export function stripScripts(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
}

/** Стан сторінки за розміткою: 'prefest' | 'festive' | 'unknown'. */
export function pageState(html) {
  const visible = stripScripts(html);
  const htmlTag = visible.match(/<html\b[^>]*>/i)?.[0] ?? '';
  const pre = /\sdata-locale-status\s*=/.test(htmlTag);
  const fest = FEST_MARKERS.some((m) => new RegExp(`\\s${m}(?:\\s*=|[\\s>/])`).test(visible));
  if (pre && !fest) return 'prefest';
  if (fest && !pre) return 'festive';
  return 'unknown';
}

/** Шляхи `<loc>` із sitemap (без хоста). */
export function sitemapPaths(xml) {
  const out = [];
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    try {
      out.push(new URL(m[1]).pathname);
    } catch {
      /* пропуск */
    }
  }
  return [...new Set(out)];
}

/** Батьківські адреси (`/uk/country/australia/sydney/` → `/uk/country/australia/`, `/uk/country/`), яких немає в списку. */
export function parentPaths(paths) {
  const have = new Set(paths);
  const out = new Set();
  for (const p of paths) {
    const parts = p.split('/').filter(Boolean);
    for (let i = parts.length - 1; i >= 1; i -= 1) {
      const parent = `/${parts.slice(0, i).join('/')}/`;
      if (!have.has(parent)) out.add(parent);
    }
  }
  return [...out].sort();
}

export function parseArgs(argv) {
  const pos = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').match(/^--(concurrency|also|limit)$/));
  const flag = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
  return {
    base: (pos[0] ?? '').replace(/\/+$/, ''),
    state: pos[1],
    concurrency: Math.min(4, Math.max(1, Number(flag('--concurrency', '4')) || 4)),
    also: (flag('--also', '') || '').split(',').map((s) => s.trim()).filter(Boolean),
    parents: !argv.includes('--no-parents'),
    limit: Number(flag('--limit', '0')) || 0,
  };
}

async function check(base, path, required, fetchImpl) {
  try {
    const res = await fetchImpl(`${base}${path}`, { redirect: 'manual', headers: { 'User-Agent': 't2f-state-check' } });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => undefined);
      return { path, status: res.status, state: 'redirect', location: res.headers.get('location'), required };
    }
    const body = await res.text();
    const title = body.match(/<title>([^<]*)/i)?.[1] ?? '';
    return { path, status: res.status, state: res.status === 200 ? pageState(body) : 'error', title, required };
  } catch (e) {
    return { path, status: 0, state: 'error', title: e instanceof Error ? e.message : String(e), required };
  }
}

/** Обхід з обмеженням паралельності. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/** Розбіжність для результату або null. */
export function mismatch(r, want) {
  if (r.state === 'redirect') return r.required ? `${r.path}: ${r.status} → ${r.location} (sitemap page must be 200)` : null;
  if (r.status !== 200) return `${r.path}: HTTP ${r.status} ${r.title ?? ''}`.trim();
  if (r.state !== want) return `${r.path}: ${r.state}, want ${want} — "${r.title}"`;
  return null;
}

export async function stateCheck({ base, state, concurrency = 4, also = [], parents = true, limit = 0, fetchImpl = fetch, log = () => {} }) {
  const sm = await fetchImpl(`${base}/sitemap.xml`);
  if (!sm.ok) throw new Error(`sitemap.xml: HTTP ${sm.status}`);
  let pages = sitemapPaths(await sm.text());
  if (limit) pages = pages.slice(0, limit);
  const extra = [...new Set([...(parents ? parentPaths(pages) : []), ...also])].filter((p) => !pages.includes(p));
  const jobs = [...pages.map((p) => [p, true]), ...extra.map((p) => [p, also.includes(p)])];
  log(`[state-check] ${base} want ${state}: ${pages.length} sitemap pages + ${extra.length} parent/extra paths, concurrency ${concurrency}`);
  let done = 0;
  const results = await pool(jobs, concurrency, async ([p, required]) => {
    const r = await check(base, p, required, fetchImpl);
    done += 1;
    if (done % 200 === 0) log(`[state-check] ${done}/${jobs.length}`);
    return r;
  });
  const mismatches = results.map((r) => mismatch(r, state)).filter((m) => m !== null);
  const count = (s) => results.filter((r) => r.state === s).length;
  return {
    checked: results.length,
    prefest: count('prefest'),
    festive: count('festive'),
    unknown: count('unknown'),
    redirects: count('redirect'),
    errors: count('error'),
    mismatches,
  };
}

async function main(argv) {
  const args = parseArgs(argv);
  if (!/^https?:\/\//.test(args.base) || !['prefest', 'festive'].includes(args.state)) {
    console.error('usage: node scripts/site/state-check.mjs <base> <prefest|festive> [--concurrency 4] [--also /a/,/b/] [--no-parents] [--limit N]');
    return 2;
  }
  const r = await stateCheck({ ...args, log: (l) => console.log(l) });
  console.log(
    `[state-check] checked ${r.checked}: prefest ${r.prefest}, festive ${r.festive}, unknown ${r.unknown}, redirects ${r.redirects}, errors ${r.errors}`,
  );
  if (r.mismatches.length) {
    console.log(`[state-check] MISMATCHES (${r.mismatches.length}):`);
    for (const m of r.mismatches) console.log(`  ${m}`);
    return 1;
  }
  console.log('[state-check] all pages match the state');
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`[state-check] ${e instanceof Error ? e.message : String(e)}`);
      process.exit(2);
    },
  );
}
