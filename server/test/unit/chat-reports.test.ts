/** SPEC-16 W28 — pure report rules (AC-28, AC-29, AC-30, EC-6, EC-7). */
import { describe, expect, it } from 'vitest';
import { nightCountBase, nightHide, reportRate, reportTarget, reportWindowSince } from '../../src/domain/chat/reports';

const msg = (over: Partial<Parameters<typeof reportTarget>[0] & object> = {}) => ({
  room: 'world',
  kind: 'regular',
  moderation: 'ok',
  deleted: false,
  subjectId: 'author',
  ...over,
});

describe('reportTarget (AC-29)', () => {
  it('a visible message of someone else in the same room → ok', () => {
    expect(reportTarget(msg(), 'world', 'reporter')).toBe('ok');
  });
  it('unknown, other room, system, hidden, held, deleted → not-found', () => {
    expect(reportTarget(null, 'world', 'r')).toBe('not-found');
    expect(reportTarget(undefined, 'world', 'r')).toBe('not-found');
    expect(reportTarget(msg({ room: 'country:PL' }), 'world', 'r')).toBe('not-found');
    expect(reportTarget(msg({ kind: 'system', subjectId: null }), 'world', 'r')).toBe('not-found');
    expect(reportTarget(msg({ moderation: 'hidden' }), 'world', 'r')).toBe('not-found');
    expect(reportTarget(msg({ moderation: 'held' }), 'world', 'r')).toBe('not-found');
    expect(reportTarget(msg({ deleted: true }), 'world', 'r')).toBe('not-found');
  });
  it('an own visible message → own; an own held one → not-found', () => {
    expect(reportTarget(msg(), 'world', 'author')).toBe('own');
    expect(reportTarget(msg({ moderation: 'held' }), 'world', 'author')).toBe('not-found');
  });
});

describe('reportRate (AC-28)', () => {
  const now = 10_000_000;
  it('allows below the limit', () => {
    expect(reportRate(0, null, now, 10, 10)).toEqual({ ok: true });
    expect(reportRate(9, now - 1_000, now, 10, 10)).toEqual({ ok: true });
  });
  it('refuses at the limit until the oldest leaves the window', () => {
    expect(reportRate(10, now - 60_000, now, 10, 10)).toEqual({ ok: false, retryAfterMs: 540_000 });
    expect(reportRate(10, now, now, 10, 10)).toEqual({ ok: false, retryAfterMs: 600_000 });
  });
  it('retryAfterMs is at least 1', () => {
    expect(reportRate(10, now - 600_000, now, 10, 10)).toEqual({ ok: false, retryAfterMs: 1 });
  });
  it('window start is now − minutes', () => {
    expect(reportWindowSince(now, 10)).toBe(now - 600_000);
  });
});

describe('night rule (AC-30, EC-6, EC-7)', () => {
  it('hides only while unattended at the threshold or above', () => {
    expect(nightHide(true, 3, 3)).toBe(true);
    expect(nightHide(true, 4, 3)).toBe(true); // EC-6: already 3, next report hides
    expect(nightHide(true, 2, 3)).toBe(false);
    expect(nightHide(false, 5, 3)).toBe(false);
  });
  it('counts all reports when never restored, only newer ones after a restore', () => {
    expect(nightCountBase(null)).toBe(-1);
    expect(nightCountBase(123)).toBe(123);
  });
});
