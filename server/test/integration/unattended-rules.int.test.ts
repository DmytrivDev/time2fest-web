/**
 * SPEC-22a AC-16: the summary of what the unattended mode changes, one assertion per rule over the real rule functions
 * (pure, on the chat's own mode port). The behaviour through the real routes is proven by the existing suites, named here:
 * - strict thresholds, new authors held in every room, world slow mode, owner manual value kept, [А2] hold in country rooms:
 *   `chat-unattended.int.test.ts` (on → world 15 s, new author held in `country:UA`, 0.4 → review; off → day pair);
 * - `nightHide`: `chat-reports.int.test.ts`; the fallback filter when AI is down: `chat-hold.int.test.ts`;
 * - the mode itself (alarm / schedule / manual): `unattended.int.test.ts` and `night-alarms.int.test.ts` (AC-14);
 * - payments (autopause, auto-resume, auto-refund), sources (auto-replace dead, stale-status rule), stamps (accept at downtime):
 *   their own wave suites (`payments-*`, `live-*`, `presence-*`), not repeated here.
 */
import { describe, expect, it } from 'vitest';
import { chatThresholds, createChatMode } from '../../src/chat/mode';
import { outcomeOf } from '../../src/domain/moderation/verdict';
import { holdsNewAuthors } from '../../src/domain/chat/hold';
import { nightHide } from '../../src/domain/chat/reports';
import { effectiveSlow } from '../../src/domain/chat/slowMode';

describe('AC-16: the unattended mode rules, one assertion per rule', () => {
  const night = createChatMode();
  night.apply({ on: true, version: 2 });
  const day = createChatMode();
  const slow = { spikeSlowSeconds: 10, fallbackSlowSeconds: 10, unattendedWorldSlowSeconds: 15 };
  const src = (room: string, unattended: boolean) => ({ room, manual: 0, spikeOn: false, fallback: false, unattended });

  it('comment mark 40: a score of 0.6 passes, anything worse is rejected at once, by day and by night (2026-12-29)', () => {
    const t = chatThresholds(40);
    expect([0, 0.4, 0.6, 0.61, 0.65, 1].map((s) => outcomeOf(s, t))).toEqual(['allow', 'allow', 'allow', 'block', 'block', 'block']);
    const strict = chatThresholds(50);
    expect([0.5, 0.6].map((s) => outcomeOf(s, strict))).toEqual(['allow', 'block']);
  });

  it('new authors are held in every room while on, only in the listed rooms otherwise', () => {
    expect(holdsNewAuthors('country:UA', night.unattended(), ['world'])).toBe(true);
    expect(holdsNewAuthors('country:UA', day.unattended(), ['world'])).toBe(false);
  });

  it('world slow mode applies while on, to world only', () => {
    expect(effectiveSlow(src('world', night.unattended()), slow)).toBe(15);
    expect(effectiveSlow(src('country:UA', night.unattended()), slow)).toBe(0);
    expect(effectiveSlow(src('world', day.unattended()), slow)).toBe(0);
  });

  it('nightHide: reports hide a message only while on', () => {
    expect(nightHide(night.unattended(), 3, 3)).toBe(true);
    expect(nightHide(day.unattended(), 3, 3)).toBe(false);
  });
});
