// @ts-check
// Запис живої збірки хоста для викладання з GitHub Actions (2026-12-23). Це той самий `record.json`, що лишає
// `deploy-site.mjs` в `out-deploy/<env>/`, з `assets` — хеш ассета wrangler і розмір кожного файлу. З ним раннер не
// качає живу збірку: `deploy-site.mjs --previous-<env>-record` робить теку-заглушки і звіряє запис із хостом.
//   node scripts/site/live-record.mjs --make <dir> --env production --worker-commit <sha> --out <file>
//       запис із готової теки (напр. передстартової збірки, що зараз на time2fest.com)
//   node scripts/site/live-record.mjs --check <record.json> --env <rehearsal|production>
//       код 0 — запис повний і хост віддає його пакет (решту перевіряє deploy-site)
//   node scripts/site/live-record.mjs --add-wrangler-reads <record.json> --from <dir> --env <rehearsal|production>
//       дописує в запис справжні байти файлів, які wrangler читає сам (`WRANGLER_READS`: `_redirects`, `_headers`,
//       `.assetsignore`), з теки тієї самої збірки; кожен файл — той самий розмір, sha256 і хеш ассета, що в записі
//       (2026-12-23, run 51443869889: заглушка `_redirects` з правами 000 — EACCES у wrangler)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECORD_VERSION, WRANGLER_READS, assetsOf, servedFiles, wranglerReadsOf } from './deploy-steps.mjs';
import { assetHash, hashDir, openHashStore, saveStore } from './hash-store.mjs';
import { PACKAGE_ID_FILE, packageHash, readPackageId } from './package-id.mjs';

const ORIGINS = { rehearsal: 'https://rehearsal.time2fest.com', production: 'https://time2fest.com' };

/**
 * @typedef {import('./deploy-steps.mjs').LiveRecord} LiveRecord
 */

/**
 * Запис із теки збірки.
 * @param {string} dir
 * @param {{ env: 'rehearsal' | 'production', workerCommit: string }} o
 * @returns {Promise<LiveRecord>}
 */
export async function makeRecord(dir, o) {
  await hashDir(dir);
  /** @type {Map<string, string>} */
  const files = new Map();
  const h = packageHash(dir, { fileHashes: files });
  const id = readPackageId(dir);
  if (id && (id.sha256 !== h.hash || id.files !== h.files)) throw new Error(`${dir}: ${PACKAGE_ID_FILE} does not match the files`);
  const packageId = id ?? { commit: 'unknown', dirty: false, builtAt: '', files: h.files, sha256: h.hash };
  const worker = existsSync(join(dir, '__fest', 'index.html')) ? 'edge' : 'prelaunch';
  return {
    version: RECORD_VERSION,
    env: o.env,
    worker,
    step: 0,
    deployedAt: '',
    packageId,
    files: Object.fromEntries(files),
    carried: [],
    workerCommit: o.workerCommit,
    assets: assetsOf(dir, files.keys()),
    wranglerReads: wranglerReadsOf(dir, files.keys()),
    history: [],
  };
}

/**
 * Дописує в запис справжні байти файлів `WRANGLER_READS`, які він віддає, з теки тієї самої збірки. Кожен — той самий
 * розмір, sha256 і хеш ассета, що в записі; розбіжність чи відсутній файл — помилка, запис не змінюється.
 * @param {LiveRecord} rec
 * @param {string} dir
 * @returns {{ ok: true, rec: LiveRecord, added: string[] } | { ok: false, reason: string }}
 */
export function addWranglerReads(rec, dir) {
  const served = servedFiles(rec);
  /** @type {Record<string, string>} */
  const out = { ...(rec.wranglerReads ?? {}) };
  const added = [];
  for (const name of WRANGLER_READS) {
    const sha256 = served.get(name);
    if (sha256 === undefined) continue;
    const a = rec.assets?.[name];
    if (!a) return { ok: false, reason: `the record has no asset hash for ${name}` };
    const f = join(dir, name);
    if (!existsSync(f)) return { ok: false, reason: `${f} is missing` };
    const buf = readFileSync(f);
    if (buf.length !== a[1]) return { ok: false, reason: `${f}: ${buf.length} bytes, the record says ${a[1]}` };
    if (createHash('sha256').update(buf).digest('hex') !== sha256) return { ok: false, reason: `${f}: sha256 differs from the record` };
    if (assetHash(buf, f) !== a[0]) return { ok: false, reason: `${f}: asset hash differs from the record` };
    out[name] = buf.toString('base64');
    added.push(name);
  }
  return { ok: true, rec: { ...rec, wranglerReads: out }, added };
}

/**
 * Чи годиться запис для хоста: повний (`assets` на кожен файл) і хост віддає його пакет (передстартова збірка без
 * посвідчення: хост не віддає жодного `package-id.json` іншого пакета).
 * @param {any} rec
 * @param {{ env: 'rehearsal' | 'production', fetch?: typeof globalThis.fetch }} o
 * @returns {Promise<{ ok: boolean, reason: string }>}
 */
export async function checkRecord(rec, o) {
  if (rec?.version !== RECORD_VERSION || rec.env !== o.env || !rec.files || !rec.packageId?.sha256) return { ok: false, reason: `not a v${RECORD_VERSION} record of ${o.env}` };
  if (!rec.assets) return { ok: false, reason: 'no asset hashes (record written before 2026-12-23)' };
  const missing = [...servedFiles(rec).keys()].filter((p) => !rec.assets[p]);
  if (missing.length) return { ok: false, reason: `no asset hash for ${missing.length} files` };
  const fetch = o.fetch ?? globalThis.fetch;
  const r = await fetch(`${ORIGINS[o.env]}/${PACKAGE_ID_FILE}`, { headers: { 'cache-control': 'no-cache' } });
  const served = r.status === 200 ? await r.json().catch(() => null) : null;
  if (rec.packageId.commit === 'unknown') {
    if (served?.sha256) return { ok: false, reason: `the host serves package ${String(served.sha256).slice(0, 12)}, the record is a build without one` };
  } else if (served?.sha256 !== rec.packageId.sha256) {
    return { ok: false, reason: `the host serves ${String(served?.sha256).slice(0, 12)}, the record is ${rec.packageId.sha256.slice(0, 12)}` };
  }
  const noBytes = WRANGLER_READS.filter((n) => servedFiles(rec).has(n) && !rec.wranglerReads?.[n]);
  const note = noBytes.length ? `; no bytes for ${noBytes.join(', ')} (wrangler reads them itself: usable only if the new build has the same file)` : '';
  return { ok: true, reason: `package ${rec.packageId.sha256.slice(0, 12)}, ${servedFiles(rec).size} files${note}` };
}

/** @param {string[]} argv */
async function main(argv) {
  const val = (/** @type {string} */ n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const env = val('--env');
  if (env !== 'rehearsal' && env !== 'production') {
    console.error('live-record — --env rehearsal|production');
    return 2;
  }
  const make = val('--make');
  const check = val('--check');
  const add = val('--add-wrangler-reads');
  if (add) {
    const from = val('--from');
    if (!from) {
      console.error('live-record — --add-wrangler-reads <record.json> needs --from <dir of the same build>');
      return 2;
    }
    const rec = JSON.parse(readFileSync(resolve(add), 'utf8'));
    if (rec?.env !== env) {
      console.error(`live-record — ${add} is a record of ${rec?.env}, not ${env}`);
      return 2;
    }
    const r = addWranglerReads(rec, resolve(from));
    if (!r.ok) {
      console.error(`live-record — ${add}: refused: ${r.reason}`);
      return 1;
    }
    writeFileSync(resolve(add), `${JSON.stringify(r.rec)}\n`);
    console.log(`live-record — ${add}: bytes of ${r.added.join(', ') || 'nothing'} added (checked against the record's sha256 and asset hash)`);
    return 0;
  }
  if (make) {
    const out = val('--out');
    const workerCommit = val('--worker-commit');
    if (!out || !workerCommit || !/^[0-9a-f]{40}$/.test(workerCommit)) {
      console.error('live-record — --make <dir> needs --out <file> and --worker-commit <40-hex sha>');
      return 2;
    }
    openHashStore();
    const rec = await makeRecord(resolve(make), { env, workerCommit });
    saveStore();
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(resolve(out), `${JSON.stringify(rec)}\n`);
    console.log(`live-record — ${out}: ${rec.worker} build ${rec.packageId.sha256.slice(0, 12)} (commit ${rec.packageId.commit}), ${Object.keys(rec.files).length} files, Worker code @ ${workerCommit.slice(0, 12)}`);
    return 0;
  }
  if (check) {
    const r = await checkRecord(JSON.parse(readFileSync(resolve(check), 'utf8')), { env });
    console.log(`live-record — ${check}: ${r.ok ? 'ok' : 'not usable'}: ${r.reason}`);
    return r.ok ? 0 : 1;
  }
  console.error('live-record — --make <dir>, --check <record.json> or --add-wrangler-reads <record.json> --from <dir>');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exit(await main(process.argv.slice(2)));
}
