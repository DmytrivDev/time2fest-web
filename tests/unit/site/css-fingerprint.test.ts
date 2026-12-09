import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = 'scripts/site/css-fingerprint.mjs';

function page(css: string[], style = '') {
  const links = css.map((h) => `<link rel="stylesheet" href="${h}"/>`).join('');
  return `<html><head>${links}${style ? `<style>${style}</style>` : ''}<link rel="preload" href="/x.js"/></head></html>`;
}

function tree(prefix = '') {
  const dir = mkdtempSync(join(tmpdir(), 'fp-'));
  mkdirSync(join(dir, 'about'), { recursive: true });
  writeFileSync(join(dir, 'index.html'), page([`${prefix}/_next/a.css`, `${prefix}/_next/b.css`]));
  writeFileSync(join(dir, 'about', 'index.html'), page([`${prefix}/_next/b.css`], 'p{}'));
  writeFileSync(join(dir, '404.html'), page([`${prefix}/_next/a.css`]));
  return dir;
}

const run = (...args: string[]) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });

describe('css-fingerprint', () => {
  it('lists stylesheets in order and hashes inline styles', () => {
    const out = JSON.parse(execFileSync('node', [SCRIPT, tree()], { encoding: 'utf8' }));
    expect(Object.keys(out)).toEqual(['/404.html', '/about/index.html', '/index.html']);
    expect(out['/index.html']).toEqual(['/_next/a.css', '/_next/b.css']);
    expect(out['/about/index.html'][0]).toBe('/_next/b.css');
    expect(out['/about/index.html'][1]).toMatch(/^style:[0-9a-f]{12}$/);
  });

  it('--strip-prefix removes a leading prefix from hrefs', () => {
    const out = JSON.parse(execFileSync('node', [SCRIPT, tree('/uk'), '--strip-prefix', '/uk'], { encoding: 'utf8' }));
    expect(out['/index.html']).toEqual(['/_next/a.css', '/_next/b.css']);
  });

  it('--compare exits 0 on identical trees and 1 on a difference', () => {
    const d = mkdtempSync(join(tmpdir(), 'fpj-'));
    const a = join(d, 'a.json');
    const b = join(d, 'b.json');
    run(tree(), '--out', a);
    run(tree(), '--out', b);
    expect(run('--compare', a, a).status).toBe(0);
    expect(run('--compare', a, b).status).toBe(0);
    const other = tree();
    writeFileSync(join(other, 'index.html'), page(['/_next/b.css', '/_next/a.css']));
    const c = join(d, 'c.json');
    run(other, '--out', c);
    const res = run('--compare', a, c);
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('/index.html');
  });
});
