/** Продаж паса закрито після свята (власник 2027-01-01): вимикач стоїть лише у збірці для time2fest.com. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLAVORS } from '@/scripts/site/build.mjs';

const load = async (sales: string) => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_PASS_SALES', sales);
  return { sale: await import('@/lib/pass/sale'), home: await import('@/components/home/HomeSections') };
};
afterEach(() => vi.unstubAllEnvs());

describe('продаж паса', () => {
  it('закрито лише у збірці prod', () => {
    for (const [name, f] of Object.entries(FLAVORS)) expect((f.env as Record<string, string>).NEXT_PUBLIC_PASS_SALES, name).toBe(name === 'prod' ? 'off' : undefined);
    expect((FLAVORS.prod?.env as Record<string, string>).NEXT_PUBLIC_STREAMS).toBe('off');
  });
  it('закрито - на головній немає блока паса; відкрито - є', async () => {
    const off = await load('off');
    expect(off.sale.PASS_ON_SALE).toBe(false);
    expect(off.home.HOME_SECTIONS).not.toContain('pass');
    const on = await load('');
    expect(on.sale.PASS_ON_SALE).toBe(true);
    expect(on.home.HOME_SECTIONS).toContain('pass');
  }, 30_000);
});
