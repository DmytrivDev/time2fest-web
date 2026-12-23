import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GLOBAL_ERROR_NAMESPACES } from '@/lib/i18n/globalErrorMessages';

const ROOT = path.resolve(__dirname, '../../..');
const ENTRIES = ['components/shell/ErrorContent.tsx', 'components/shell/StaticShell.tsx'];
const EXTS = ['.tsx', '.ts', '/index.tsx', '/index.ts'];

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith('@/') ? path.join(ROOT, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base || !base.startsWith(path.join(ROOT, 'components'))) return null;
  for (const e of ['', ...EXTS]) {
    const f = base + e;
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return f;
  }
  return null;
}

/** Components rendered by app/global-error.tsx, transitively (imports under components/ only). */
function closure(): string[] {
  const seen = new Set<string>();
  const queue = ENTRIES.map((e) => path.join(ROOT, e));
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const r = resolveImport(f, m[1] ?? '');
      if (r) queue.push(r);
    }
  }
  return [...seen];
}

describe('GLOBAL_ERROR_NAMESPACES covers the components of app/global-error.tsx (A4)', () => {
  it('every useTranslations / getTranslations namespace used there is in the list', () => {
    const files = closure();
    expect(files.length).toBeGreaterThan(ENTRIES.length);
    const used = new Map<string, string>();
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/(?:useTranslations|getTranslations)\(\s*(?:\{\s*namespace:\s*)?['"]([\w.-]+)['"]/g)) {
        used.set(String(m[1]), path.relative(ROOT, f));
      }
    }
    // Простір або його гілка (`prelaunch.header`) — у списку.
    const covered = (ns: string) => (GLOBAL_ERROR_NAMESPACES as readonly string[]).some((n) => ns === n || ns.startsWith(`${n}.`));
    const missing = [...used].filter(([ns]) => !covered(ns));
    expect(missing).toEqual([]);
    expect(used.size).toBeGreaterThan(3);
  });
});
