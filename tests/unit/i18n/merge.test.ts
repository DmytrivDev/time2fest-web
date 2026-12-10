/** W29: scripts/i18n/merge.mjs on fixtures in a temp dir (never touches the real messages/). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module without types
import { runMerge } from '../../../scripts/i18n/merge.mjs';

const UK = { a: { hi: 'Привіт, {name}', n: '{n, plural, one {# день} few {# дні} many {# днів} other {# дня}}' }, pass: { buy: { consentAge: 'Мені 18' } }, prelaunch: { overrides: { x: 'ук' } } };
const EN = { a: { hi: 'Hi, {name}' }, pass: { buy: { consentAge: 'I am 18' } } };

let root: string;
let msgs: string;
let from: string;
const write = (p: string, o: unknown) => {
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, JSON.stringify(o, null, 2) + '\n');
};
const read = (l: string) => readFileSync(join(msgs, `${l}.json`), 'utf8');
const run = (dryRun = false) => runMerge({ from, messagesDir: msgs, dryRun, log: () => {} });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'merge-'));
  msgs = join(root, 'messages');
  from = join(root, 'scratch');
  mkdirSync(from);
  write(join(msgs, 'uk.json'), UK);
  write(join(msgs, 'en.json'), EN);
  write(join(msgs, 'es.json'), { pass: { buy: { consentAge: 'Tengo 18' } } });
  write(join(msgs, 'fr.json'), { pass: { buy: { consentAge: "J'ai 18" } } });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('scripts/i18n/merge.mjs', () => {
  it('порожня тека: нічого не змінює', () => {
    const before = ['uk', 'en', 'es', 'fr'].map(read);
    const r = run();
    expect(r.rejections).toEqual([]);
    expect(['uk', 'en', 'es', 'fr'].map(read)).toEqual(before);
  });

  it('приймає вкладений і плоский файл, пише в порядку uk', () => {
    write(join(from, 'es', 'a.json'), { a: { n: '{n, plural, one {# día} other {# días}}' } });
    write(join(from, 'es', 'b.json'), { 'a.hi': 'Hola, {name}' });
    const r = run();
    expect(r.rejections).toEqual([]);
    const es = JSON.parse(read('es'));
    expect(Object.keys(es.a)).toEqual(['hi', 'n']);
    expect(es.a.hi).toBe('Hola, {name}');
    expect(read('es').endsWith('}\n')).toBe(true);
    expect(read('es')).toBe(JSON.stringify(es, null, 2) + '\n');
  });

  it('--dry-run нічого не пише', () => {
    write(join(from, 'es', 'a.json'), { a: { hi: 'Hola, {name}' } });
    const before = read('es');
    const r = run(true);
    expect(r.rejections).toEqual([]);
    expect(read('es')).toBe(before);
  });

  it.each([
    ['ключ не з uk', { es: { zzz: 'x' } }],
    ['змінена uk-згода', { es: { pass: { buy: { consentAge: 'otro' } } } }],
    ['prelaunch.overrides', { es: { prelaunch: { overrides: { x: 'x' } } } }],
    ['ICU: інша змінна', { es: { a: { hi: 'Hola, {nombre}' } } }],
    ['порожнє значення', { es: { a: { hi: '' } } }],
  ])('відхиляє: %s', (_n, files) => {
    for (const [l, o] of Object.entries(files)) write(join(from, l, 'a.json'), o);
    const before = ['uk', 'en', 'es', 'fr'].map(read);
    const r = run();
    expect(r.rejections.length).toBeGreaterThan(0);
    expect(['uk', 'en', 'es', 'fr'].map(read)).toEqual(before);
  });

  it('відхиляє зміну значення uk', () => {
    write(join(from, 'uk', 'a.json'), { a: { hi: 'Інакше, {name}' } });
    expect(run().rejections.join()).toMatch(/uk values never change/);
  });

  it('new-keys: потрібні 4 значення, додається в усі файли', () => {
    write(join(from, 'new-keys.p1.json'), { 'a.fresh': { uk: 'Нове {x}', en: 'New {x}', es: 'Nuevo {x}', fr: 'Nouveau {x}' } });
    write(join(from, 'new-keys.p2.json'), { 'a.bad': { uk: 'Нове', en: 'New' } });
    const r = run();
    expect(r.rejections.join()).toMatch(/a\.bad/);
    expect(JSON.parse(read('uk')).a.fresh).toBeUndefined(); // rejection ⇒ nothing written
    rmSync(join(from, 'new-keys.p2.json'));
    const ok = run();
    expect(ok.rejections).toEqual([]);
    for (const l of ['uk', 'en', 'es', 'fr']) expect(JSON.parse(read(l)).a.fresh).toBeTruthy();
  });

  it('зберігає CRLF файлу', () => {
    writeFileSync(join(msgs, 'es.json'), (JSON.stringify({ pass: { buy: { consentAge: 'Tengo 18' } } }, null, 2) + '\n').replace(/\n/g, '\r\n'));
    write(join(from, 'es', 'a.json'), { a: { hi: 'Hola, {name}' } });
    run();
    expect(read('es')).toContain('\r\n');
    expect(read('es').replace(/\r\n/g, '')).not.toContain('\n');
  });
});
