/**
 * SPEC-25 W17 (AC-41): шлях повернення після входу — шлях документа з префіксом мови збірки (його бере сервер для Google);
 * роутер і `next/link` отримують той самий шлях без префікса (Next додасть свій). Збірка юніт-тестів — `/uk`.
 */
import { describe, expect, it } from 'vitest';
import { rememberReturn, returnPath, returnRoute } from '@/lib/auth/returnTo';
import { routePath } from '@/lib/i18n/basePath';

describe('routePath', () => {
  it('повний сайт: знімає префікс мови (будь-якої), запит і якір лишаються', () => {
    expect(routePath('/uk/rating/?zone=1#x', true)).toBe('/rating/?zone=1#x');
    expect(routePath('/es/pass/', true)).toBe('/pass/');
    expect(routePath('/fr', true)).toBe('/');
    expect(routePath('/uk?x=1', true)).toBe('/?x=1');
    expect(routePath('/rating/', true)).toBe('/rating/');
    expect(routePath('/ukraine/', true)).toBe('/ukraine/');
  });

  it('демо й передстарт — як є (там /uk/…, /es/… — сторінки збірки)', () => {
    expect(routePath('/uk/rating/', false)).toBe('/uk/rating/');
    expect(routePath('/es/privacy/', false)).toBe('/es/privacy/');
  });

  it('чужі адреси не чіпає', () => {
    expect(routePath('//evil.example/uk/', true)).toBe('//evil.example/uk/');
    expect(routePath('https://evil.example/', true)).toBe('https://evil.example/');
  });
});

describe('returnPath / returnRoute', () => {
  it('без збереженого шляху — головна мовою збірки (/uk/), для роутера — /', () => {
    expect(returnPath()).toBe('/uk/');
    expect(returnRoute()).toBe('/');
  });

  it('збережений шлях документа: сервер отримує /uk/…, роутер — без префікса', () => {
    rememberReturn('/uk/country/japan/?zone=utc%2B0900');
    expect(returnPath()).toBe('/uk/country/japan/?zone=utc%2B0900');
    expect(returnRoute()).toBe('/country/japan/?zone=utc%2B0900');
  });

  it('сторінка входу, //, зворотна риска — не зберігаються', () => {
    for (const p of ['/uk/login/', '//evil.example', 'https://evil.example/']) {
      rememberReturn(p);
      expect(returnPath()).toBe('/uk/');
    }
    sessionStorage.setItem('t2f:session:authReturn', '/\\evil.example');
    expect(returnPath()).toBe('/uk/');
  });
});

describe('open redirect (S1)', () => {
  const bad = ['/uk//evil.com/', '/es//\\evil', '/\t/evil.com', '/fr/%2F%2Fevil.com/', '/uk/%2fevil.com/', '/%5Cevil.com', '/uk/a\u0000b/', '/a//b/'];

  it('routePath: після зняття префікса мови не лишає //… чи зворотної риски (адреса іншого сайту)', () => {
    expect(routePath('/uk//evil.com/', true)).toBe('/');
    expect(routePath('/es//\\evil', true)).toBe('/');
    expect(routePath('/uk/\\evil.com', true)).toBe('/');
    expect(routePath('/uk/rating/', true)).toBe('/rating/');
  });

  it('rememberReturn / returnPath відкидають небезпечні шляхи', () => {
    for (const p of bad) {
      sessionStorage.clear();
      rememberReturn(p);
      expect(returnPath()).toBe('/uk/');
      sessionStorage.setItem('t2f:session:authReturn', p);
      expect(returnPath()).toBe('/uk/');
      expect(returnRoute()).toBe('/');
    }
  });

  it('звичайні шляхи (із запитом, %2B, %2F далі в рядку) проходять', () => {
    for (const p of ['/uk/rating/', '/uk/country/japan/?zone=utc%2B0900', '/uk/pass/?next=a%2Fb', '/rating/']) {
      sessionStorage.clear();
      rememberReturn(p);
      expect(returnPath()).toBe(p);
    }
  });
});
