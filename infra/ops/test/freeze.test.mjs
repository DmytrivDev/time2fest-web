import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runFreezeGate } from '../freeze-gate.mjs';
import { freezeConfigError, freezeGate, freezeState } from '../lib/freeze.mjs';

const cfg = JSON.parse(readFileSync(new URL('../freeze.config.json', import.meta.url), 'utf8'));
/** @param {string} iso */
const t = (iso) => Date.parse(iso);

describe('freezeState', () => {
  it.each([
    ['2026-12-28T23:59:59.999Z', 'open'],
    ['2026-12-29T00:00:00Z', 'fixes-only'],
    ['2026-12-31T07:59:59.999Z', 'fixes-only'],
    ['2026-12-31T08:00:00Z', 'hard'],
    ['2027-01-01T13:59:59.999Z', 'hard'],
    ['2027-01-01T14:00:00Z', 'fixes-only'],
    ['2027-01-01T23:59:59.999Z', 'fixes-only'],
    ['2027-01-02T00:00:00Z', 'open'],
  ])('%s -> %s', (iso, want) => expect(freezeState(t(iso), cfg)).toBe(want));
});

describe('freezeGate', () => {
  it('open allows', () => expect(freezeGate({ state: 'open' }).allow).toBe(true));
  it('fixes-only needs a reason', () => {
    expect(freezeGate({ state: 'fixes-only', reason: '' }).allow).toBe(false);
    expect(freezeGate({ state: 'fixes-only', reason: '   ' }).allow).toBe(false);
    expect(freezeGate({ state: 'fixes-only' }).allow).toBe(false);
    expect(freezeGate({ state: 'fixes-only', reason: ' fix ' }).allow).toBe(true);
  });
  it('hard needs emergency and reason', () => {
    expect(freezeGate({ state: 'hard', reason: 'x', emergency: false }).allow).toBe(false);
    expect(freezeGate({ state: 'hard', reason: '', emergency: true }).allow).toBe(false);
    expect(freezeGate({ state: 'hard', reason: ' ', emergency: true }).allow).toBe(false);
    expect(freezeGate({ state: 'hard', reason: 'x', emergency: true }).allow).toBe(true);
  });
});

describe('runFreezeGate', () => {
  it('writes the summary and returns 0 on allow, emergency noted', () => {
    /** @type {[string, string][]} */
    const wrote = [];
    const code = runFreezeGate(['--now', '2027-01-01T00:00:00Z'], { T2F_DEPLOY_REASON: 'down', T2F_DEPLOY_EMERGENCY: 'true', GITHUB_STEP_SUMMARY: 's.md' }, { out() {}, appendFile: (p, s) => wrote.push([p, s]) });
    expect(code).toBe(0);
    expect(wrote[0][1]).toContain('EMERGENCY');
  });
  it('returns 1 on deny', () => {
    expect(runFreezeGate(['--now', '2027-01-01T00:00:00Z'], {}, { out() {} })).toBe(1);
  });
  it('CLI exits 1 on deny and 0 when open', () => {
    /** @param {string} now @param {Record<string, string>} env */
    const run = (now, env) =>
      spawnSync(process.execPath, [new URL('../freeze-gate.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--now', now], { env: { ...process.env, T2F_DEPLOY_REASON: '', T2F_DEPLOY_EMERGENCY: '', GITHUB_STEP_SUMMARY: '', ...env }, encoding: 'utf8' });
    expect(run('2026-12-31T12:00:00Z', {}).status).toBe(1);
    expect(run('2026-12-31T12:00:00Z', { T2F_DEPLOY_REASON: 'r', T2F_DEPLOY_EMERGENCY: 'true' }).status).toBe(0);
    expect(run('2026-12-01T00:00:00Z', {}).status).toBe(0);
  });
});

describe('freeze config and summary (security review S4, S5, S9)', () => {
  const io = (wrote = /** @type {string[]} */ ([])) => ({ out() {}, appendFile: (/** @type {string} */ _p, /** @type {string} */ t) => wrote.push(t) });
  it('the shipped config is valid', () => expect(freezeConfigError(cfg)).toBeNull());
  it('a bad or unordered config fails closed with exit 2', () => {
    const bad = [
      null,
      { ...cfg, hardFrom: 'not a date' },
      { ...cfg, hardUntil: undefined },
      { ...cfg, hardFrom: cfg.hardUntil },
      { ...cfg, fixesOnlyFrom: '2027-01-01T00:00:00Z' },
      { ...cfg, fixesOnlyUntil: '2026-12-31T00:00:00Z' },
    ];
    for (const c of bad) {
      expect(freezeConfigError(c), JSON.stringify(c)).not.toBeNull();
      expect(runFreezeGate(['--now', '2026-06-01T00:00:00Z'], { T2F_DEPLOY_REASON: 'r', T2F_DEPLOY_EMERGENCY: 'true' }, { ...io(), config: /** @type {any} */ (c) })).toBe(2);
    }
  });
  it('an emergency deploy is a prominent heading; the reason is inline code without backticks or breaks; no server alarm claimed', () => {
    const wrote = /** @type {string[]} */ ([]);
    const code = runFreezeGate(['--now', '2027-01-01T00:00:00Z'], { T2F_DEPLOY_REASON: 'fix `x`\n## hi', T2F_DEPLOY_EMERGENCY: 'true', GITHUB_STEP_SUMMARY: 's.md' }, io(wrote));
    expect(code).toBe(0);
    const text = wrote.join('');
    expect(text).toContain('## EMERGENCY DEPLOY');
    expect(text).toContain('Reason: `fix x ## hi`');
    expect(text).not.toMatch(/^## hi/m);
    expect(text).not.toContain('ops/emergency-deploy');
  });
});
