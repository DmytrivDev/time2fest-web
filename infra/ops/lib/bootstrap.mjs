// @ts-check
// Підготовка вузла (AC-8, EC-9): користувач `deploy` з ключем власника, Docker з архіву Ubuntu, каталог вузла,
// брандмауер (вхідний лише TCP 22), підкачка 2 GB, потім — лише після перевірки входу `deploy` — вимкнення входу root і паролів.
// Кожен крок спершу перевіряє «вже зроблено» без змін; повторний запуск нічого не змінює.
// Віддалені команди — фіксовані рядки; єдине значення ззовні — каталог вузла з `ENVS` (позиційний `$1`).
// Коди: 0 — готово або без змін; 2 — відмова до будь-якої зміни; 1 — крок не вдався.
import { ENVS } from './config.mjs';
import { DEPLOY_USER, knownHostsFile, messageOf } from './common.mjs';
import { checkTarget } from './target.mjs';

const REMOTE_TIMEOUT_MS = 60_000;
const APT_TIMEOUT_MS = 15 * 60_000;
/** Код ssh, коли не вдалося під’єднатися чи увійти (не код віддаленої команди). */
export const SSH_FAILED = 255;
export const SSHD_DROP_IN = '/etc/ssh/sshd_config.d/00-t2f.conf';
/** `00-` — раніше за `50-cloud-init.conf`: sshd бере перше значення, тож наші рядки виграють. */
export const SSHD_CONF = 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n';
/** Файл підкачки (рішення власника 2026-11-17: вузол 1 vCPU / 2 GB) і drop-in `vm.swappiness`. */
export const SWAP_FILE = '/swapfile';
export const SWAP_SIZE_MB = 2048;
export const SWAPPINESS = 10;
export const SWAP_SYSCTL = '/etc/sysctl.d/99-t2f-swap.conf';
/**
 * Журнали контейнерів (SPEC-20 AC-15): драйвер `journald` у compose, тут — строк 14 днів, як обіцяє Політика
 * приватності («Server logs — 14 days»). `MaxFileSec=1day`: без поділу файлів за добою строк спрацьовує із запізненням.
 */
export const JOURNALD_CONF = '/etc/systemd/journald.conf.d/99-t2f.conf';
export const JOURNALD_SETTINGS = '[Journal]\nMaxRetentionSec=14day\nMaxFileSec=1day\nSystemMaxUse=1G\n';
/** The same text as a `printf` format: argv never carries a newline (`exec.mjs`). */
const JOURNALD_PRINTF = JOURNALD_SETTINGS.replace(/\n/g, '\\n');
/** Синхронізація часу (O·P16, AC-6/AC-7): chrony із `time.cloudflare.com`, без `systemd-timesyncd`. */
export const CHRONY_SOURCES = '/etc/chrony/sources.d/t2f.sources';
export const CHRONY_SOURCE_NTS = 'server time.cloudflare.com iburst nts';
export const CHRONY_SOURCE_PLAIN = 'server time.cloudflare.com iburst';
/** Межа зсуву годинника вузла, мс (AC-7). */
export const MAX_OFFSET_MS = 100;
/** Вимір зсуву: один виклик, без `-n` (читається будь-яким користувачем). */
export const CHRONY_TRACKING_ARGV = ['chronyc', 'tracking'];
export const ROOT_ONLY_NOTE = 'перевірено при першому запуску; повторна перевірка — порт-скан R4';

/**
 * @typedef {import('./exec.mjs').Transport} Transport
 * @typedef {import('./exec.mjs').RunResult} RunResult
 * @typedef {import('../ops.mjs').OpsContext} OpsContext
 * @typedef {{
 *   id: string,
 *   title: string,
 *   check: (nodeDir: string) => string[],
 *   ok?: (r: RunResult) => boolean,
 *   apply?: (nodeDir: string) => string[],
 *   input?: string,
 *   selfVerified?: boolean,
 *   timeoutMs?: number,
 * }} Step
 */

/** @param {string} script @returns {(nodeDir: string) => string[]} */
const sh = (script) => (nodeDir) => ['sh', '-c', script, '_', nodeDir];

/**
 * Брандмауер у стані AC-8: увімкнений, вхідні за замовчуванням заборонені, вихідні дозволені, дозволений вхідний
 * лише `22/tcp` з `ALLOW` (IPv4 і IPv6). Обмеження частоти (`ufw limit`) не використовується: інструмент відкриває
 * багато SSH-з’єднань, і limit його блокує. Правило `LIMIT` для 22 — не готово: крок застосовується знову
 * і замінює його на `allow` (одним рядком команди, порт ні на мить не лишається без правила).
 * @param {string} stdout вивід `ufw status verbose`
 */
export function ufwOk(stdout) {
  const s = String(stdout);
  if (!/^Status: active\s*$/m.test(s)) return false;
  if (!/^Default: deny \(incoming\), allow \(outgoing\)/m.test(s)) return false;
  const inbound = s.split(/\r?\n/).filter((l) => /\b(?:ALLOW|LIMIT) IN\b/.test(l));
  return inbound.length > 0 && inbound.every((l) => /^22\/tcp(?:\s+\(v6\))?\s+ALLOW IN\b/.test(l.trim()));
}

/** Дійсна конфігурація sshd (`sshd -T`): root і паролі вимкнено. Одна перевірка і для `check`, і для кінця `apply`. */
const SSHD_EFFECTIVE =
  'c="$(sshd -T)" && printf "%s\\n" "$c" | grep -qx "permitrootlogin no" && ' +
  'printf "%s\\n" "$c" | grep -qx "passwordauthentication no" && printf "%s\\n" "$c" | grep -qx "kbdinteractiveauthentication no"';

/** Кроки від імені root, по порядку. Крок `deploy-login` — окремо (перевірка без змін, із другим входом). @type {Step[]} */
export const ROOT_STEPS = [
  {
    id: 'deploy-user',
    title: 'користувач deploy з ключем власника',
    check: sh('id -u deploy >/dev/null 2>&1 && test -s ~deploy/.ssh/authorized_keys'),
    apply: sh(
      'set -e; id -u deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy; ' +
        'install -d -m 700 -o deploy -g deploy ~deploy/.ssh; ' +
        'install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys ~deploy/.ssh/authorized_keys',
    ),
  },
  {
    id: 'docker',
    title: 'Docker з архіву Ubuntu',
    check: sh('docker --version >/dev/null 2>&1 && docker compose version >/dev/null 2>&1 && id -nG deploy | tr " " "\\n" | grep -qx docker'),
    apply: sh(
      'set -e; export DEBIAN_FRONTEND=noninteractive; apt-get update; apt-get install -y docker.io docker-compose-v2; ' +
        'usermod -aG docker deploy',
    ),
    timeoutMs: APT_TIMEOUT_MS,
  },
  {
    id: 'node-dir',
    title: 'каталог вузла (deploy, 700)',
    check: sh('test -d "$1" && test "$(stat -c %U:%a "$1")" = deploy:700'),
    apply: sh('install -d -m 700 -o deploy -g deploy "$1"'),
  },
  {
    id: 'firewall',
    title: 'брандмауер: вхідний лише TCP 22 ',
    check: () => ['ufw', 'status', 'verbose'],
    ok: (r) => r.code === 0 && ufwOk(r.stdout),
    apply: sh(
      'set -e; command -v ufw >/dev/null 2>&1 || DEBIAN_FRONTEND=noninteractive apt-get install -y ufw; ' +
        'ufw default deny incoming; ufw default allow outgoing; ufw allow 22/tcp; ' +
        'ufw delete limit 22/tcp >/dev/null 2>&1 || true; ufw --force enable',
    ),
    timeoutMs: APT_TIMEOUT_MS,
  },
  {
    id: 'swap',
    title: `підкачка ${SWAP_FILE} ${SWAP_SIZE_MB / 1024} GB, vm.swappiness=${SWAPPINESS}`,
    check: sh(
      `swapon --show=NAME --noheadings | grep -qx ${SWAP_FILE} && grep -q "^${SWAP_FILE} " /etc/fstab && ` +
        `test -f ${SWAP_SYSCTL} && test "$(cat /proc/sys/vm/swappiness)" = ${SWAPPINESS}`,
    ),
    apply: sh(
      'set -e; ' +
        `if ! swapon --show=NAME --noheadings | grep -qx ${SWAP_FILE}; then ` +
        `rm -f ${SWAP_FILE}; fallocate -l ${SWAP_SIZE_MB}M ${SWAP_FILE} || { rm -f ${SWAP_FILE}; dd if=/dev/zero of=${SWAP_FILE} bs=1M count=${SWAP_SIZE_MB} status=none; }; ` +
        `chown root:root ${SWAP_FILE}; chmod 600 ${SWAP_FILE}; mkswap ${SWAP_FILE} >/dev/null; swapon ${SWAP_FILE}; fi; ` +
        `grep -q "^${SWAP_FILE} " /etc/fstab || echo "${SWAP_FILE} none swap sw 0 0" >> /etc/fstab; ` +
        `echo "vm.swappiness=${SWAPPINESS}" > ${SWAP_SYSCTL}; sysctl -q -p ${SWAP_SYSCTL}`,
    ),
  },
  {
    id: 'journald',
    title: 'журнали: journald, строк 14 днів',
    check: sh(`test "$(cat ${JOURNALD_CONF} 2>/dev/null)" = "$(printf '${JOURNALD_PRINTF}')"`),
    apply: sh(
      'set -e; ' +
        `mkdir -p $(dirname ${JOURNALD_CONF}); printf '${JOURNALD_PRINTF}' > ${JOURNALD_CONF}; ` +
        'systemctl restart systemd-journald',
    ),
  },
  {
    id: 'time-sync',
    title: 'chrony (time.cloudflare.com) замість systemd-timesyncd',
    check: sh(
      `systemctl is-active --quiet chrony && ! systemctl is-active --quiet systemd-timesyncd && test -f ${CHRONY_SOURCES} && ` +
        'chronyc -n tracking | grep -q "^Leap status *: Normal"',
    ),
    // NTS — спершу; не синхронізувалось — звичайний NTP із тим самим сервером (запасний шлях, якщо NTS недоступний).
    apply: sh(
      'set -e; export DEBIAN_FRONTEND=noninteractive; ' +
        'command -v chronyd >/dev/null 2>&1 || { apt-get update; apt-get install -y chrony; }; ' +
        'install -d /etc/chrony/sources.d; ' +
        "sed -i -E 's/^(pool|server)[[:space:]]/#&/' /etc/chrony/chrony.conf; " +
        'grep -q "^sourcedir /etc/chrony/sources.d" /etc/chrony/chrony.conf || echo "sourcedir /etc/chrony/sources.d" >> /etc/chrony/chrony.conf; ' +
        `echo "${CHRONY_SOURCE_NTS}" > ${CHRONY_SOURCES}; ` +
        'systemctl disable --now systemd-timesyncd >/dev/null 2>&1 || true; ' +
        'systemctl enable chrony >/dev/null 2>&1; systemctl restart chrony; ' +
        'sync_now() { chronyc makestep >/dev/null 2>&1; chronyc waitsync 15 0.1 0 2 >/dev/null 2>&1; }; ' +
        `sync_now || { echo "${CHRONY_SOURCE_PLAIN}" > ${CHRONY_SOURCES}; systemctl restart chrony; sync_now; }`,
    ),
    timeoutMs: APT_TIMEOUT_MS,
  },
  {
    id: 'sshd',
    title: 'SSH: без входу root і паролів',
    check: sh(`test -f ${SSHD_DROP_IN} && ${SSHD_EFFECTIVE}`),
    // Після застосування root уже не входить, тож перевірка — у тому самому з’єднанні (`selfVerified`), а не новим входом root.
    // Не збіглася дійсна конфігурація → drop-in знімається, sshd перечитує конфігурацію, код виходу — справжній (1).
    apply: sh(
      `set -e; umask 022; cat > ${SSHD_DROP_IN}.tmp; mv ${SSHD_DROP_IN}.tmp ${SSHD_DROP_IN}; ` +
        `sshd -t || { rm -f ${SSHD_DROP_IN}; exit 1; }; systemctl reload ssh; ` +
        `${SSHD_EFFECTIVE} || { rm -f ${SSHD_DROP_IN}; systemctl reload ssh; exit 1; }`,
    ),
    selfVerified: true,
    input: SSHD_CONF,
  },
];

/** Перевірка входу `deploy` тим самим ключем: стоїть безпосередньо перед `sshd`. */
export const LOGIN_STEP_ID = 'deploy-login';
/** Перевірки повторного запуску від імені `deploy` (root уже не входить). @type {Step[]} */
export const DEPLOY_CHECKS = [
  { id: 'docker', title: 'docker info від імені deploy', check: () => ['docker', 'info', '--format', '{{.ServerVersion}}'] },
  { id: 'node-dir', title: 'каталог вузла доступний deploy', check: sh('test -d "$1" && test -w "$1"') },
];

/**
 * @param {Transport} t
 * @param {string[]} argv
 * @param {{ input?: string, timeoutMs?: number }} [o]
 */
const remote = (t, argv, o = {}) => t.exec(argv, { allow: [...argv], timeoutMs: o.timeoutMs ?? REMOTE_TIMEOUT_MS, ...(o.input !== undefined ? { input: o.input } : {}) });

/**
 * Зсув годинника з виводу `chronyc tracking`: «System time : X seconds fast|slow of NTP time» і «Leap status : Normal».
 * `offsetMs` зі знаком (fast — плюс); `null`, якщо рядка немає.
 * @param {string} stdout
 * @returns {{ leap: string | null, offsetMs: number | null }}
 */
export function parseTracking(stdout) {
  const text = String(stdout);
  const leap = text.match(/^Leap status\s*:\s*(.+?)\s*$/m)?.[1] ?? null;
  const m = text.match(/^System time\s*:\s*([0-9.]+)\s+seconds\s+(fast|slow)\s+of NTP time/m);
  const offsetMs = m ? (m[2] === 'slow' ? -1 : 1) * Number(m[1]) * 1000 : null;
  return { leap, offsetMs: offsetMs !== null && Number.isFinite(offsetMs) ? offsetMs : null };
}

/**
 * Перевірка часу вузла (AC-7) без змін: `Leap status : Normal` і |зсув| ≤ 100 мс. Друкує машинозчитуваний рядок
 * `CHRONY offset_ms=<n>` (коли зсув відомий) і повертає `false` з поясненням у `err`, якщо не пройшло.
 * @param {Transport} t
 * @param {{ out: (l: string) => void, err: (l: string) => void }} io
 * @param {string} [prefix]
 */
export async function checkTimeSync(t, io, prefix = 'time-check') {
  const r = await remote(t, CHRONY_TRACKING_ARGV);
  if (r.code !== 0) {
    io.err(`${prefix}: chronyc tracking не вдався (код ${r.code}) — chrony не працює на вузлі`);
    return false;
  }
  const { leap, offsetMs } = parseTracking(r.stdout);
  if (offsetMs !== null) io.out(`CHRONY offset_ms=${Number(offsetMs.toFixed(3))}`);
  if (leap !== 'Normal') {
    io.err(`${prefix}: час вузла не синхронізовано (Leap status: ${leap ?? 'невідомо'})`);
    return false;
  }
  if (offsetMs === null) {
    io.err(`${prefix}: зсув часу вузла не прочитано з виводу chronyc tracking`);
    return false;
  }
  if (Math.abs(offsetMs) > MAX_OFFSET_MS) {
    io.err(`${prefix}: зсув часу вузла ${Number(offsetMs.toFixed(1))} мс — понад ${MAX_OFFSET_MS} мс`);
    return false;
  }
  return true;
}

/**
 * `ops time-check --host <ipv4|name> [--env rehearsal]` — лише перевірка часу вузла, без змін; для вже підготовленого вузла.
 * @param {OpsContext} ctx
 * @returns {Promise<number>}
 */
export async function runTimeCheck(ctx) {
  const env = ctx.args.env ?? 'rehearsal';
  const host = /** @type {string} */ (ctx.args.values.host);
  if (env !== 'rehearsal' || !ENVS[env]?.nodeDir) {
    ctx.err('time-check: лише --env rehearsal');
    return 2;
  }
  try {
    const t = ctx.deps.sshAs({ host, user: DEPLOY_USER, knownHostsFile: knownHostsFile(ctx) });
    return (await checkTimeSync(t, ctx)) ? 0 : 1;
  } catch (e) {
    ctx.err(`time-check: ${messageOf(e)}`);
    return 1;
  }
}

/**
 * `ops bootstrap --host <ipv4|name> [--env rehearsal]`.
 * @param {OpsContext} ctx
 * @returns {Promise<number>}
 */
export async function runBootstrap(ctx) {
  const { out, err } = ctx;
  const env = ctx.args.env ?? 'rehearsal';
  const cfg = ENVS[env];
  const host = /** @type {string} */ (ctx.args.values.host);
  /** @param {string} m */
  const refuse = (m) => {
    err(`bootstrap: ${m}`);
    return 2;
  };
  if (env !== 'rehearsal' || !cfg?.nodeDir) return refuse('лише --env rehearsal');
  const nodeDir = cfg.nodeDir;

  // Перший вхід (accept-new, root) іде на ту саму адресу, яку щойно перевірено, а не на повторне розв’язання імені
  // (TOCTOU); `HostKeyAlias` — ім’я, яке ввів оператор, тож `known_hosts` лишається за ним.
  const checked = await checkTarget(host, ctx.deps);
  if (!checked.ok) return refuse(checked.message);
  if (!checked.address) return refuse(`${host}: немає IPv4-адреси — перший вхід лише на перевірену IPv4-адресу`);
  const pin = checked.address === host ? { host } : { host: checked.address, hostKeyAlias: host };
  const knownHosts = knownHostsFile(ctx);
  /** @type {Transport} */
  let asRoot;
  /** @type {Transport} */
  let asDeploy;
  try {
    // Перший вхід — довіра до ключа хоста при першій зустрічі (accept-new) у `known_hosts`; далі ключ закріплений.
    asRoot = ctx.deps.sshAs({ ...pin, user: 'root', knownHostsFile: knownHosts });
    asDeploy = ctx.deps.sshAs({ ...pin, user: DEPLOY_USER, knownHostsFile: knownHosts });
  } catch (e) {
    return refuse(messageOf(e));
  }

  try {
    const rootIn = await remote(asRoot, ['true']);
    if (rootIn.code === 0) {
      await printFingerprint(ctx, host, knownHosts);
      return await rootPath(ctx, { asRoot, asDeploy, nodeDir });
    }
    const deployIn = await remote(asDeploy, ['true']);
    if (deployIn.code !== 0) {
      err(`bootstrap: не вдалося увійти ні як root, ні як deploy (коди ${rootIn.code}, ${deployIn.code})`);
      return 1;
    }
    await printFingerprint(ctx, host, knownHosts);
    out('bootstrap: root не входить — повторна перевірка від імені deploy');
    return await deployPath(ctx, { asDeploy, nodeDir });
  } catch (e) {
    err(`bootstrap: ${messageOf(e)}`);
    return 1;
  }
}

/**
 * Відбиток ключа хоста з `known_hosts` — власник звіряє його з консоллю провайдера. Відбиток не секрет.
 * @param {OpsContext} ctx
 * @param {string} host
 * @param {string} knownHosts
 */
async function printFingerprint(ctx, host, knownHosts) {
  const r = await ctx.exec.run('ssh-keygen', ['-l', '-F', host, '-f', knownHosts], { timeoutMs: REMOTE_TIMEOUT_MS });
  const lines = r.stdout.split(/\r?\n/).filter((l) => l.trim() !== '' && !l.startsWith('#'));
  if (r.code !== 0 || !lines.length) {
    ctx.err(`bootstrap: відбиток ключа хоста не прочитано (код ${r.code}) — звірте ключ вручну`);
    return;
  }
  ctx.out('bootstrap: відбиток ключа хоста (звірте з консоллю провайдера):');
  for (const l of lines) ctx.out(`  ${l.trim()}`);
}

/**
 * @param {OpsContext} ctx
 * @param {{ asRoot: Transport, asDeploy: Transport, nodeDir: string }} o
 * @returns {Promise<number>}
 */
async function rootPath(ctx, { asRoot, asDeploy, nodeDir }) {
  const { out, err } = ctx;
  let changed = 0;
  /** @param {Step} s */
  const passes = async (s) => {
    const r = await remote(asRoot, s.check(nodeDir));
    return s.ok ? s.ok(r) : r.code === 0;
  };

  // Нумерація у виводі: кроки до `sshd` — 1…k, перевірка входу `deploy` — k+1, `sshd` — k+2.
  const sshdAt = ROOT_STEPS.findIndex((x) => x.id === 'sshd');
  const loginN = sshdAt + 1;
  for (const [i, s] of ROOT_STEPS.entries()) {
    const n = i < sshdAt ? i + 1 : i + 2;
    if (s.id === 'sshd') {
      // Запобіжник від блокування: вимикати root можна лише коли `deploy` входить тим самим ключем.
      const login = await remote(asDeploy, ['true']);
      if (login.code !== 0) {
        err(`bootstrap: ${loginN} ${LOGIN_STEP_ID} — ssh deploy@вузол не працює (код ${login.code}); вхід root НЕ вимкнено`);
        return 1;
      }
      out(`bootstrap: ${loginN} ${LOGIN_STEP_ID} — вхід deploy працює`);
    }
    if (await passes(s)) {
      out(`bootstrap: ${n} ${s.id} — вже зроблено`);
      continue;
    }
    if (!s.apply) return 1;
    const r = await remote(asRoot, s.apply(nodeDir), { input: s.input, timeoutMs: s.timeoutMs });
    changed += 1;
    if (r.code !== 0 || (!s.selfVerified && !(await passes(s)))) {
      err(`bootstrap: ${n} ${s.id} (${s.title}) не вдався (код ${r.code})`);
      for (const l of String(r.stderr).split(/\r?\n/).filter((x) => x.trim() !== '').slice(-10)) err(`  ${l}`);
      return 1;
    }
    out(`bootstrap: ${n} ${s.id} — зроблено`);
  }

  if (changed > 0) {
    // Після вимкнення root новий вхід `deploy` має далі працювати.
    const again = await remote(asDeploy, ['true']);
    if (again.code !== 0) {
      err(`bootstrap: після змін ssh deploy@вузол не працює (код ${again.code}) — відкрийте консоль провайдера`);
      return 1;
    }
  }
  // AC-7: час вузла — після всіх змін (і при «без змін»); не синхронізовано чи зсув понад 100 мс — не готово.
  if (!(await checkTimeSync(asDeploy, ctx, 'bootstrap: time-sync'))) return 1;
  out(changed > 0 ? 'bootstrap: готово' : 'bootstrap: без змін');
  return 0;
}

/**
 * Повторний запуск, коли root уже не входить: лише перевірки від імені `deploy`, жодних змін.
 * @param {OpsContext} ctx
 * @param {{ asDeploy: Transport, nodeDir: string }} o
 * @returns {Promise<number>}
 */
async function deployPath(ctx, { asDeploy, nodeDir }) {
  const { out, err } = ctx;
  for (const s of DEPLOY_CHECKS) {
    const r = await remote(asDeploy, s.check(nodeDir));
    if (r.code !== 0) {
      err(`bootstrap: ${s.id} (${s.title}) — не пройшло (код ${r.code}); root вимкнено, виправте через консоль провайдера`);
      return 1;
    }
    out(`bootstrap: ${s.id} — без змін`);
  }
  out(`bootstrap: користувач root, брандмауер, sshd — ${ROOT_ONLY_NOTE}`);
  if (!(await checkTimeSync(asDeploy, ctx, 'bootstrap: time-sync'))) return 1;
  out('bootstrap: без змін');
  return 0;
}
