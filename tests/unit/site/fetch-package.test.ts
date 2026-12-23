// Пакет з артефактів CI (fetch-package.mjs): по одному артефакту, жорсткі посилання на однакові файли старої збірки,
// перевірка місця із запасом, видаляється лише створене тут, стара збірка не змінюється.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dedupeAgainst, fetchPackage, parseArgs, partOf, PARTS, spacePlan } from '../../../scripts/site/fetch-package.mjs';
import { writePackageId } from '../../../scripts/site/package-id.mjs';

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});
function writeTree(dir: string, files: Record<string, string>) {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
}
const read = (dir: string) =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true })
      .map(String)
      .filter((f) => fs.statSync(path.join(dir, f)).isFile())
      .map((f) => [f.replace(/\\/g, '/'), fs.readFileSync(path.join(dir, f), 'utf8')]),
  );
const ino = (p: string) => fs.statSync(p, { bigint: true }).ino;

const COMMIT = 'b'.repeat(40);
const NEW = {
  'index.html': 'new en',
  '__fest/index.html': 'new fest',
  '_next/static/chunks/a.js': 'A',
  'media/photo.jpg': 'PHOTO',
  'scenes/x.svg': 'SCENE',
  'uk/index.html': 'new uk',
  '__fest/uk/index.html': 'new fest uk',
  'es/index.html': 'new es',
  'fr/index.html': 'same fr',
  '__fest/fr/index.html': 'new fest fr',
};
const OLD = { ...NEW, 'index.html': 'old en', 'uk/index.html': 'old uk', 'es/index.html': 'old es', 'only-old.txt': 'x' };

function setup(o: { foreign?: boolean } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-fetch-'));
  roots.push(root);
  const src = path.join(root, 'src');
  writeTree(src, NEW);
  writePackageId(src, { commit: COMMIT });
  const files = read(src);
  const byPart: Record<string, Record<string, string>> = {};
  for (const [rel, body] of Object.entries(files)) (byPart[partOf(rel)!] ??= {})[rel] = body;
  if (o.foreign) byPart['site-uk']!['es/evil.html'] = 'x';
  const old = path.join(root, 'old');
  writeTree(old, OLD);
  const oldBefore = read(old);
  const calls: string[] = [];
  const run = async (cmd: string, args: string[]) => {
    if (cmd === 'gh') return { code: 0, stdout: 'SECRET_TOKEN\n' };
    const zip = args[1]!;
    const part = fs.readFileSync(zip, 'utf8');
    calls.push(`tar ${args[0]} ${part}`);
    if (args[0] === '-tf') return { code: 0, stdout: Object.keys(byPart[part]!).join('\n') };
    writeTree(args[3]!, byPart[part]!);
    return { code: 0, stdout: '' };
  };
  const ids: Record<string, number> = { 'site-shared': 1, 'site-en': 2, 'site-uk': 3, 'site-es-fr': 4 };
  const fetch = (async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push(`GET ${new URL(url).pathname}`);
    expect(init?.headers?.authorization).toBe('Bearer SECRET_TOKEN');
    if (url.endsWith('/actions/runs/77')) return Response.json({ head_sha: COMMIT, name: 'verify', conclusion: 'success' });
    if (url.includes('/actions/runs/77/artifacts')) return Response.json({ artifacts: PARTS.map((p) => ({ name: p.name, id: ids[p.name], size_in_bytes: 100, expired: false })) });
    const m = /\/artifacts\/(\d+)\/zip$/.exec(url);
    if (m) return new Response(Object.keys(ids).find((k) => ids[k] === Number(m[1])));
    return new Response('', { status: 404 });
  }) as unknown as typeof globalThis.fetch;
  return { root, old, oldBefore, calls, deps: { run, fetch, root, tar: 'tar', margin: 10 } };
}

describe('fetch-package', () => {
  it('parseArgs і частини пакета', () => {
    expect(parseArgs(['--run', '51317442688', '--out', 'out-package-b5d2', '--dedupe-against', 'x'])).toEqual({
      run: '51317442688',
      out: 'out-package-b5d2',
      dedupeAgainst: 'x',
      repo: 'DmytrivDev/time2fest-web',
      dryRun: false,
    });
    expect(() => parseArgs(['--out', 'out-x'])).toThrow(/--run/);
    expect(['media/a', 'index.html', '_next/static/x.js', '__fest/index.html', 'uk/a', '__fest/uk/a', 'es/a', '__fest/fr/a'].map(partOf)).toEqual([
      'site-shared',
      'site-en',
      'site-en',
      'site-en',
      'site-uk',
      'site-uk',
      'site-es-fr',
      'site-es-fr',
    ]);
  });

  it('spacePlan: оцінка за старою збіркою чи zip × 4; немає чи прострочений артефакт — помилка', () => {
    const arts = PARTS.map((p, i) => ({ name: p.name, id: i, size: 10, expired: false }));
    const p = spacePlan(arts, null, 5);
    expect(p.rows.map((r) => r.need)).toEqual([55, 55, 55, 55]);
    expect(p.worstTotal).toBe(170);
    const q = spacePlan(arts, { 'site-shared': 1, 'site-en': 2, 'site-uk': 3, 'site-es-fr': 4 }, 0);
    expect(q.rows.map((r) => r.unpacked)).toEqual([1, 2, 3, 4]);
    expect(() => spacePlan(arts.slice(1), null)).toThrow(/site-shared is missing/);
    expect(() => spacePlan([{ ...arts[0]!, expired: true }, ...arts.slice(1)], null)).toThrow(/expired/);
  });

  it('dedupeAgainst: однаковий файл — посилання НА стару збірку, вміст старої не змінюється', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-dedupe-'));
    roots.push(root);
    writeTree(path.join(root, 'old'), { 'a.txt': 'same', 'b.txt': 'old' });
    writeTree(path.join(root, 'new'), { 'a.txt': 'same', 'b.txt': 'new', 'c.txt': 'c' });
    const r = dedupeAgainst(path.join(root, 'new'), ['a.txt', 'b.txt', 'c.txt'], path.join(root, 'old'));
    expect(r).toEqual({ linked: 1, linkedBytes: 4, newBytes: 4 });
    expect(ino(path.join(root, 'new/a.txt'))).toBe(ino(path.join(root, 'old/a.txt')));
    expect(ino(path.join(root, 'new/b.txt'))).not.toBe(ino(path.join(root, 'old/b.txt')));
    expect(read(path.join(root, 'old'))).toEqual({ 'a.txt': 'same', 'b.txt': 'old' });
  });

  it('успіх: чотири частини по одній, посилання на стару збірку, zip-и видалено, посвідчення пакета вірне', async () => {
    const s = setup();
    const logs: string[] = [];
    const code = await fetchPackage(['--run', '77', '--out', 'out-new', '--dedupe-against', 'old'], { ...s.deps, log: (l) => logs.push(l), free: () => 1e12 });
    expect(code).toBe(0);
    const out = path.join(s.root, 'out-new');
    expect(read(out)).toEqual(read(path.join(s.root, 'src')));
    // однакові файли — ті самі inode, що в старій збірці; змінені — свої
    for (const rel of ['media/photo.jpg', 'scenes/x.svg', 'fr/index.html', '_next/static/chunks/a.js']) expect(ino(path.join(out, rel))).toBe(ino(path.join(s.old, rel)));
    for (const rel of ['index.html', 'uk/index.html', 'es/index.html']) expect(ino(path.join(out, rel))).not.toBe(ino(path.join(s.old, rel)));
    expect(read(s.old)).toEqual(s.oldBefore);
    expect(fs.readdirSync(s.root).filter((f) => f.endsWith('.zip'))).toEqual([]);
    // порядок: кожна частина — завантаження, перелік, розпакування — до наступної
    expect(s.calls.filter((c) => c.startsWith('tar -x')).map((c) => c.split(' ')[2])).toEqual(['site-shared', 'site-en', 'site-uk', 'site-es-fr']);
    expect(logs.join('\n')).toMatch(/package-id ok, commit b{40}/);
    expect(logs.join('\n')).not.toContain('SECRET_TOKEN');
  });

  it('місця замало (із запасом) — відмова до завантаження, нічого не створено', async () => {
    const s = setup();
    const logs: string[] = [];
    expect(await fetchPackage(['--run', '77', '--out', 'out-new', '--dedupe-against', 'old'], { ...s.deps, log: (l) => logs.push(l), free: () => 50 })).toBe(2);
    expect(fs.existsSync(path.join(s.root, 'out-new'))).toBe(false);
    expect(s.calls.filter((c) => c.includes('/zip'))).toEqual([]);
    expect(logs.join('\n')).toMatch(/refused: .* free, the largest part needs/);
  });

  it('zip із чужим шляхом — зупинка, створене тут прибрано, стара збірка ціла', async () => {
    const s = setup({ foreign: true });
    expect(await fetchPackage(['--run', '77', '--out', 'out-new', '--dedupe-against', 'old'], { ...s.deps, log: () => {}, free: () => 1e12 })).toBe(1);
    expect(fs.existsSync(path.join(s.root, 'out-new'))).toBe(false);
    expect(fs.readdirSync(s.root).filter((f) => f.endsWith('.zip'))).toEqual([]);
    expect(read(s.old)).toEqual(s.oldBefore);
  });

  it('тека --out уже є — відмова, її не чіпаємо', async () => {
    const s = setup();
    writeTree(path.join(s.root, 'out-new'), { 'keep.txt': 'mine' });
    expect(await fetchPackage(['--run', '77', '--out', 'out-new'], { ...s.deps, log: () => {}, free: () => 1e12 })).toBe(2);
    expect(read(path.join(s.root, 'out-new'))).toEqual({ 'keep.txt': 'mine' });
  });

  it('на раннері: токен з GH_TOKEN, без `gh auth token`', async () => {
    const s = setup();
    const run = async (cmd: string, args: string[]) => {
      if (cmd === 'gh') throw new Error('gh called');
      return s.deps.run(cmd, args);
    };
    const code = await fetchPackage(['--run', '77', '--out', 'out-ci'], { ...s.deps, run, env: { GH_TOKEN: 'SECRET_TOKEN' }, log: () => {}, free: () => 1e12 });
    expect(code).toBe(0);
  });
});
