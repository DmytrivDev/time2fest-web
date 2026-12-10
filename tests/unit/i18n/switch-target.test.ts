/** SPEC-25 W14 (AC-10, AC-12, EC-7, EC-16): ціль перемикача мови — та сама сторінка, лише шлях того самого походження. */
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import { normalizePath, switchTarget } from '@/lib/i18n/switchTarget';

const ORIGIN = 'https://time2fest.com';
const sameOrigin = (href: string) => href.startsWith('/') && !href.startsWith('//') && !href.startsWith('/\\') && new URL(href, ORIGIN).origin === ORIGIN;

describe('switchTarget', () => {
  it('та сама сторінка іншою мовою: en без префікса, решта — /<мова>/', () => {
    expect(switchTarget('es', '/rating/')).toBe('/es/rating/');
    expect(switchTarget('en', '/rating/')).toBe('/rating/');
    expect(switchTarget('uk', '/')).toBe('/uk/');
    expect(switchTarget('fr', '/country/japan/')).toBe('/fr/country/japan/');
  });

  it('зберігає рядок запиту й якір (EC-7: ?zone=, ?e=, #settings)', () => {
    expect(switchTarget('es', '/country/japan/', '?zone=utc%2B0900&e=tokyo', '')).toBe('/es/country/japan/?zone=utc%2B0900&e=tokyo');
    expect(switchTarget('fr', '/account/', '', '#settings')).toBe('/fr/account/#settings');
    expect(switchTarget('en', '/account/', '?x=1', '#settings')).toBe('/account/?x=1#settings');
  });

  it('?next= із зовнішньою адресою лише переноситься, ціль — шлях того самого походження (EC-16)', () => {
    const href = switchTarget('es', '/login/', '?next=https://evil.example/x', '');
    expect(href).toBe('/es/login/?next=https://evil.example/x');
    expect(sameOrigin(href)).toBe(true);
  });

  it.each([
    ['//evil.example', '/es/evil.example'],
    ['//evil.example/path', '/es/evil.example/path/'],
    ['/\\evil.example', '/es/evil.example'],
    ['\\\\evil.example', '/es/evil.example'],
    ['/\t/evil.example', '/es/evil.example'],
    ['https://evil.example/rating/', '/es/rating/'],
    ['javascript:alert(1)', '/es/'],
    ['', '/es/'],
  ])('шлях %j → %s (той самий хост)', (pathname, expected) => {
    const href = switchTarget('es', pathname);
    expect(href).toBe(expected);
    expect(sameOrigin(href)).toBe(true);
  });

  it('для en теж: //evil і /\\evil не стають адресою іншого хоста', () => {
    for (const p of ['//evil.example', '/\\evil.example', '///evil.example', 'https://evil.example']) {
      const href = switchTarget('en', p);
      expect(sameOrigin(href)).toBe(true);
      expect(href.startsWith('//')).toBe(false);
    }
  });

  it('пошкоджені запит і якір відкидаються', () => {
    expect(switchTarget('es', '/rating/', 'next=//evil', 'x')).toBe('/es/rating/');
    expect(switchTarget('es', '/rating/', '?a=1\n', '#b\r')).toBe('/es/rating/?a=1#b');
  });

  it('кожна мова дає шлях того самого походження', () => {
    for (const l of LOCALES) for (const p of ['/', '/pass/', '//x.y', '/\\x.y']) expect(sameOrigin(switchTarget(l, p, '?q=1', '#h'))).toBe(true);
  });

  it('normalizePath: скісна риска в кінці, файли як є, \\ всередині — головна', () => {
    expect(normalizePath('/rating')).toBe('/rating/');
    expect(normalizePath('/media/og.jpg')).toBe('/media/og.jpg');
    expect(normalizePath('/a\\b')).toBe('/');
    expect(normalizePath('/rating/?x=1')).toBe('/rating/');
  });
});
