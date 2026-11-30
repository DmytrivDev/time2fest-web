/** SPEC-17 AC-43, AC-11, NFR-7: the `payments` env block and the class rules for Creem. */
import { describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/platform/env';
import { envRegistry } from '../../src/registries/env';

const base = {
  T2F_ENV: 'test',
  DATABASE_URI: 'postgres://t2f@127.0.0.1:5433/t2f_spec_17_payments_test',
  REDIS_URL: 'redis://127.0.0.1:6380/5',
  T2F_REDIS_PREFIX: 't2f:spec_17_payments:',
  PAYLOAD_SECRET: 'payload-secret-value-that-is-32-chars-long', // check-secrets: allow fake payload secret for the env loader unit test
};

/** Names refused by loadEnv, or [] when it boots (rehearsal also lacks unrelated required names, so callers filter). */
const failingOf = (raw: Record<string, string>) => {
  const r = loadEnv(raw, envRegistry);
  return r.ok ? [] : r.failing.filter((n) => /^(CREEM|T2F_PASS)/.test(n));
};

describe('payments env', () => {
  it('defaults: no mode outside production (reads as test), sale end, no keys needed in any class', () => {
    const r = loadEnv(base, envRegistry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.env.CREEM_MODE).toBeUndefined();
    expect(r.env.T2F_PASS_SALE_END).toBe('2027-01-01T14:00:00Z');
    expect(r.env.CREEM_API_KEY_TEST).toBeUndefined();
  });

  it('the four keys are secret; the block is sorted between ops and platform', () => {
    const block = envRegistry.find((b) => b.key === 'payments');
    expect(block?.vars.filter((v) => v.secret).map((v) => v.name).sort()).toEqual([
      'CREEM_API_KEY', 'CREEM_API_KEY_TEST', 'CREEM_WEBHOOK_SECRET', 'CREEM_WEBHOOK_SECRET_TEST',
    ]);
    const keys = envRegistry.map((b) => b.key);
    expect(keys).toEqual([...keys].sort());
    expect(envRegistry.flatMap((b) => b.vars.map((v) => v.name)).some((n) => /PAYPRO/i.test(n))).toBe(false);
  });

  it('AC-43: rehearsal + live is refused by name; rehearsal + test is fine', () => {
    expect(failingOf({ ...base, T2F_ENV: 'rehearsal', CREEM_MODE: 'live' })).toEqual(['CREEM_MODE']);
    expect(failingOf({ ...base, T2F_ENV: 'rehearsal', CREEM_MODE: 'test' })).toEqual([]);
    expect(loadEnv({ ...base, CREEM_MODE: 'live' }, envRegistry)).toEqual({ ok: false, failing: ['CREEM_MODE'] });
  });

  it('S17-08: production refuses to start without an explicit CREEM_MODE; test mode stays allowed there', () => {
    const prod = { T2F_ENV: 'production', DATABASE_URI: 'postgres://t2f@postgres:5432/t2f_production', T2F_R2_BUCKET: 'time2fest-prod', T2F_REDIS_PREFIX: 't2f:production:', T2F_ALLOWED_ORIGINS: 'https://time2fest.com' };
    expect(failingOf(prod)).toEqual(['CREEM_MODE']);
    expect(failingOf({ ...prod, CREEM_MODE: 'test' })).toEqual([]);
    expect(failingOf({ ...prod, CREEM_MODE: 'live' })).toEqual([]);
  });

  it('a bad mode value is refused by name', () => {
    expect(loadEnv({ ...base, CREEM_MODE: 'sandbox' }, envRegistry)).toEqual({ ok: false, failing: ['CREEM_MODE'] });
  });

  it('CREEM_API_BASE: loopback in test only', () => {
    expect(loadEnv({ ...base, CREEM_API_BASE: 'http://127.0.0.1:4700' }, envRegistry).ok).toBe(true);
    expect(loadEnv({ ...base, CREEM_API_BASE: 'https://test-api.creem.io' }, envRegistry)).toEqual({ ok: false, failing: ['CREEM_API_BASE'] });
    expect(failingOf({ ...base, T2F_ENV: 'rehearsal', CREEM_API_BASE: 'http://127.0.0.1:4700' })).toEqual(['CREEM_API_BASE']);
  });

  it('T2F_PASS_SALE_END must be an ISO instant; key values never appear in a failure', () => {
    expect(loadEnv({ ...base, T2F_PASS_SALE_END: 'next week' }, envRegistry)).toEqual({ ok: false, failing: ['T2F_PASS_SALE_END'] });
    expect(loadEnv({ ...base, T2F_PASS_SALE_END: '2027-01-01T14:00:00Z', CREEM_PRODUCT_PASS_ID: 'not-a-product' }, envRegistry)).toEqual({ ok: false, failing: ['CREEM_PRODUCT_PASS_ID'] });
  });
});
