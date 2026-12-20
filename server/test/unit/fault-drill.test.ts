/**
 * SPEC-22a AC-24 — the pure part of `scripts/fault-drill.mjs`: argument parsing, the class guard ([А6]: refuses
 * `production`), the plan of every NFR-14 row; plus the script itself exits non-zero outside `rehearsal`.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEPS, FaultDrillError, assertClass, assertContainerClass, assertNotProduction, parseArgs, planFor } from '../../scripts/lib/faultDrill.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts/fault-drill.mjs');

describe('fault-drill arguments', () => {
  it('parses dep, minutes, base url and dry-run', () => {
    expect(parseArgs(['--dep', 'redis', '--minutes', '5', '--base-url', 'https://rehearsal.example/x', '--dry-run'])).toEqual({
      dep: 'redis',
      minutes: 5,
      baseUrl: 'https://rehearsal.example',
      intervalSec: 15,
      dryRun: true,
    });
  });
  it('accepts every dependency of the NFR-14 matrix', () => {
    expect(DEPS).toEqual(['postgres', 'redis', 'centrifugo', 'ai', 'mail', 'creem', 'youtube']);
    for (const dep of DEPS) expect(parseArgs(['--dep', dep, '--minutes', '1']).dep).toBe(dep);
  });
  it.each([
    [['--minutes', '5']],
    [['--dep', 'redis']],
    [['--dep', 'nope', '--minutes', '5']],
    [['--dep', 'redis', '--minutes', '0']],
    [['--dep', 'redis', '--minutes', '61']],
    [['--dep', 'redis', '--minutes', 'x']],
    [['--dep', 'redis', '--minutes', '5', '--base-url', 'ftp://x']],
    [['--dep', 'redis', '--minutes', '5', '--bogus']],
    [['--dep']],
  ])('rejects %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow(FaultDrillError);
  });
});

describe('fault-drill class guard (AC-24, [А6])', () => {
  it('refuses production, with or without --dry-run, and an unset class', () => {
    for (const dry of [false, true]) {
      expect(() => assertClass('production', dry)).toThrow(/refused/);
      expect(() => assertClass(undefined, dry)).toThrow(/refused/);
      expect(() => assertClass('staging', dry)).toThrow(/refused/);
    }
    expect(() => assertClass('production', false)).toThrowError(expect.objectContaining({ code: 3 }));
  });
  it('allows rehearsal; the test class only as a dry run', () => {
    expect(() => assertClass('rehearsal', false)).not.toThrow();
    expect(() => assertClass('test', true)).not.toThrow();
    expect(() => assertClass('test', false)).toThrow(/refused/);
  });
  it('the script itself exits non-zero in production and never stops anything', () => {
    const run = (env: string, extra: string[] = []) =>
      spawnSync(process.execPath, [SCRIPT, '--dep', 'redis', '--minutes', '1', ...extra], { env: { ...process.env, T2F_ENV: env }, encoding: 'utf8' });
    const prod = run('production', ['--dry-run']);
    expect(prod.status).toBe(3);
    expect(prod.stderr).toContain('refused');
    const dry = run('test', ['--dry-run']);
    expect(dry.status).toBe(0);
    expect(JSON.parse(dry.stdout)).toMatchObject({ dep: 'redis', dryRun: true, ok: true });
  });
});

describe('fault-drill production guard (security review S3)', () => {
  const ok = { baseUrl: 'https://rehearsal.time2fest.com', composeProject: 't2f-node-rehearsal', composeFile: '/srv/t2f/compose.yml' };
  it('refuses production hosts, and `production` / `t2f_production` in the host, compose project or file', () => {
    for (const host of ['time2fest.com', 'www.time2fest.com', 'o.time2fest.com', 'admin.time2fest.com', 'production.example']) {
      expect(() => assertNotProduction({ ...ok, baseUrl: `https://${host}` }), host).toThrow(FaultDrillError);
    }
    expect(() => assertNotProduction({ ...ok, composeProject: 't2f-node-production' })).toThrow(/compose project/);
    expect(() => assertNotProduction({ ...ok, composeProject: 't2f_production' })).toThrow(/production/);
    expect(() => assertNotProduction({ ...ok, composeFile: '/srv/production/compose.yml' })).toThrow(/compose file/);
  });
  it('lets the rehearsal hosts of workers/edge/wrangler.json and loopback through', () => {
    const wrangler = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../workers/edge/wrangler.json'), 'utf8');
    const hosts = [...wrangler.matchAll(/https?:\/\/([a-z0-9.-]*rehearsal[a-z0-9.-]*)/g)].map((m) => m[1]!);
    hosts.push('rehearsal.time2fest.com');
    expect(hosts.length).toBeGreaterThan(1);
    for (const host of hosts) expect(() => assertNotProduction({ ...ok, baseUrl: `https://${host}` }), host).not.toThrow();
    expect(() => assertNotProduction({ ...ok, baseUrl: 'http://127.0.0.1:3000' })).not.toThrow();
  });
  it('the app container must report class rehearsal', () => {
    expect(() => assertContainerClass('rehearsal')).not.toThrow();
    for (const c of ['production', 'test', '', undefined]) expect(() => assertContainerClass(c), String(c)).toThrow(FaultDrillError);
  });
  it('the script refuses a production base URL even with T2F_ENV=rehearsal', () => {
    const r = spawnSync(process.execPath, [SCRIPT, '--dep', 'redis', '--minutes', '1', '--base-url', 'https://o.time2fest.com', '--dry-run'], {
      env: { ...process.env, T2F_ENV: 'rehearsal' },
      encoding: 'utf8',
    });
    expect(r.status).toBe(3);
    expect(r.stderr).toContain('production target');
  });
});

describe('fault-drill plan', () => {
  it('container rows stop their service, external rows are manual; every row has a checklist and probes', () => {
    expect(planFor('postgres')).toMatchObject({ kind: 'container', service: 'postgres' });
    expect(planFor('centrifugo')).toMatchObject({ kind: 'container', service: 'centrifugo' });
    for (const dep of ['ai', 'mail', 'creem', 'youtube']) expect(planFor(dep)).toMatchObject({ kind: 'external', service: null });
    for (const dep of DEPS) {
      expect(planFor(dep).checklist.length).toBeGreaterThan(0);
      expect(planFor(dep).probes.some((p: { path: string }) => p.path === '/api/time')).toBe(true);
    }
  });
});
