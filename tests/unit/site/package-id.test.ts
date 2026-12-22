// Посвідчення пакета (`/package-id.json`): хеш детермінований — та сама тека дає той самий хеш незалежно від порядку
// створення файлів і часу збірки; зміна байтів чи шляху — інший хеш; сам `package-id.json` у хеш не входить.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PACKAGE_ID_FILE, packageHash, readPackageId, verifyPackageId, writePackageId } from '../../../scripts/site/package-id.mjs';

const dirs: string[] = [];
function tree(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-pkgid-'));
  dirs.push(dir);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
  return dir;
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const FILES = { 'index.html': '<html>', '__fest/index.html': '<html>fest', '_next/static/a.js': 'js', 'uk/pass/index.html': 'uk' };

describe('package-id', () => {
  it('детермінований: інший порядок створення й інший час — той самий хеш', () => {
    const a = tree(FILES);
    const b = tree(Object.fromEntries(Object.entries(FILES).reverse()));
    expect(packageHash(a)).toEqual(packageHash(b));
    const ia = writePackageId(a, { commit: 'c1', builtAt: '2026-12-22T10:00:00.000Z' });
    const ib = writePackageId(b, { commit: 'c1', builtAt: '2026-12-23T10:00:00.000Z' });
    expect(ia.sha256).toBe(ib.sha256);
    expect(ia.files).toBe(4);
    // Записаний файл не змінює хеш теки.
    expect(packageHash(a).hash).toBe(ia.sha256);
    expect(readPackageId(a)).toEqual(ia);
    expect(JSON.parse(fs.readFileSync(path.join(a, PACKAGE_ID_FILE), 'utf8'))).toMatchObject({ commit: 'c1', sha256: ia.sha256 });
  });

  it('інші байти чи інший шлях — інший хеш', () => {
    const base = packageHash(tree(FILES)).hash;
    expect(packageHash(tree({ ...FILES, 'index.html': '<html> ' })).hash).not.toBe(base);
    const moved: Record<string, string> = { ...FILES };
    delete moved['uk/pass/index.html'];
    moved['uk/pass/x.html'] = 'uk';
    expect(packageHash(tree(moved)).hash).not.toBe(base);
  });

  it('verify: зміна після пакування — відмова', () => {
    const d = tree(FILES);
    writePackageId(d, { commit: 'c1' });
    expect(verifyPackageId(d).ok).toBe(true);
    fs.writeFileSync(path.join(d, 'index.html'), 'changed');
    const r = verifyPackageId(d);
    expect(r.ok).toBe(false);
    expect(verifyPackageId(tree(FILES))).toEqual({ ok: false, reason: expect.stringContaining('missing') });
  });
});
