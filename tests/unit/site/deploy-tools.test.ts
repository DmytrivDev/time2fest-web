// Інструменти завдання викладання (deploy-site.yml) ставляться лише з закріпленого lockfile
// (scripts/site/deploy-tools): та сама версія wrangler, що в корені, і ті самі пакети, що в pnpm-lock.yaml репозиторію.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => fs.readFileSync(path.resolve(p), 'utf8').replace(/\r\n/g, '\n');
/** Пакети розділу `packages:` lockfile-а pnpm: `name@version` → integrity. */
const packagesOf = (lock: string) => {
  const sec = lock.split('\npackages:\n')[1]?.split('\nsnapshots:\n')[0] ?? '';
  const out = new Map<string, string>();
  for (const m of sec.matchAll(/^ {2}'?([^\s':]+@[^\s'(:]+)'?:\n {4}resolution: \{integrity: ([^,}]+)/gm)) out.set(m[1]!, m[2]!);
  return out;
};

describe('deploy tools: закріплений lockfile', () => {
  const tools = JSON.parse(read('scripts/site/deploy-tools/package.json')) as { dependencies: Record<string, string> };
  const rootPkg = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };
  const lock = read('scripts/site/deploy-tools/pnpm-lock.yaml');

  it('лише wrangler, точна версія — та сама, що в корені', () => {
    expect(Object.keys(tools.dependencies)).toEqual(['wrangler']);
    expect(tools.dependencies.wrangler).toBe(rootPkg.devDependencies.wrangler);
    const v = (tools.dependencies.wrangler ?? '').replace(/\./g, '\\.');
    expect(lock).toMatch(new RegExp(`\\n {6}wrangler:\\n {8}specifier: ${v}\\n {8}version: ${v}[(\\n]`));
  });

  it('кожен пакет — з тим самим integrity, що в pnpm-lock.yaml репозиторію', () => {
    const mine = packagesOf(lock);
    const repo = packagesOf(read('pnpm-lock.yaml'));
    expect(mine.size).toBeGreaterThan(20);
    const differ = [...mine].filter(([k, v]) => repo.get(k) !== v).map(([k]) => k);
    expect(differ).toEqual([]);
  });

  it('у workflow — frozen lockfile без скриптів встановлення, без нового розв’язання версій', () => {
    const wf = read('.github/workflows/deploy-site.yml');
    expect(wf).toMatch(/pnpm install --frozen-lockfile --ignore-scripts --ignore-workspace/);
    expect(wf).not.toMatch(/npm install [^\n]*wrangler@/);
  });

  // Ідентифікатори акаунта й зони — не секрети: типові значення стоять у workflow (без них викладання 45f10daf впало
  // на кроці токена, бо в середовищі site-deploy немає ні змінних, ні таких секретів).
  it('у workflow кожне CLOUDFLARE_ACCOUNT_ID і CLOUDFLARE_ZONE_ID має непорожнє типове значення', () => {
    const wf = read('.github/workflows/deploy-site.yml');
    for (const name of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_ZONE_ID']) {
      const lines = wf.split('\n').filter((l) => new RegExp(`^\\s+${name}:`).test(l));
      expect(lines.length, name).toBeGreaterThan(0);
      for (const l of lines) expect(l, name).toMatch(new RegExp(`${name}: \\$\\{\\{ vars\\.${name} \\|\\| '[0-9a-f]{32}' \\}\\}`));
    }
    expect(wf.split('\n').filter((l) => /^\s+CLOUDFLARE_ACCOUNT_ID:/.test(l))).toHaveLength(2);
  });
});
