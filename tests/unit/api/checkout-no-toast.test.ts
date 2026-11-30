/** SPEC-17 AC-1: no toast product reaches `checkout.start` from lib/, stores/ or components/. */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../../..');

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}

describe('checkout без тостів', () => {
  it('жоден файл lib/, stores/, components/ не передає kind: toast у checkout', () => {
    const bad: string[] = [];
    for (const d of ['lib', 'stores', 'components']) {
      for (const f of walk(path.join(root, d))) {
        const src = fs.readFileSync(f, 'utf8');
        if (/kind:\s*'toast'/.test(src)) bad.push(path.relative(root, f));
      }
    }
    expect(bad).toEqual([]);
  });

  it('toast-стор не викликає checkout.start', () => {
    const src = fs.readFileSync(path.join(root, 'stores/toast.ts'), 'utf8');
    expect(src).not.toMatch(/getService\('checkout'\)\s*\.start/);
  });
});
