/** Продаж паса після свята (власник 2027-01-01): режим стоїть лише у збірці для time2fest.com. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLAVORS } from '@/scripts/site/build.mjs';

const load = async (sales: string) => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_PASS_SALES', sales);
  return { sale: await import('@/lib/pass/sale'), home: await import('@/components/home/HomeSections') };
};
afterEach(() => vi.unstubAllEnvs());

describe('продаж паса', () => {
  it('режим «після свята» лише у збірці prod', () => {
    for (const [name, f] of Object.entries(FLAVORS)) expect((f.env as Record<string, string>).NEXT_PUBLIC_PASS_SALES, name).toBe(name === 'prod' ? 'after' : undefined);
    expect((FLAVORS.prod?.env as Record<string, string>).NEXT_PUBLIC_STREAMS).toBe('off');
  });
  it('закрито - ні блока паса, ні шляху; звичайний продаж - блок паса', async () => {
    const off = await load('off');
    expect(off.sale.saleOpenAt(0)).toBe(false);
    expect(off.home.HOME_SECTIONS).not.toContain('pass');
    expect(off.home.HOME_SECTIONS).not.toContain('journey');
    const on = await load('');
    expect(on.sale.saleOpenAt(Date.parse('2027-02-01T00:00:00Z'))).toBe(true);
    expect(on.home.HOME_SECTIONS).toContain('pass');
    expect(on.home.HOME_SECTIONS).not.toContain('journey');
  }, 30_000);
  it('після свята - продаж до 14 січня включно, на головній лише «Ми разом зустріли» і першим', async () => {
    const { sale, home } = await load('after');
    expect(sale.PASS_PROMOTED).toBe(false);
    expect(sale.saleOpenAt(Date.parse('2027-01-14T23:59:59Z'))).toBe(true);
    expect(sale.saleOpenAt(Date.parse('2027-01-15T00:00:00Z'))).toBe(false);
    expect(home.HOME_SECTIONS[0]).toBe('journey');
    expect(home.HOME_SECTIONS).not.toContain('pass');
  }, 30_000);
  it('після свята питань про подарунок немає', async () => {
    await load('after');
    expect((await import('@/components/pass/PassPageParts')).PASS_FAQ).toEqual([1, 3]);
    await load('');
    expect((await import('@/components/pass/PassPageParts')).PASS_FAQ).toEqual([1, 3, 4]);
  }, 30_000);
});
