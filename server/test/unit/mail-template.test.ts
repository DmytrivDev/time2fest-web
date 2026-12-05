import { describe, expect, it } from 'vitest';
import { changeEmailCodeMail } from '../../src/mail/templates/changeEmailCode';
import { signInCodeMail } from '../../src/mail/templates/signInCode';
import { mailLocaleOfRequest } from '../../src/mail/requestLocale';

const LOCALES = ['uk', 'en', 'es', 'fr'] as const;
const CYR = /[\u0400-\u04FF]/;
const FROM = 'Time2Fest <no-reply@mail.time2fest.com>';
/** Informal markers per locale (the formal forms must be absent). */
const SIGN_IN = { uk: ['Введи', 'проігноруй'], en: ['Enter', 'ignore'], es: ['Introduce', 'ignora'], fr: ['Saisis', 'ignore'] } as const;
const CHANGE = { uk: ['Введи', 'Підтвердь'], en: ['Enter', 'Confirm'], es: ['Introdúcelo', 'Confirma'], fr: ['Saisis', 'Confirme'] } as const;
const FORMAL = /Введіть|проігноруйте|Підтвердіть|Introduzca|Ignore este|Saisissez|Votre|Confirmez/;
const frameC = (html: string) => {
  expect(html).toContain('background:#121214'); // black page around
  expect(html).toContain('bgcolor="#ffffff"'); // white card
  expect(html).toMatch(/Time2Fest<\/(a|span)>/);
  expect(html).toContain('celebrate the world');
  expect(html).not.toMatch(/<img|background-image|url\(/);
};

describe('signInCodeMail', () => {
  it.each(LOCALES)('%s: code big in html, informal, frame C, no foreign links', (locale) => {
    const m = signInCodeMail({ code: '123456', id: 'abc123', from: FROM, locale });
    expect(m.subject).toContain('123456');
    expect(m.class).toBe('code');
    expect(m.html).toContain(`lang="${locale}"`);
    expect(m.html).toContain('font:bold 42px');
    for (const body of [m.text, m.html]) {
      expect(body).toContain('123456');
      expect(body).toContain('10');
      expect(body).not.toMatch(FORMAL);
    }
    for (const w of SIGN_IN[locale]) expect(m.text).toContain(w);
    frameC(m.html);
    expect([...JSON.stringify(m).matchAll(/https?:\/\/[^"\\ ]+/g)].map((x) => x[0]).filter((u) => !u.includes('w3.org')).every((u) => u === 'https://time2fest.com/')).toBe(true);
    if (locale !== 'uk') expect(`${m.subject}${m.text}${m.html}`).not.toMatch(CYR);
  });
  it('an unknown or missing locale falls back to en', () => {
    expect(signInCodeMail({ code: '1', id: 'a', from: FROM }).html).toContain('lang="en"');
    expect(signInCodeMail({ code: '1', id: 'a', from: FROM, locale: 'de' }).html).toContain('lang="en"');
  });
  it('carries the four headers', () => {
    const m = signInCodeMail({ code: '123456', id: 'abc123', from: FROM });
    expect(m.headers['Auto-Submitted']).toBe('auto-generated');
    expect(m.headers['Resend-Idempotency-Key']).toBe('abc123');
    expect(m.headers['X-Entity-Ref-ID']).toBe('abc123');
    expect(m.headers['Message-ID']).toBe('<abc123@mail.time2fest.com>');
  });
});

describe('code letters carry no link (AC-36)', () => {
  it.each(['uk', 'en', 'es', 'fr'] as const)('%s', (locale) => {
    const a = signInCodeMail({ code: '482917', id: 's', from: 'T <x@mail.time2fest.com>', locale });
    const b = changeEmailCodeMail({ code: '731058', id: 'c', from: 'T <x@mail.time2fest.com>', to: 'a@b.c', locale });
    for (const m of [a, b]) expect(`${m.text}${m.html}`).not.toMatch(/https?:/);
  });
});

describe('changeEmailCodeMail', () => {
  it.each(LOCALES)('%s: code, informal, frame C', (locale) => {
    const m = changeEmailCodeMail({ code: '654321', id: 'x1', from: FROM, to: 'new@t2f.test', locale });
    expect(m.to).toBe('new@t2f.test');
    expect(m.subject).toContain('654321');
    expect(m.html).toContain(`lang="${locale}"`);
    expect(m.html).toContain('font:bold 42px');
    expect(m.text).not.toMatch(FORMAL);
    for (const w of CHANGE[locale]) expect(`${m.text}\n${m.html}`).toContain(w);
    frameC(m.html);
    if (locale !== 'uk') expect(`${m.subject}${m.text}${m.html}`).not.toMatch(CYR);
  });
});

describe('mailLocaleOfRequest', () => {
  const req = (h: Record<string, string>) => new Request('https://time2fest.com/api/x', { headers: h });
  it('reads the Referer prefix, English has none', () => {
    expect(mailLocaleOfRequest(req({ referer: 'https://time2fest.com/es/account/' }))).toBe('es');
    expect(mailLocaleOfRequest(req({ referer: 'https://time2fest.com/fr/' }))).toBe('fr');
    expect(mailLocaleOfRequest(req({ referer: 'https://time2fest.com/uk/pass/' }))).toBe('uk');
    expect(mailLocaleOfRequest(req({ referer: 'https://time2fest.com/pass/', 'accept-language': 'uk' }))).toBe('en');
  });
  it('falls back to Accept-Language, then en', () => {
    expect(mailLocaleOfRequest(req({ 'accept-language': 'fr-CA,fr;q=0.9' }))).toBe('fr');
    expect(mailLocaleOfRequest(req({ 'accept-language': 'de-DE' }))).toBe('en');
    expect(mailLocaleOfRequest(req({}))).toBe('en');
  });
});
