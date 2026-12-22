import { describe, expect, it, vi } from 'vitest';
import { shareOnce, type Slots } from '../src/shareOnce';

describe('shareOnce: values, never promises, cross requests', () => {
  it('concurrent callers share one run and get its value', async () => {
    const slots: Slots<number> = new Map();
    const run = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 30));
      return 7;
    });
    expect(await Promise.all(Array.from({ length: 20 }, () => shareOnce(slots, 'k', 500, run)))).toEqual(Array(20).fill(7));
    expect(run).toHaveBeenCalledTimes(1);
    expect(slots.size).toBe(0);
  });

  it('a leader whose request ended never blocks the others: one of them takes over', async () => {
    const slots: Slots<number> = new Map();
    void shareOnce(slots, 'k', 100, () => new Promise<number>(() => undefined)); // never settles, like a dead request
    const run = vi.fn(async () => 5);
    expect(await Promise.all(Array.from({ length: 10 }, () => shareOnce(slots, 'k', 100, run)))).toEqual(Array(10).fill(5));
    expect(slots.size).toBe(0);
    expect(await shareOnce(slots, 'k', 100, run)).toBe(5);
  });

  it('a leader that throws: its error stays with it, the others do the work themselves', async () => {
    const slots: Slots<number> = new Map();
    const bad = shareOnce(slots, 'k', 200, async () => {
      await new Promise((r) => setTimeout(r, 10));
      throw new Error('x');
    });
    const good = shareOnce(slots, 'k', 200, async () => 3);
    await expect(bad).rejects.toThrow('x');
    expect(await good).toBe(3);
  });
});
