/** SPEC-15 A15-02: the chat rules shared by the site and the server (reply excerpt, room window). */
import { describe, expect, it } from 'vitest';
import { EXCERPT_MAX, excerptOf, roomWriteAllowed } from '../src/text';

const CFG = { roomsPer10Min: 5, roomWindowMs: 600_000 };
const NOW = 10_000_000;

describe('excerptOf (AC-26)', () => {
  it('trims, collapses spaces, cuts at 60 with an ellipsis', () => {
    expect(EXCERPT_MAX).toBe(60);
    expect(excerptOf('  short \n  text ')).toBe('short text');
    const e = excerptOf('a'.repeat(150));
    expect(e).toHaveLength(60);
    expect(e.endsWith('…')).toBe(true);
    expect(excerptOf('a'.repeat(60))).toBe('a'.repeat(60));
  });
});

describe('roomWriteAllowed (AC-6, AC-49)', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((room, i) => ({ room, at: NOW - i * 1_000 }));
  it('a sixth room inside the window is refused, a room already written to is allowed', () => {
    expect(roomWriteAllowed(five, 'f', NOW, CFG)).toBe(false);
    expect(roomWriteAllowed(five, 'c', NOW, CFG)).toBe(true);
    expect(roomWriteAllowed(five.slice(0, 4), 'f', NOW, CFG)).toBe(true);
  });
  it('writes older than the window no longer count (lower bound is exclusive)', () => {
    const old = five.map((r) => ({ ...r, at: NOW - CFG.roomWindowMs }));
    expect(roomWriteAllowed(old, 'f', NOW, CFG)).toBe(true);
  });
  it('writes far ahead of the clock (clock moved back) do not count; within one window ahead they do', () => {
    const ahead = five.map((r) => ({ ...r, at: NOW + CFG.roomWindowMs + 1 }));
    expect(roomWriteAllowed(ahead, 'f', NOW, CFG)).toBe(true);
    const near = five.map((r) => ({ ...r, at: NOW + CFG.roomWindowMs }));
    expect(roomWriteAllowed(near, 'f', NOW, CFG)).toBe(false);
  });
});
