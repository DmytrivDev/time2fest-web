/**
 * SPEC-17 W33 — static guards of the payments code (AC-14, AC-40, AC-43, NFR-4…NFR-7):
 * - the signature verifier compares with `timingSafeEqual`, and the webhook route parses JSON only after it (NFR-4);
 * - no `custom_price` sent anywhere, no `Date.now()` under `payments/**` and `domain/payments/**` (NFR-5, NFR-6);
 * - no trace of the previous provider in `server/src` and `infra/ops` (AC-14, AC-43);
 * - every `payments/<code>` literal in `server/src` is a registered `payments` alarm (AC-40).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findKind } from '../../src/registries/ops';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.resolve(here, '../../src');
const opsDir = path.resolve(here, '../../../infra/ops');

function filesUnder(dir: string, exts = /\.(ts|mjs|js|json)$/): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p, exts));
    else if (exts.test(e.name)) out.push(p);
  }
  return out;
}
const read = (p: string) => fs.readFileSync(p, 'utf8');
const rel = (p: string) => path.relative(path.resolve(here, '../../..'), p).replace(/\\/g, '/');
/** Source text without comments (block and line), so wording in docs does not trip the guards. */
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('payments static guards', () => {
  it('NFR-4: timingSafeEqual in the verifier; JSON.parse in the webhook route only after verifyCreemSignature', () => {
    const verifier = code(path.join(srcDir, 'payments/signature.ts'));
    expect(verifier).toMatch(/timingSafeEqual\(/);
    expect(verifier).not.toMatch(/got\s*===\s*want|\.equals\(/);
    const route = code(path.join(srcDir, 'endpoints/creemWebhook.ts'));
    const verify = route.indexOf('verifyCreemSignature(');
    expect(verify).toBeGreaterThan(-1);
    const parses = [...route.matchAll(/JSON\.parse\(/g)].map((m) => m.index ?? -1);
    expect(parses.length).toBeGreaterThan(0);
    for (const at of parses) expect(at).toBeGreaterThan(verify);
  });

  it('NFR-5: no custom_price is ever sent', () => {
    const hits = filesUnder(srcDir).filter((f) => /custom_price/.test(code(f)));
    expect(hits.map(rel)).toEqual([]);
  });

  it('NFR-6: no Date.now() in payments/** and domain/payments/** (server clock only)', () => {
    const files = [...filesUnder(path.join(srcDir, 'payments')), ...filesUnder(path.join(srcDir, 'domain/payments'))];
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => /Date\.now\(\)/.test(code(f))).map(rel)).toEqual([]);
  });

  it('AC-14, AC-43: no paypro in server/src and infra/ops (code and comments)', () => {
    const files = [...filesUnder(srcDir), ...filesUnder(opsDir)];
    expect(files.filter((f) => /paypro/i.test(read(f))).map(rel)).toEqual([]);
  });

  it('AC-40: every payments/<code> literal in server/src is a registered payments alarm', () => {
    const codes = new Set<string>();
    for (const f of filesUnder(srcDir, /\.ts$/)) {
      if (f.includes(`${path.sep}migrations${path.sep}`)) continue;
      for (const m of code(f).matchAll(/['"`](payments\/[a-z][a-z-]*)['"`]/g)) codes.add(m[1]!);
    }
    expect(codes.size).toBeGreaterThan(5);
    const missing = [...codes].filter((c) => findKind('payments', c) === undefined);
    expect(missing).toEqual([]);
  });
});
