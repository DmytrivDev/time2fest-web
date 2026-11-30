/**
 * AC-54, AC-50 (SPEC-17 W44): галочка = пункт умов. Рядки двох галочок перед оплатою (`pass.buy.consentAge`,
 * `consentImmediate`) дослівно є в `content/prelaunch/legal/terms.<мова>.md` (вік — у розділі про вік, негайна видача —
 * у розділі про право на відмову), а найновіша версія текстів у контракті збігається з датою редакції.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { LEGAL_DOCS } from '@/lib/legal/docs';
import edition from '@/content/prelaunch/legal/edition.json';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

const LOCALES = { uk, en, es, fr } as const;
const DIR = path.join(process.cwd(), 'content', 'prelaunch', 'legal');
const read = (name: string) => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');

/** Розділ markdown від заголовка з якорем `{#id}` до наступного заголовка. */
function section(md: string, id: string): string {
  const start = md.indexOf(`{#${id}}`);
  expect(start, `розділ #${id}`).toBeGreaterThan(-1);
  const next = md.indexOf('\n## ', start);
  return md.slice(start, next < 0 ? undefined : next);
}

describe('галочка = пункт умов', () => {
  for (const [loc, msgs] of Object.entries(LOCALES)) {
    it(`${loc}: вік — у розділі про вік, негайна видача — у розділі про право на відмову`, () => {
      const buy = msgs.pass.buy;
      const terms = read(`terms.${loc}.md`);
      expect(section(terms, 'accounts')).toContain(buy.consentAge);
      expect(section(terms, 'withdrawal')).toContain(buy.consentImmediate);
    });

    it(`${loc}: умови називають продавця Creem з посиланням на умови покупця і строк повернення 30 днів`, () => {
      const terms = read(`terms.${loc}.md`);
      expect(section(terms, 'purchases')).toContain('Armitage Labs OÜ');
      expect(section(terms, 'purchases')).toContain('https://creem.io/buyer-terms');
      expect(section(terms, 'withdrawal')).toContain('30');
      const refunds = read(`refunds.${loc}.md`);
      expect(section(refunds, 'refund')).toContain('30');
      expect(refunds).not.toMatch(/PayPro/i);
    });
  }

  it('галочка негайної видачі дослівно є і в українській версії повного сайту (lib/legal/docs.ts)', () => {
    const doc = LEGAL_DOCS.find((d) => d.id === 'terms')!;
    const text = JSON.stringify(doc.sections);
    expect(text).toContain(JSON.stringify(uk.pass.buy.consentImmediate).slice(1, -1));
    expect(text).toContain(JSON.stringify(uk.pass.buy.consentAge).slice(1, -1));
  });

  it('найновіша версія текстів у контракті = дата редакції (edition.json)', () => {
    expect(LEGAL_TEXT_VERSIONS.at(-1)).toBe(edition.date);
    expect(edition.date).toBe('2026-12-03');
  });
});
