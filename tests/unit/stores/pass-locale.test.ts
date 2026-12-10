/**
 * SPEC-25 W17 (AC-37, AC-41, EC-17): старт оплати несе мову збірки сторінки (`locale`), а `returnPath` (Creem
 * `success_url`, повернення Google) — сторінку пасу з префіксом тієї ж мови.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { siteLocale } from '@/stores/pass';
import { setDefaultTimeLocale } from '@/lib/i18n/time';

const CONSENT = { age18: true as const, immediateSupply: true as const, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe('siteLocale — мова тіла старту', () => {
  it.each(['uk', 'en', 'es', 'fr'])('повний сайт, збірка %s → locale %s', (l) => {
    expect(siteLocale(false, l)).toEqual({ locale: l });
  });

  it('невідома мова — поля немає (сервер візьме en, EC-17)', () => {
    expect(siteLocale(false, 'de')).toEqual({});
    expect(siteLocale(false, '')).toEqual({});
  });

  it('передстарт — як і було: мова сторінки мовного дерева', () => {
    setDefaultTimeLocale('fr');
    try {
      expect(siteLocale(true, 'uk')).toEqual({ locale: 'fr' });
    } finally {
      setDefaultTimeLocale('uk');
    }
  });
});

describe.each(['uk', 'en', 'es', 'fr'] as const)('збірка %s', (l) => {
  it('start: locale = мова збірки, returnPath — /pass/ з префіксом мови', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_LOCALE', l);
    vi.resetModules();
    const { usePassStore } = await import('@/stores/pass');
    const { getService } = await import('@/lib/api/services');
    const { passReturnPath } = await import('@/lib/pass/buyLinks');
    const start = vi.spyOn(getService('checkout'), 'start');
    usePassStore.getState().reset();
    usePassStore.getState().pay({ consent: CONSENT, priceVersion: 1 });
    expect(start).toHaveBeenCalledTimes(1);
    const expected = l === 'en' ? '/pass/' : `/${l}/pass/`;
    expect(start.mock.calls[0]![0]).toMatchObject({ locale: l, returnPath: expected });
    expect(passReturnPath()).toBe(expected);
    usePassStore.getState().reset();
  });
});
