import { describe, expect, it } from 'vitest';
import countriesJson from '@/data/countries.json';
import extrasJson from '@/data/prelaunch/countries.json';
import { countryBySlugParam, urlSlugOf } from '@/lib/i18n/countrySlug';
import { countryHref } from '@/lib/live/countryHref';

const catalog = (countriesJson as { countries: { iso: string; slug: string }[] }).countries;
const extras = (extrasJson as { countries: Record<string, { urlSlug: string }> }).countries;
const japan = catalog.find((c) => c.iso === 'JP')!;

describe('countrySlug (SPEC-25 AC-3…AC-5, EC-1, EC-11)', () => {
  it('повний сайт: urlSlug за ISO і за каталожним slug', () => {
    expect(urlSlugOf(japan, false)).toBe(extras.JP!.urlSlug);
    expect(urlSlugOf({ slug: japan.slug }, false)).toBe(extras.JP!.urlSlug);
  });

  it('EC-1: невідома країна (без urlSlug) — каталожний slug', () => {
    expect(urlSlugOf({ slug: 'no-such', iso: 'ZZ' }, false)).toBe('no-such');
  });

  it('демо лишає каталожний slug', () => {
    expect(urlSlugOf(japan, true)).toBe(japan.slug);
    expect(countryBySlugParam(japan.slug, true)).toBe(japan.slug);
    expect(countryBySlugParam(extras.JP!.urlSlug, true)).toBe(extras.JP!.urlSlug === japan.slug ? japan.slug : undefined);
  });

  it('частина адреси → каталожний slug; каталожний slug, що відрізняється від urlSlug, адреси не має', () => {
    expect(countryBySlugParam(extras.JP!.urlSlug, false)).toBe(japan.slug);
    if (japan.slug !== extras.JP!.urlSlug) expect(countryBySlugParam(japan.slug, false)).toBeUndefined();
    expect(countryBySlugParam('no-such', false)).toBeUndefined();
  });

  it('усі urlSlug унікальні й кожна країна має рівно одну адресу', () => {
    const urls = catalog.map((c) => urlSlugOf(c, false));
    expect(new Set(urls).size).toBe(catalog.length);
    for (const c of catalog) expect(countryBySlugParam(urlSlugOf(c, false), false)).toBe(c.slug);
  });

  it('countryHref: /country/<urlSlug>/ і параметри e, s (країна з одним поясом; ніколи ?zone=)', () => {
    const u = extras.JP!.urlSlug;
    expect(countryHref(japan)).toBe(`/country/${u}/`);
    expect(countryHref(japan, { eventId: 'ev 1' })).toBe(`/country/${u}/?e=ev%201`);
    expect(countryHref(japan, { eventId: 'e', sourceId: 's' })).toBe(`/country/${u}/?e=e&s=s`);
    expect(countryHref(japan, { zoneId: 'utc+0900' })).toBe(`/country/${u}/`);
  });
});
