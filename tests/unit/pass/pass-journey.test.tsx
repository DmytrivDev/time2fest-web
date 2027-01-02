/** «Ми разом зустріли 2027 рік» (власник 2027-01-01): усім без паса й до кінця продажу; гостеві - про штампи на пристрої. */
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const st = vi.hoisted(() => ({ stamps: [] as unknown[], session: null as null | { hasPass: boolean; user: object | null }, now: 0 }));
vi.mock('@/lib/pass/sale', () => ({ PASS_AFTER: true, saleOpenAt: (n: number) => n < Date.parse('2027-01-15T00:00:00Z') }));
vi.mock('@/lib/api/hooks/passport', () => ({ useStamps: () => st.stamps }));
vi.mock('@/lib/api/hooks/auth', () => ({ useSession: () => ({ session: st.session }) }));
vi.mock('@/lib/api/hooks/site', () => ({ useSitePrices: () => ({ pass: 7 }) }));
vi.mock('@/lib/time/TimeProvider', () => ({ useNow: () => st.now }));
vi.mock('next-intl', () => ({ useTranslations: () => (k: string, v?: object) => (v ? `${k} ${JSON.stringify(v)}` : k) }));
vi.mock('@/components/pass/PassOwned', () => ({ PassOwned: () => <div data-testid="owned" /> }));
import { PassJourney } from '@/components/pass/PassJourney';

const stamp = (eventId: string, countryIso: string) => ({ eventId, countryIso, cityName: '', illustrationId: '', grantedAt: 1, presenceSource: 'room' });
beforeEach(() => {
  st.stamps = [stamp('evt_tokyo_2027', 'JP'), stamp('evt_dubai_2027', 'AE')];
  st.session = { hasPass: false, user: {} };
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
    ['акаунт, штампи', true, true, null, 'journey-passport'],
    ['гість, штампи', false, true, 'deviceStamps', 'journey-passport'],
    ['акаунт, без штампів', true, false, null, 'journey-passport'],
    ['гість, без штампів', false, false, 'deviceEmpty', 'journey-login'],
  ])('%s: блок є', (_, account, own, device, second) => {
    st.session = { hasPass: false, user: account ? {} : null };
    if (!own) st.stamps = [];
    const { container } = render(<PassJourney />);
    expect(container.querySelector('[data-action="journey-pass"]')).toBeTruthy();
    expect(container.querySelector(`[data-action="${second}"]`)).toBeTruthy();
    // На гірлянді - свої штампи, з акаунтом чи без; без штампів - п'ять міст свята.
    const flags = [...container.querySelectorAll('li[data-stop]')].map((x) => x.getAttribute('data-stop'));
    expect(flags).toEqual(own ? ['JP', 'AE'] : ['AR', 'BR', 'CA', 'US', 'MX']);
    expect(Boolean(screen.queryByText('empty'))).toBe(!own);
    expect(screen.getByText('events')).toBeTruthy();
    expect(['deviceStamps', 'deviceEmpty'].filter((k) => screen.queryByText(k))).toEqual(device ? [device] : []);
  });
  it.each([
    ['сесія ще невідома', () => (st.session = null)],
    ['продаж закінчився', () => (st.now = Date.parse('2027-01-15T00:00:00Z'))],
  ])('%s - блока немає', (_, set) => {
    set();
    const { container } = render(<PassJourney />);
    expect(container.innerHTML).toBe('');
  });
  it.each([
    ['продаж триває', '2027-01-02T00:00:00Z'],
    ['продаж закінчився', '2027-02-01T00:00:00Z'],
  ])('з пасом - подарунки замість вітрини: %s', async (_, now) => {
    st.session = { hasPass: true, user: {} };
    st.now = Date.parse(now);
    const { container } = render(<PassJourney />);
    expect(await screen.findByTestId('owned')).toBeTruthy();
    expect(container.querySelector('[data-action="journey-pass"]')).toBeNull();
  });
});
