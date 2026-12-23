// Запис живої збірки для викладання з GitHub Actions (scripts/site/live-record.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetStoreForTests } from '../../../scripts/site/hash-store.mjs';
import { addWranglerReads, checkRecord, makeRecord } from '../../../scripts/site/live-record.mjs';
import { writePackageId } from '../../../scripts/site/package-id.mjs';

let tmp: string;
beforeEach(() => {
  resetStoreForTests();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-live-record-'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const tree = (dir: string, files: Record<string, string>) => {
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  }
};
const host = (body: unknown) => (async () => (body ? Response.json(body) : new Response('', { status: 404 }))) as unknown as typeof globalThis.fetch;

describe('live-record', () => {
  it('передстартова збірка (без посвідчення): запис з assets на кожен файл; придатний, поки хост не віддає іншого пакета', async () => {
    const dir = path.join(tmp, 'out-prelaunch');
    tree(dir, { 'index.html': '<p>pre</p>', '_next/static/chunks/pre.js': 'PRE', _headers: '/*\n  X: y\n' });
    const rec = await makeRecord(dir, { env: 'production', workerCommit: 'c'.repeat(40) });
    expect(rec).toMatchObject({ env: 'production', worker: 'prelaunch', workerCommit: 'c'.repeat(40), packageId: { commit: 'unknown', files: 3 } });
    expect(Object.keys(rec.assets ?? {}).sort()).toEqual(['_headers', '_next/static/chunks/pre.js', 'index.html']);
    expect(rec.assets?.['index.html']?.[1]).toBe(10);
    expect((await checkRecord(rec, { env: 'production', fetch: host(null) })).ok).toBe(true);
    expect((await checkRecord(rec, { env: 'production', fetch: host({ sha256: 'f'.repeat(64) }) })).reason).toMatch(/serves package ffffffffffff/);
    expect((await checkRecord(rec, { env: 'rehearsal', fetch: host(null) })).ok).toBe(false);
  });

  it('збірка з посвідченням: придатна, лише коли хост віддає її пакет; без assets — ні', async () => {
    const dir = path.join(tmp, 'pkg');
    tree(dir, { 'index.html': 'x', '__fest/index.html': 'f', '_next/static/a.js': 'a' });
    const id = writePackageId(dir, { commit: 'e'.repeat(40) });
    const rec = await makeRecord(dir, { env: 'rehearsal', workerCommit: 'e'.repeat(40) });
    expect(rec.worker).toBe('edge');
    expect((await checkRecord(rec, { env: 'rehearsal', fetch: host({ sha256: id.sha256 }) })).ok).toBe(true);
    expect((await checkRecord(rec, { env: 'rehearsal', fetch: host({ sha256: 'f'.repeat(64) }) })).ok).toBe(false);
    expect((await checkRecord({ ...rec, assets: undefined }, { env: 'rehearsal', fetch: host({ sha256: id.sha256 }) })).reason).toMatch(/no asset hashes/);
    fs.writeFileSync(path.join(dir, 'index.html'), 'changed');
    await expect(makeRecord(dir, { env: 'rehearsal', workerCommit: 'e'.repeat(40) })).rejects.toThrow(/does not match/);
  });

  it('файли, які wrangler читає сам: makeRecord несе їхні байти; --add-wrangler-reads дописує лише звірені з записом', async () => {
    const dir = path.join(tmp, 'out-prelaunch');
    tree(dir, { 'index.html': 'x', _redirects: '/a/ /b/ 301\n', _headers: '/*\n  X: y\n' });
    const rec = await makeRecord(dir, { env: 'production', workerCommit: 'c'.repeat(40) });
    expect(Buffer.from(rec.wranglerReads?._redirects ?? '', 'base64').toString()).toBe('/a/ /b/ 301\n');
    const bare = { ...rec, wranglerReads: undefined };
    expect((await checkRecord(bare, { env: 'production', fetch: host(null) })).reason).toMatch(/no bytes for _redirects, _headers/);
    const ok = addWranglerReads(bare, dir);
    expect(ok.ok && ok.added).toEqual(['_redirects', '_headers']);
    expect(ok.ok && ok.rec.wranglerReads).toEqual(rec.wranglerReads);
    // інша тека (інші байти того самого розміру) — відмова, запис не змінюється
    const other = path.join(tmp, 'other');
    tree(other, { 'index.html': 'x', _redirects: '/a/ /c/ 301\n', _headers: '/*\n  X: y\n' });
    expect(addWranglerReads(bare, other)).toEqual({ ok: false, reason: expect.stringMatching(/_redirects: sha256 differs from the record/) });
    fs.rmSync(path.join(other, '_headers'));
    fs.writeFileSync(path.join(other, '_redirects'), '/a/ /b/ 301\n');
    expect(addWranglerReads(bare, other)).toEqual({ ok: false, reason: expect.stringMatching(/_headers is missing/) });
  });
});
