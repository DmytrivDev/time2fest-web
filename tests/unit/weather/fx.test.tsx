import { act, render } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import uk from '@/messages/uk.json';
import { WEATHER_KINDS } from '@/lib/weather/kinds';
import { weatherFx } from '@/lib/weather/fx';

describe('ефекти погоди на сценах', () => {
  it('є для хмар, туману й опадів; сонячно, ясно й мінлива хмарність - без ефекту (власник 2026-12-25)', () => {
    expect(WEATHER_KINDS.filter((k) => !weatherFx(k))).toEqual(['sun', 'night', 'partly', 'partly-night']);
  });
  it('сильні опади густіші за звичайні', () => {
    expect(weatherFx('heavy-rain')!.rain).toBeGreaterThan(2 * weatherFx('rain')!.rain);
    expect(weatherFx('heavy-snow')!.snow).toBeGreaterThan(2 * weatherFx('snow')!.snow);
  });
});

describe('полотно ефекту', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
    delete (window as unknown as Record<string, unknown>).__T2F_HOST__;
  });
  const show = async (kind: string, reduced = false) => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_PRELAUNCH', '1');
    (window as unknown as Record<string, unknown>).__T2F_HOST__ = { class: 'production' };
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ v: 1, places: { 'GL@utc-0200': [-7, kind, Math.floor(Date.now() / 1000)] } })));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { WeatherFx } = await import('@/components/weather/WeatherFx');
    const r = render(
      <NextIntlClientProvider locale="uk" messages={uk}>
        <WeatherFx place={{ iso: 'GL', zoneId: 'utc-0200' }} />
      </NextIntlClientProvider>,
    );
    await act(async () => {
      await new Promise((ok) => setTimeout(ok, 20));
    });
    return r.container.querySelector('canvas');
  };
  it('сніг - полотно, ясно - немає, «менше руху» - немає', async () => {
    expect((await show('snow'))?.getAttribute('data-weather-fx')).toBe('snow');
    expect(await show('night')).toBeNull();
    expect(await show('snow', true)).toBeNull();
  });
});
