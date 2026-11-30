/** SPEC-17 W28, W29 — the pure payments schedule: expiry cutoff, reconciliation slots and window (AC-29, AC-39). */
import { describe, expect, it } from 'vitest';
import {
  ORDER_TTL_MS,
  RECONCILE_MAX_LOOKBACK_MS,
  expiryCutoff,
  isReconcileNight,
  lastReconcileSlot,
  reconcileDue,
  reconcileWindow,
} from '../../src/domain/payments/schedule';

const at = (s: string) => Date.parse(s);
const H = 3_600_000;

describe('expiry (AC-29)', () => {
  it('cuts off at 60 min', () => {
    expect(ORDER_TTL_MS).toBe(60 * 60_000);
    expect(expiryCutoff(at('2026-12-01T12:00:00Z'))).toBe(at('2026-12-01T11:00:00Z'));
  });
});

describe('reconcile slots (AC-39)', () => {
  it('the night is 31.12 18:00 … 01.01 14:00 UTC', () => {
    expect(isReconcileNight(at('2026-12-31T17:59:59Z'))).toBe(false);
    expect(isReconcileNight(at('2026-12-31T18:00:00Z'))).toBe(true);
    expect(isReconcileNight(at('2027-01-01T13:59:59Z'))).toBe(true);
    expect(isReconcileNight(at('2027-01-01T14:00:00Z'))).toBe(false);
  });

  it('daily slot is 03:00 UTC (today or yesterday)', () => {
    expect(lastReconcileSlot(at('2026-12-05T10:00:00Z'))).toBe(at('2026-12-05T03:00:00Z'));
    expect(lastReconcileSlot(at('2026-12-05T02:59:00Z'))).toBe(at('2026-12-04T03:00:00Z'));
    expect(lastReconcileSlot(at('2026-12-05T03:00:00Z'))).toBe(at('2026-12-05T03:00:00Z'));
  });

  it('hourly on the night', () => {
    expect(lastReconcileSlot(at('2026-12-31T18:20:00Z'))).toBe(at('2026-12-31T18:00:00Z'));
    expect(lastReconcileSlot(at('2027-01-01T07:45:00Z'))).toBe(at('2027-01-01T07:00:00Z'));
    // After the night the next run is the daily one.
    expect(lastReconcileSlot(at('2027-01-01T14:30:00Z'))).toBe(at('2027-01-01T03:00:00Z'));
  });

  it('due once per slot; never run → due', () => {
    expect(reconcileDue(at('2026-12-05T10:00:00Z'), null)).toBe(true);
    expect(reconcileDue(at('2026-12-05T10:00:00Z'), at('2026-12-04T03:00:05Z'))).toBe(true);
    expect(reconcileDue(at('2026-12-05T10:00:00Z'), at('2026-12-05T03:00:05Z'))).toBe(false);
    expect(reconcileDue(at('2026-12-31T19:00:30Z'), at('2026-12-31T18:00:10Z'))).toBe(true);
    expect(reconcileDue(at('2026-12-31T19:40:00Z'), at('2026-12-31T19:00:10Z'))).toBe(false);
    expect(reconcileDue(at('2027-01-01T14:30:00Z'), at('2027-01-01T13:00:10Z'))).toBe(false);
    expect(reconcileDue(at('2027-01-02T03:00:00Z'), at('2027-01-01T13:00:10Z'))).toBe(true);
  });

  it('a day of hourly runs on the night: 20 slots, each due once', () => {
    let last: number | null = at('2026-12-31T03:00:00Z');
    let runs = 0;
    for (let t = at('2026-12-31T12:00:00Z'); t < at('2027-01-01T20:00:00Z'); t += 60_000) {
      if (reconcileDue(t, last)) {
        runs++;
        last = t;
      }
    }
    // 18:00 … 13:00 = 20 hourly runs (01.01 03:00 is one of them).
    expect(runs).toBe(20);
  });
});

describe('reconcile window', () => {
  const now = at('2026-12-05T03:00:00Z');
  it('[lastRunAt − 1 h, now]', () => {
    expect(reconcileWindow(now, at('2026-12-04T03:00:00Z'))).toEqual({ from: at('2026-12-04T02:00:00Z'), to: now });
  });
  it('first run: the last 24 h + 1 h overlap', () => {
    expect(reconcileWindow(now, null)).toEqual({ from: now - 25 * H, to: now });
  });
  it('never more than 8 days back; a future last run counts as none', () => {
    expect(reconcileWindow(now, at('2026-11-01T00:00:00Z')).from).toBe(now - RECONCILE_MAX_LOOKBACK_MS);
    expect(reconcileWindow(now, now + H)).toEqual({ from: now - 25 * H, to: now });
  });
});
