/** «Ми разом зустріли 2027 рік» (власник 2027-01-01): лише зі штампами, без паса й до кінця продажу. */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const st = vi.hoisted(() => ({ stamps: [] as unknown[], session: null as null | { hasPass: boolean }, now: 0 }));
vi.mock('@/lib/pass/sale', () => ({ PASS_AFTER: true, saleOpenAt: (n: number) => n < Date.parse('2027-01-15T00:00:00Z') }));
vi.mock('@/lib/api/hooks/passport', () => ({ useStamps: () => st.stamps }));
vi.mock('@/lib/api/hooks/auth', () => ({ useSession: () => ({ session: st.session }) }));
vi.mock('@/lib/api/hooks/site', () => ({ useSitePrices: () => ({ pass: 7 }) }));
vi.mock('@/lib/time/TimeProvider', () => ({ useNow: () => st.now }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string, v?: object) => (v ? `${k} ${JSON.stringify(v)}` : k) }));
import { PassJourney } from '@/components/pass/PassJourney';

const stamp = (eventId: string, countryIso: string) => ({ eventId, countryIso, cityName: '', illustrationId: '', grantedAt: 1, presenceSource: 'room' });
beforeEach(() => {
  st.stamps = [stamp('evt_tokyo_2027', 'JP'), stamp('evt_dubai_2027', 'AE')];
  st.session = { hasPass: false };
  st.now = Date.parse('2027-01-02T00:00:00Z');
});
afterEach(() => vi.clearAllMocks());

describe('PassJourney', () => {
  it('показує справжній шлях і кнопку паса', () => {
    const { container } = render(<PassJourney />);
    expect(screen.getByText('sub {"count":2,"countries":2}')).toBeTruthy();
    expect(container.querySelector('[data-action="journey-pass"]')?.getAttribute('href')).toMatch(/\/pass\/?#buy$/);
  });
  it.each([
    ['без штампів', () => (st.stamps = [])],
    ['з пасом', () => (st.session = { hasPass: true })],
    ['сесія ще невідома', () => (st.session = null)],
    ['продаж закінчився', () => (st.now = Date.parse('2027-01-15T00:00:00Z'))],
  ])('%s - блока немає', (_, set) => {
    set();
    const { container } = render(<PassJourney />);
    expect(container.innerHTML).toBe('');
  });
});
