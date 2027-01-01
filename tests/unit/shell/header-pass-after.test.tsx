/** Кнопка паса в шапці після свята (власник 2027-01-01): до 14 січня включно й лише тим, хто паса не має. */
import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({ useTranslations: () => (k: string) => k, useLocale: () => 'en' }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));

const show = async (at: string, hasPass = false) => {
  vi.setSystemTime(new Date(at));
  const { Header } = await import('@/components/shell/Header');
  return render(<Header hasPass={hasPass} />).container.querySelector('a[href="/pass"], a[href="/pass/"]');
};
beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NEXT_PUBLIC_PASS_SALES', 'after');
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('header after the celebration', () => {
  it('offers the pass until the sale ends, and only without one', async () => {
    expect(await show('2027-01-14T23:59:00Z')).not.toBeNull();
  }, 30_000);
  it('hides it with a pass', async () => {
    expect(await show('2027-01-02T00:00:00Z', true)).toBeNull();
  }, 30_000);
  it('hides it after the sale', async () => {
    expect(await show('2027-01-15T00:00:00Z')).toBeNull();
  }, 30_000);
});
