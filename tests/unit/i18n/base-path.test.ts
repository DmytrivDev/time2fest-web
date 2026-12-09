import { describe, expect, it } from 'vitest';
import { basePathFor, withBasePath } from '@/lib/i18n/basePath';

describe('basePath (SPEC-25 AC-7)', () => {
  it('префікс збірки: en, демо й передстарт — порожній', () => {
    expect(basePathFor('en', false, false)).toBe('');
    expect(basePathFor('uk', false, false)).toBe('/uk');
    expect(basePathFor('es', false, false)).toBe('/es');
    expect(basePathFor('fr', false, false)).toBe('/fr');
    expect(basePathFor('uk', true, false)).toBe('');
    expect(basePathFor('fr', false, true)).toBe('');
  });

  it('додає префікс сторінкам, зберігає запит і якір', () => {
    expect(withBasePath('/rating/', '/es')).toBe('/es/rating/');
    expect(withBasePath('/', '/es')).toBe('/es/');
    expect(withBasePath('/country/japan/?e=1#x', '/fr')).toBe('/fr/country/japan/?e=1#x');
  });

  it('не чіпає /api, public, зовнішні й відносні адреси, не подвоює префікс', () => {
    for (const p of ['/api/me', '/brand/logo.png', '/flags/round/ua.svg', '/yt/iframe_api.js', 'https://a.b/x', '#chat', '//cdn.x/y', 'mailto:a@b.c']) {
      expect(withBasePath(p, '/uk')).toBe(p);
    }
    expect(withBasePath('/uk/pass/', '/uk')).toBe('/uk/pass/');
    expect(withBasePath('/ukraine/', '/uk')).toBe('/uk/ukraine/');
  });

  it('en: без змін', () => {
    expect(withBasePath('/rating/', '')).toBe('/rating/');
  });
});
