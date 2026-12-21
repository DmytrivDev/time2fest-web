#!/usr/bin/env node
/**
 * SPEC-22a AC-24 / [А6] — the NFR-14 fault drill on the rehearsal node. Run by hand, only in class `rehearsal`
 * (`T2F_ENV=rehearsal`); in any other class it refuses with a non-zero exit (class `test` only with `--dry-run`).
 *
 *   node scripts/fault-drill.mjs --dep redis --minutes 5 --base-url https://rehearsal.example [--dry-run]
 *
 * Container rows (postgres, redis, centrifugo): `docker compose -p t2f stop <service>`, probes of the public
 * addresses every `--interval-sec` for `--minutes`, then `start <service>` and a recovery probe — the container is
 * started again even when a probe fails. External rows (ai, mail, creem, youtube): the script does not touch the
 * node's network; it prints the manual cut step, waits for the operator's Enter on stdin, probes for `--minutes`, and asks to lift the cut. The JSON report goes to stdout (card of the wave),
 * everything human-readable to stderr.
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { APP_SERVICE, FaultDrillError, assertClass, assertContainerClass, assertNotProduction, parseArgs, planFor } from './lib/faultDrill.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPOSE_FILE = process.env.T2F_COMPOSE_FILE ?? path.resolve(HERE, '../../docker-compose.yml');
/** @param {string} line */
const say = (line) => process.stderr.write(`${line}\n`);
/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const COMPOSE_PROJECT = process.env.T2F_COMPOSE_PROJECT ?? 't2f';

/** @param {...string} args */
function compose(...args) {
  return execFileSync('docker', ['compose', '-p', COMPOSE_PROJECT, '-f', COMPOSE_FILE, ...args], { stdio: 'pipe', encoding: 'utf8', timeout: 120_000 });
}

/** @param {string} service */
async function waitHealthy(service) {
  const id = compose('ps', '-q', service).trim();
  for (let i = 0; i < 120; i += 1) {
    const health = execFileSync('docker', ['inspect', '-f', '{{.State.Health.Status}}', id], { encoding: 'utf8' }).trim();
    if (health === 'healthy') return true;
    await sleep(500);
  }
  return false;
}

/** @param {string} baseUrl @param {{ path: string, expect: number[] }} p */
async function probe(baseUrl, p) {
  const started = Date.now();
  try {
    const res = await fetch(baseUrl + p.path, { signal: AbortSignal.timeout(10_000) });
    return { path: p.path, status: res.status, expected: p.expect, ok: p.expect.includes(res.status), ms: Date.now() - started };
  } catch (err) {
    return { path: p.path, status: null, expected: p.expect, ok: false, ms: Date.now() - started, error: err instanceof Error ? err.message : String(err) };
  }
}

/** @param {string} prompt */
async function waitEnter(prompt) {
  say(prompt);
  const rl = readline.createInterface({ input: process.stdin });
  await new Promise((resolve) => rl.once('line', resolve));
  rl.close();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cls = process.env.T2F_ENV;
  assertClass(cls, args.dryRun);
  // Security review S3: never a production target, whatever the shell says.
  assertNotProduction({ baseUrl: args.baseUrl, composeProject: COMPOSE_PROJECT, composeFile: COMPOSE_FILE });
  const plan = planFor(args.dep);
  /** @type {any} */
  const report = { dep: args.dep, class: cls, dryRun: args.dryRun, minutes: args.minutes, baseUrl: args.baseUrl, startedAt: new Date().toISOString(), plan, samples: [], recovery: [], ok: false };

  say(`fault drill: ${args.dep} for ${args.minutes} min on ${args.baseUrl} (class ${cls}${args.dryRun ? ', dry run' : ''})`);
  say('expected NFR-14 behaviour:');
  for (const line of plan.checklist) say(`  - ${line}`);
  if (args.dryRun) {
    say(plan.kind === 'container' ? `  would run: docker compose stop ${plan.service}, probe, start ${plan.service}` : `  would ask the operator to cut ${plan.external?.what}`);
    report.ok = true;
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return 0;
  }

  // Security review S3: the running app container must report the rehearsal class as well (real runs only).
  let containerCls = '';
  try {
    containerCls = compose('exec', '-T', APP_SERVICE, 'printenv', 'T2F_ENV').trim();
  } catch {
    containerCls = '';
  }
  assertContainerClass(containerCls);

  let cut = false;
  // S8: Ctrl+C or a kill during the drill starts the stopped container again before exiting.
  /** @param {NodeJS.Signals} signal */
  const onSignal = (signal) => {
    if (cut && plan.kind === 'container') {
      try {
        compose('start', String(plan.service));
        say(`${signal}: started ${plan.service} again`);
      } catch (err) {
        say(`${signal}: could not start ${plan.service}: ${err instanceof Error ? err.message : String(err)}`);
      }
    } else if (cut) {
      say(`${signal}: lift the manual cut of ${plan.external?.what}`);
    }
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    if (plan.kind === 'container') {
      // S8: marked before the stop, so a stop that half-succeeds is still started again.
      cut = true;
      compose('stop', String(plan.service));
      say(`stopped ${plan.service}`);
    } else {
      await waitEnter(`manual step: cut ${plan.external?.what}: ${plan.external?.how}. Press Enter when done.`);
      cut = true;
    }
    const end = Date.now() + args.minutes * 60_000;
    do {
      const at = new Date().toISOString();
      for (const p of plan.probes) {
        const r = await probe(args.baseUrl, p);
        report.samples.push({ at, ...r });
        say(`  ${at} ${r.path} -> ${r.status ?? r.error} ${r.ok ? 'ok' : 'UNEXPECTED'}`);
      }
      if (Date.now() < end) await sleep(args.intervalSec * 1000);
    } while (Date.now() < end);
  } finally {
    if (cut) {
      if (plan.kind === 'container') {
        compose('start', String(plan.service));
        report.restarted = await waitHealthy(String(plan.service));
        say(`started ${plan.service}: ${report.restarted ? 'healthy' : 'NOT healthy'}`);
      } else {
        await waitEnter('manual step: lift the cut, then press Enter.');
      }
    }
  }
  await sleep(5_000);
  for (const p of plan.probes) report.recovery.push(await probe(args.baseUrl, { ...p, expect: [200] }));
  report.finishedAt = new Date().toISOString();
  report.ok = report.samples.every((/** @type {{ ok: boolean }} */ s) => s.ok) && report.recovery.every((/** @type {{ ok: boolean }} */ r) => r.ok) && (plan.kind !== 'container' || report.restarted === true);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.ok ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    if (err instanceof FaultDrillError) {
      say(err.message);
      process.exit(err.code);
    }
    say(String(err?.stack ?? err));
    process.exit(1);
  },
);
