/** W41: PayPro більше не згадується в повідомленнях сайту і в шарі `lib/api` (провайдер — Creem). */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe('без PayPro', () => {
  it.each([
    ['uk', uk],
    ['en', en],
    ['es', es],
    ['fr', fr],
  ] as const)('messages/%s.json', (_l, m) => {
    expect(JSON.stringify(m)).not.toMatch(/paypro/i);
  });

  it('lib/api/**', () => {
    for (const f of files(join(process.cwd(), 'lib', 'api'))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/paypro/i);
  });

  it('«Оплата на сторінці Creem» і немає ключа paidToast', () => {
    for (const m of [uk, en, es, fr]) {
      expect(m.pass.buy.payNote).toMatch(/Creem/);
      expect(JSON.stringify(m)).not.toContain('paidToast');
    }
  });
});
