/**
 * «Країни» і мапа до свята: картка країни веде на сторінку саме того поясу, в якому її натиснули (2026-12-24: США в будь-якому
 * поясі відкривали Нью-Йорк) — для всіх країн каталогу з кількома поясами.
 */
import { renderHook } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { PrefestProvider } from '@/components/prefest/PrefestContext';
import { usePrefestMap } from '@/components/prefest/PrefestMap';
import { countryPagesOf, hasZonePages, pageOfZone } from '@/lib/pages/countryPages';
import { siteData } from '@/lib/prelaunch/siteData';
import { buildSiteValue } from '@/lib/prelaunch/siteValue';
import uk from '@/messages/uk.json';

describe('посилання країн у поясах (передсвятковий стан)', () => {
  const value = buildSiteValue(siteData('uk'), (p) => `/uk${p}`);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <NextIntlClientProvider locale="uk" messages={uk as never}>
      <PrefestProvider model={value.model} data={value.data} site={value.prefestSite}>
        {children}
      </PrefestProvider>
    </NextIntlClientProvider>
  );
  const { zones } = renderHook(() => usePrefestMap(), { wrapper }).result.current.mapModel;

  it('кожна країна в кожному поясі — сторінка цього поясу', () => {
    let multi = 0;
    for (const z of zones)
      for (const c of z.countries) {
        const pages = countryPagesOf(value.data, value.data.countriesByIso.get(c.iso)!);
        expect(c.href, `${c.iso} ${z.id}`).toBe(`/uk${pageOfZone(pages, z.id)!.path}`);
        if (hasZonePages(pages)) multi++;
      }
    expect(multi).toBeGreaterThan(40);
  });

  it('Анкоридж — Аляска, а не Нью-Йорк; країна з одним поясом — її сторінка', () => {
    const of = (zone: string, iso: string) => zones.find((z) => z.id === zone)!.countries.find((c) => c.iso === iso)!.href;
    expect(of('utc-0900', 'US')).toBe('/uk/country/united-states/alaska/');
    expect(of('utc+0900', 'JP')).toBe('/uk/country/japan/');
  });

  it('кнопки країн поясу («Північ іде світом», «тієї ж миті») - сторінка цього поясу', () => {
    for (const z of value.model.zones)
      for (const iso of z.countries) {
        const c = value.data.countriesByIso.get(iso)!;
        const pages = countryPagesOf(value.data, c);
        expect(value.prefestSite.countryAt!(c, z.id), `${iso} ${z.id}`).toBe(`/uk${pageOfZone(pages, z.id)!.path}`);
      }
  });
});
