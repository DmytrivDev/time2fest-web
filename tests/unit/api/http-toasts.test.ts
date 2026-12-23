/** SPEC-22b: порожній http-адаптер тостів — тостів цього сезону немає, сервера для них теж. */
import { describe, expect, it, vi } from 'vitest';
import { createHttpToasts } from '@/lib/api/http/toasts';

describe('createHttpToasts', () => {
  it('стрічка порожня, «мої» порожні, peek порожній', async () => {
    const t = createHttpToasts();
    const list = await t.list();
    expect(list.ok && list.value).toEqual([]);
    const mine = await t.mine();
    expect(mine.ok && mine.value).toEqual([]);
    expect(t.peek?.()).toEqual([]);
  });

  it('підписка нічого не викликає й повертає безпечне скасування', () => {
    const t = createHttpToasts();
    const cb = vi.fn();
    const off = t.subscribe(cb);
    expect(() => off()).not.toThrow();
    expect(cb).not.toHaveBeenCalled();
  });

  it('перевірка тексту відмовляє unavailable', async () => {
    const r = await createHttpToasts().check('hello' as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('unavailable');
  });
});
