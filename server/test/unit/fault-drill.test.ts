/**
 * SPEC-22a AC-24 — the pure part of `scripts/fault-drill.mjs`: argument parsing, the class guard ([А6]: refuses
 * `production`), the plan of every NFR-14 row; plus the script itself exits non-zero outside `rehearsal`.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEPS, FaultDrillError, assertClass, parseArgs, planFor } from '../../scripts/lib/faultDrill.mjs';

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
