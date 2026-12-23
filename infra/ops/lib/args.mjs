// @ts-check
// Розбір аргументів підкоманд: перелік дозволеного (allow-list) і перевірка кожного значення до будь-якої дії (AC-10).
// Відмова — `{ code: 2, message }` з назвою прапорця; значення з керівними символами назад не виводиться.
import { isIPv4 } from 'node:net';
import { BOOTSTRAP_ENVS, ENVS, OPS_TEST_ENV, opsTestMode } from './config.mjs';
import { isHostName } from './common.mjs';

const ALL_ENVS = Object.keys(ENVS);
const RE_COMMIT = /^[0-9a-f]{7,40}$/;
const RE_SHA40 = /^[0-9a-f]{40}$/;
const RE_SIZE = /^[a-z0-9-]{1,40}$/;
const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const RE_SPEED = /^\d{1,3}(?:\.\d{1,3})?$/;
const RE_EPOCH = /^\d{1,9}$/;
const RE_BACKUP_REF = /^(?:latest|\d{8}T\d{6}Z|[a-z0-9_]+\/backups\/db\/\d{8}T\d{6}Z\.(?:dump\.enc|manifest\.json))$/;
const RE_WORKER =/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/**
 * Чи є в рядку керівні символи (U+0000–U+001F, U+007F): перевод рядка, NUL, табуляція тощо.
 * @param {string} v
 */
export function hasControl(v) {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** @param {string} v */
const isTarget = (v) => v === 'local' || isIPv4(v) || isHostName(v);
/** @param {string} v */
const isHost = (v) => isIPv4(v) || isHostName(v);
/** @param {string} v */
const isLocalPath = (v) => v.length > 0 && v.length <= 4096 && !v.startsWith('-');

/**
 * @typedef {{
 *   check: (v: string) => boolean,
 *   expect: string,
 *   lower?: boolean,
 * }} Validator
 */

/** @type {Record<string, Validator>} */
const V = {
  commit: { check: (v) => RE_COMMIT.test(v), expect: '7–40 шістнадцяткових символів (нижній регістр)' },
  target: { check: isTarget, expect: '`local`, IPv4-адреса або ім’я хоста', lower: true },
  host: { check: isHost, expect: 'IPv4-адреса або ім’я хоста', lower: true },
  sha40: { check: (v) => RE_SHA40.test(v), expect: '40 шістнадцяткових символів (нижній регістр)' },
  worker: { check: (v) => RE_WORKER.test(v), expect: 'ім’я Worker’а (a-z, 0-9, дефіс)' },
  confirm: { check: (v) => ALL_ENVS.includes(v), expect: `одне з: ${ALL_ENVS.join(', ')}` },
  size: { check: (v) => RE_SIZE.test(v), expect: 'a-z, 0-9, дефіс, до 40 символів' },
  path: { check: isLocalPath, expect: 'шлях до файлу' },
  holder: { check: (v) => v === 'dns' || RE_WORKER.test(v), expect: '`dns` або ім’я Worker’а, що зараз тримає ім’я', lower: true },
  // O·P18a: приватна адреса другого вузла (RFC 1918 і мережу VPC перевіряє `private-db` до будь-якої зміни).
  peer: { check: (v) => isIPv4(v), expect: 'IPv4-адреса (приватна адреса другого вузла у VPC)' },
  // O·P16: `ops clock` — момент ISO-8601 UTC, швидкість 0..600, номер епохи.
  iso: { check: (v) => RE_ISO.test(v) && !Number.isNaN(Date.parse(v)), expect: 'ISO-8601 UTC, напр. 2026-12-31T23:59:50Z' },
  speed: { check: (v) => RE_SPEED.test(v) && Number(v) <= 600, expect: 'число від 0 до 600' },
  epoch: { check: (v) => RE_EPOCH.test(v), expect: 'ціле число (номер епохи)' },
  // O·P17: режим `scheduler-drill`.
  drillMode: { check: (v) => v === 'one-node' || v === 'two-nodes', expect: '`one-node` або `two-nodes`' },
  // SPEC-13b: ціль відновлення — лише чистий локальний стек у цій хвилі (інші цілі — відмова до будь-якого виклику).
  restoreTarget: { check: (v) => v === 'local', expect: '`local` (інші цілі відновлення в цій хвилі не підтримуються)', lower: true },
  // Копія: `latest`, штамп `yyyymmddThhmmssZ` або ключ об’єкта копії (без `..`, без пробілів).
  backupRef: { check: (v) => RE_BACKUP_REF.test(v) && !v.split('/').includes('..'), expect: '`latest`, штамп yyyymmddThhmmssZ або ключ копії' },
};

/**
 * @typedef {{
 *   envs?: string[],
 *   values: Record<string, Validator>,
 *   bools: string[],
 *   required: string[],
 *   oneOf?: string[],
 *   positional?: string[],
 * }} SubSpec
 */

/** Дозволені прапорці кожної підкоманди. Усе, чого тут немає, — відмова. @type {Record<string, SubSpec>} */
export const SUBCOMMAND_SPECS = {
  deploy: {
    envs: ALL_ENVS,
    // `--take-domain-from` — лише для робочого домену: хто зараз тримає ім’я (Worker чи `dns`), F1.
    values: { '--target': V.target, '--commit': V.commit, '--confirm': V.confirm, '--secrets-file': V.path, '--take-domain-from': V.holder },
    bools: ['--allow-main-domain', '--emergency', '--probe', '--server-only'],
    required: ['--env'],
  },
  rollback: {
    envs: ALL_ENVS,
    values: { '--target': V.target, '--to': V.sha40, '--confirm': V.confirm, '--secrets-file': V.path },
    bools: ['--allow-main-domain', '--emergency', '--probe'],
    required: ['--env'],
  },
  bootstrap: {
    envs: BOOTSTRAP_ENVS,
    values: { '--host': V.host, '--secrets-file': V.path },
    bools: [],
    required: ['--host'],
  },
  // production — лише `--generate` (перевіряє `runEdgeSecret`) і лише з `--confirm production --allow-main-domain`
  // (запобіжник робочого домену).
  'edge-secret': {
    envs: ['rehearsal', 'production'],
    values: { '--target': V.target, '--secrets-file': V.path, '--confirm': V.confirm },
    bools: ['--generate', '--rotate', '--probe', '--allow-main-domain'],
    required: ['--env'],
    oneOf: ['--generate', '--rotate'],
  },
  'move-domain': {
    // `--take-domain-from` — лише для Worker’а робочого домену: тримач, якого дозволено замінити (Worker чи `dns`), N2.
    values: { '--name': V.host, '--to': V.worker, '--confirm': V.confirm, '--secrets-file': V.path, '--take-domain-from': V.holder },
    // `--emergency` — лише для заморозки робочого домену в новорічну ніч (AC-23).
    bools: ['--allow-main-domain', '--emergency'],
    required: ['--name', '--to'],
  },
  capacity: {
    envs: ['rehearsal', 'production'],
    values: { '--size': V.size, '--confirm': V.confirm, '--secrets-file': V.path },
    // production — середовище робочого домену: запобіжник вимагає і `--confirm production`, і `--allow-main-domain`.
    // `--emergency` — зміна потужності production у вікні заморозки (AC-23); `plan`/`status` заморозка не чіпає.
    bools: ['--allow-main-domain', '--emergency', '--probe'],
    required: ['--env'],
    positional: [
      'plan', 'night', 'back', 'off-season', 'realtime-create', 'realtime-delete', 'status',
      // --- O·P18a: другий вузол сервера (лише rehearsal; production відмовляє `capacity`) ---
      'server2-create', 'server2-delete',
      // --- кінець O·P18a ---
    ],
  },
  // --- O·P18a: навчання «два сервери» на репетиції ---
  // `--target` — основний вузол (адреса чи ім’я, не `local`); `--peer` — приватна адреса другого вузла (лише `open`).
  'private-db': {
    envs: ['rehearsal'],
    values: { '--target': V.host, '--peer': V.peer },
    bools: [],
    required: ['--env', '--target'],
    positional: ['open', 'close'],
  },
  // `--target` — основний вузол (звідти — поточний образ і приватна адреса); другий вузол — з провайдера за тегами.
  server2: {
    envs: ['rehearsal'],
    values: { '--target': V.host, '--secrets-file': V.path },
    bools: [],
    required: ['--env', '--target'],
    positional: ['up', 'down'],
  },
  // --- кінець O·P18a ---
  // --- O·P16: час вузла й віртуальний час репетиції ---
  // `time-check` — лише перевірка chrony на вже підготовленому вузлі (AC-7).
  'time-check': {
    envs: BOOTSTRAP_ENVS,
    values: { '--host': V.host },
    bools: [],
    required: ['--host'],
  },
  // `clock` — лише rehearsal: production відмовляє тут, до будь-якого з’єднання (AC-55). Узгодженість дії й
  // `--at`/`--speed`/`--epoch` перевіряє `runClock` (теж до з’єднання).
  clock: {
    envs: ['rehearsal'],
    values: { '--target': V.host, '--at': V.iso, '--speed': V.speed, '--epoch': V.epoch },
    bools: [],
    required: ['--env', '--target'],
    positional: ['status', 'set', 'real', 'restart-night', 'speed', 'records'],
  },
  // --- кінець O·P16 ---
  // --- O·P17: навчання планувальника (лише rehearsal; production відмовляє тут, до будь-якого з’єднання) ---
  // `--target` — основний вузол; `--second` — другий вузол (лише `--mode two-nodes`); `--midnight` — північ поясу.
  // `--resize` і `--confirm-resize` розпізнаються лише для того, щоб відмовити з поясненням (П3: розмір не змінюється).
  'scheduler-drill': {
    envs: ['rehearsal'],
    values: { '--target': V.host, '--mode': V.drillMode, '--second': V.host, '--midnight': V.iso },
    bools: ['--resize', '--confirm-resize'],
    required: ['--env', '--target', '--mode', '--midnight'],
  },
  // --- кінець O·P17 ---
  // --- SPEC-13b: копія бази й відновлення ---
  // `backup --now` — позачергова копія на вузлі (`ops backup-now` у контейнері сервера). production — лише з
  // `--confirm production` і `--allow-main-domain` (запобіжник, як у deploy); prelaunch відмовляє (сервера немає).
  backup: {
    envs: ALL_ENVS,
    values: { '--target': V.target, '--confirm': V.confirm, '--secrets-file': V.path },
    bools: ['--now', '--allow-main-domain'],
    required: ['--env', '--target', '--now'],
  },
  // `restore` — копія середовища-джерела в чистий локальний стек. production відмовляє `runRestore` до будь-якого
  // виклику; `--host` — вузол джерела для `ops restore-record` (без нього — `--no-record` або команда для ручного запису).
  restore: {
    // `test-local` — лише в тестовому запуску ops (`T2F_OPS_TEST=1`, W46); перелік читається під час розбору.
    get envs() {
      return opsTestMode() ? [...ALL_ENVS, OPS_TEST_ENV] : ALL_ENVS;
    },
    values: { '--from': V.backupRef, '--target': V.restoreTarget, '--host': V.host, '--image': V.commit },
    bools: ['--keep', '--no-record'],
    required: ['--env', '--from', '--target'],
  },
  // --- кінець SPEC-13b ---
};

/**
 * Значення для повідомлення: лише друковані ASCII до 64 символів, інакше не виводиться.
 * @param {string} v
 */
function shown(v) {
  return /^[\x20-\x7e]{1,64}$/.test(v) ? ` (${JSON.stringify(v)})` : '';
}

/**
 * @typedef {{
 *   sub: string,
 *   env?: string,
 *   action?: string,
 *   values: Record<string, string>,
 *   flags: Record<string, boolean>,
 * }} ParsedArgs `values` і `flags` — за назвою прапорця без `--` (`target`, `allow-main-domain`).
 */

/**
 * Розбирає і перевіряє аргументи підкоманди. Нічого не виконує.
 * @param {string} sub
 * @param {string[]} argv аргументи після назви підкоманди
 * @returns {{ ok: true, args: ParsedArgs } | { ok: false, code: 2, message: string }}
 */
export function parseArgs(sub, argv) {
  /** @param {string} message @returns {{ ok: false, code: 2, message: string }} */
  const fail = (message) => ({ ok: false, code: 2, message });
  const spec = Object.hasOwn(SUBCOMMAND_SPECS, sub) ? SUBCOMMAND_SPECS[sub] : undefined;
  if (!spec) return fail(`невідома підкоманда${shown(sub)}`);

  /** @type {ParsedArgs} */
  const args = { sub, values: {}, flags: {} };
  /** @type {Set<string>} */
  const seen = new Set();
  const rest = argv.map(String);
  // `pnpm <script> -- …` може передати роздільник: один на початку пропускаємо.
  if (rest[0] === '--') rest.shift();

  while (rest.length) {
    const a = /** @type {string} */ (rest.shift());
    if (hasControl(a)) return fail('аргумент містить керівні символи');
    if (!a.startsWith('--')) {
      if (spec.positional && args.action === undefined) {
        if (!spec.positional.includes(a)) return fail(`невідома дія${shown(a)}: одна з ${spec.positional.join(', ')}`);
        args.action = a;
        continue;
      }
      return fail(`зайвий аргумент${shown(a)}`);
    }
    if (seen.has(a)) return fail(`${a}: прапорець повторено`);
    seen.add(a);

    if (a === '--env' && spec.envs) {
      const v = rest.shift();
      if (v === undefined) return fail('--env: немає значення');
      if (hasControl(v)) return fail('--env: значення містить керівні символи');
      if (!spec.envs.includes(v)) return fail(`--env: невідоме середовище${shown(v)}; для ${sub} дозволено: ${spec.envs.join(', ')}`);
      args.env = v;
    } else if (Object.hasOwn(spec.values, a)) {
      const v = rest.shift();
      if (v === undefined) return fail(`${a}: немає значення`);
      if (hasControl(v)) return fail(`${a}: значення містить керівні символи`);
      const val = spec.values[a];
      const norm = val.lower ? v.toLowerCase() : v;
      if (!val.check(norm)) return fail(`${a}: недопустиме значення${shown(v)}; очікується ${val.expect}`);
      args.values[a.slice(2)] = norm;
    } else if (spec.bools.includes(a)) {
      args.flags[a.slice(2)] = true;
    } else {
      return fail(`невідомий прапорець${shown(a)} для ${sub}`);
    }
  }

  for (const r of spec.required) {
    if (!seen.has(r)) return fail(`${r}: обов’язковий для ${sub}`);
  }
  if (spec.oneOf && spec.oneOf.filter((f) => seen.has(f)).length !== 1) {
    return fail(`потрібен рівно один із прапорців: ${spec.oneOf.join(', ')}`);
  }
  if (spec.positional && args.action === undefined) return fail(`потрібна дія: одна з ${spec.positional.join(', ')}`);
  return { ok: true, args };
}
