/**
 * SPEC-15 W34 (AC-51, AC-32, NFR-8; В1, В4) — static checks over the chat code: `server/src/{chat,domain/chat}/**`
 * and the web http adapter `lib/api/http/chat.ts`.
 * - no toast producer: no `toast-midnight`, no `kind: 'toast'`, no `toast` field write (`.toast =`, `toast:`) in code
 *   (comments may name the refused kinds);
 * - no DeepSeek anywhere, comments included (case-insensitive);
 * - no wall clock: no `Date.now()` in code (time comes from the injected server clock).
 * - SPEC-16 W39 (NFR-7, NFR-10): the scan covers the new SPEC-16 chat files; the only AI provider wired is anthropic.
 * A missing web file is skipped with a note (P11 re-runs this test).
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SERVER = resolve(__dirname, '../..');
const ROOT = resolve(SERVER, '..');
const DIRS = [join(SERVER, 'src/chat'), join(SERVER, 'src/domain/chat')];
const WEB_FILE = join(ROOT, 'lib/api/http/chat.ts');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** The source without comments (block and line; a `//` inside a string such as a URL is kept). */
function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const files = (): string[] => {
  const out = DIRS.flatMap(walk);
  if (existsSync(WEB_FILE)) out.push(WEB_FILE);
  else console.warn(`chat-static: ${relative(ROOT, WEB_FILE)} is missing — skipped (P11 re-runs this test)`);
  return out;
};

const CODE_RULES: { name: string; re: RegExp }[] = [
  { name: 'toast-midnight', re: /toast-midnight/ },
  { name: "kind: 'toast'", re: /kind\s*:\s*['"`]toast['"`]/ },
  { name: '.toast =', re: /\.toast\s*=(?!=)/ },
  { name: 'toast: field', re: /\btoast\s*:/ },
  { name: 'Date.now()', re: /\bDate\.now\s*\(/ },
];

describe('chat static checks (AC-51, NFR-8)', () => {
  const list = files();

  it('scans the chat sources', () => {
    expect(list.length).toBeGreaterThan(10);
    expect(list.some((f) => f.endsWith(join('chat', 'service.ts')))).toBe(true);
    expect(list.some((f) => f.endsWith(join('domain', 'chat', 'sendDecision.ts')))).toBe(true);
  });

  it('no toast producer and no wall clock in code', () => {
    const hits: string[] = [];
    for (const file of list) {
      const code = codeOf(readFileSync(file, 'utf8'));
      for (const rule of CODE_RULES) if (rule.re.test(code)) hits.push(`${relative(ROOT, file)}: ${rule.name}`);
    }
    expect(hits).toEqual([]);
  });

  it('no DeepSeek anywhere, comments included', () => {
    const hits = list.filter((f) => /deepseek/i.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });

  // S15-10 + orchestrator (owner decision 2026-11-26): DeepSeek is out of the product, so no runtime path may name it:
  // the whole server source (migrations excepted: their history is frozen), the site libs, the shared packages, the
  // fake AI and every env example. Spec/plan history under docs/ is not scanned.
  it('no DeepSeek in any runtime path or env example (S15-10)', { timeout: 30_000 }, () => {
    const SOURCE = /\.(ts|tsx|mts|mjs|js|json)$/;
    const walkAll = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        if (name === 'node_modules' || name === 'migrations' || name === 'dist') return [];
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return walkAll(path);
        return SOURCE.test(name) || name.endsWith('.env.example') || name === '.env.example' || name === 'README.md' ? [path] : [];
      });
    const scanned = [join(SERVER, 'src'), join(ROOT, 'lib'), join(ROOT, 'packages'), join(ROOT, 'fakes'), join(ROOT, 'infra')].flatMap(walkAll);
    for (const f of [join(SERVER, '.env.example'), join(ROOT, '.env.example')]) if (existsSync(f)) scanned.push(f);
    expect(scanned.length).toBeGreaterThan(200);
    const hits = scanned.filter((f) => /deepseek/i.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });

  // SPEC-16 W39 (NFR-10, В2): the provider wiring knows one AI provider — Anthropic. Every function returning an
  // `AiProvider` lives in an `adapters/ai*.ts` file and declares `id: 'anthropic'`; the container builds only
  // `createAnthropicProvider`; the missing-key page lists only `anthropic`.
  it('the only AI provider wired is anthropic (NFR-10)', () => {
    const adapters = join(SERVER, 'src/adapters');
    const providerFiles = readdirSync(adapters)
      .map((n) => join(adapters, n))
      .filter((f) => statSync(f).isFile())
      .filter((f) => /\):\s*AiProvider\s*\{/.test(codeOf(readFileSync(f, 'utf8'))));
    expect(providerFiles.map((f) => relative(SERVER, f).replace(/\\/g, '/'))).toEqual(['src/adapters/aiAnthropic.ts']);
    const ids = [...codeOf(readFileSync(providerFiles[0]!, 'utf8')).matchAll(/\bid:\s*['"`]([^'"`]+)['"`]/g)].map((m) => m[1]);
    expect(ids).toEqual(['anthropic']);
    const container = codeOf(readFileSync(join(SERVER, 'src/container.ts'), 'utf8'));
    expect([...new Set([...container.matchAll(/\bcreate(\w+)Provider\s*\(/g)].map((m) => m[1]))]).toEqual(['Anthropic']);
    const keyList = /for \(const \[provider, name\] of (\[\[.*?\]\]) as const\)/.exec(container)?.[1];
    expect(keyList).toBe("[['anthropic', 'ANTHROPIC_API_KEY']]");
    // No module outside the adapters returns an AiProvider (a second provider would have to be built somewhere).
    const elsewhere = walk(join(SERVER, 'src'))
      .filter((f) => !f.startsWith(adapters))
      .filter((f) => /\):\s*AiProvider\s*\{/.test(codeOf(readFileSync(f, 'utf8'))))
      .map((f) => relative(SERVER, f));
    expect(elsewhere).toEqual([]);
  });

  it('the rules catch what they forbid', () => {
    const bad = ["const a = { kind: 'toast' };", 'm.toast = x;', 'const t = { toast: 1 };', "publish('toast-midnight')", 'const n = Date.now();'];
    for (const line of bad) expect(CODE_RULES.some((r) => r.re.test(codeOf(line))), line).toBe(true);
    expect(CODE_RULES.some((r) => r.re.test(codeOf('// toast-midnight is refused\n/* Date.now() */ const x = 1;')))).toBe(false);
    expect(CODE_RULES.some((r) => r.re.test(codeOf('if (m.toast === undefined) return;')))).toBe(false);
  });
});
