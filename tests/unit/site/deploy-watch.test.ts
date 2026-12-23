// Сторож викладання (deploy-watch.mjs): аргументи, мітка збірки сторінки, обхід сторінок і шматків, підсумок 404.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildIdOf, DEFAULT_ORIGIN, parseArgs, runWatch, summarize, watchRound } from '../../../scripts/site/deploy-watch.mjs';

const site = (over: Record<string, Response | string> = {}) =>
  (async (url: string) => {
    const p = new URL(url).pathname;
    const map: Record<string, Response | string> = {
      '/': '<link rel="stylesheet" href="/_next/static/chunks/a.css"><script src="/_next/static/B1/_buildManifest.js"></script><script src="/_next/static/chunks/x.js"></script>',
      '/uk/': '<link rel="stylesheet" href="/uk/_next/static/chunks/u.css"><script src="/_next/static/chunks/x.js"></script>',
      '/_next/static/chunks/a.css': '@font-face{src:url(/_next/static/media/f.woff2)}',
      '/uk/_next/static/chunks/u.css': '.u{}',
      '/_next/static/B1/_buildManifest.js': 'm',
      '/_next/static/chunks/x.js': 'x',
      '/_next/static/media/f.woff2': 'w',
      ...over,
    };
    const v = map[p];
    if (v === undefined) return new Response('', { status: 404 });
    return typeof v === 'string' ? new Response(v) : v;
  }) as unknown as typeof globalThis.fetch;

describe('deploy-watch', () => {
  it('parseArgs: типові значення й перевірка', () => {
    expect(parseArgs([])).toEqual({ origin: DEFAULT_ORIGIN, pages: ['/', '/uk/'], durationS: 900, intervalS: 2, logFile: null, untilFile: null, builds: [] });
    expect(parseArgs(['--origin', 'https://time2fest.com/', '--pages', '/,/uk/,/pass/', '--duration', '60', '--interval', '1', '--log', 'w.jsonl'])).toEqual({
      origin: 'https://time2fest.com',
      pages: ['/', '/uk/', '/pass/'],
      durationS: 60,
      intervalS: 1,
      logFile: 'w.jsonl',
      untilFile: null,
      builds: [],
    });
    expect(() => parseArgs(['--pages', 'uk'])).toThrow(/starting with \//);
    expect(() => parseArgs(['--duration', '0'])).toThrow(/positive/);
    expect(() => parseArgs(['--origin', 'time2fest.com'])).toThrow(/origin/);
    expect(() => parseArgs(['--x'])).toThrow(/unknown/);
    expect(() => parseArgs(['--duration'])).toThrow(/needs a value/);
  });

  it('buildIdOf: мітка за повним набором шматків, не за одним CSS; з відомими збірками — їхній package-id', () => {
    // той самий CSS (однаковий вміст) в обох збірках; відрізняються скрипти
    const oldPage = ['/_next/static/css/same.css', '/_next/static/chunks/old.js'];
    const newPage = ['/_next/static/chunks/new.js', '/_next/static/css/same.css'];
    expect(buildIdOf(oldPage)).toMatch(/^set:[0-9a-f]{8}$/);
    expect(buildIdOf(oldPage)).not.toBe(buildIdOf(newPage));
    expect(buildIdOf([...oldPage].reverse())).toBe(buildIdOf(oldPage));
    const builds = [
      { id: 'a'.repeat(64), files: new Set(['_next/static/css/same.css', '_next/static/chunks/old.js', 'index.html']) },
      { id: 'b'.repeat(64), files: new Set(['_next/static/css/same.css', '_next/static/chunks/new.js', 'index.html']) },
    ];
    expect(buildIdOf(oldPage, builds)).toBe('pkg:aaaaaaaaaaaa');
    expect(buildIdOf(newPage, builds)).toBe('pkg:bbbbbbbbbbbb');
    expect(buildIdOf(['/_next/static/css/same.css'], builds)).toBe('pkg:aaaaaaaaaaaa+bbbbbbbbbbbb');
    expect(buildIdOf(['/_next/static/chunks/other.js'], builds)).toMatch(/^set:[0-9a-f]{8}\?$/);
    expect(buildIdOf([])).toBeNull();
  });

  it('watchRound: сторінки, усі їхні шматки й шрифти зі стилів; не-200 — промах із міткою збірки', async () => {
    const ok = await watchRound({ fetch: site(), origin: 'https://h', pages: ['/', '/uk/'] });
    // / + a.css + manifest + x.js + f.woff2 (зі стилю) ; /uk/ + u.css + x.js
    expect(ok.requests).toBe(8);
    expect(ok.misses).toEqual([]);
    expect(ok.builds['/']).toMatch(/^set:[0-9a-f]{8}$/);
    expect(ok.builds['/uk/']).toMatch(/^set:[0-9a-f]{8}$/);
    expect(ok.builds['/']).not.toBe(ok.builds['/uk/']);
    const bad = await watchRound({ fetch: site({ '/_next/static/chunks/x.js': new Response('', { status: 404 }) }), origin: 'https://h', pages: ['/', '/uk/'] });
    expect(bad.misses.map((m) => [m.page, m.url, m.status, m.build])).toEqual([
      ['/', '/_next/static/chunks/x.js', 404, ok.builds['/']],
      ['/uk/', '/_next/static/chunks/x.js', 404, ok.builds['/uk/']],
    ]);
  });

  it('summarize: унікальні адреси, кількість, перший і останній час', () => {
    const m = (t: string, url: string, status = 404) => ({ t, page: '/', build: 'B1', url, status });
    const s = summarize([
      { requests: 5, misses: [m('2026-12-23T14:04:01.000Z', '/a.js')] },
      { requests: 5, misses: [m('2026-12-23T14:04:03.000Z', '/a.js'), m('2026-12-23T14:04:03.000Z', '/b.css', 0)] },
      { requests: 5, misses: [] },
    ]);
    expect(s.rounds).toBe(3);
    expect(s.requests).toBe(15);
    expect(s.misses).toBe(3);
    expect(s.notFound).toBe(1);
    expect(s.urls[0]).toMatchObject({ url: '/a.js', count: 2, first: '2026-12-23T14:04:01.000Z', last: '2026-12-23T14:04:03.000Z', statuses: [404] });
  });

  it('runWatch: код 0 без промахів, 1 — з промахами', async () => {
    const clock = () => {
      let t = 0;
      return { now: () => t, sleep: async (ms: number) => void (t += ms) };
    };
    const logs: string[] = [];
    expect(await runWatch(['--origin', 'https://h', '--duration', '6', '--interval', '2'], { fetch: site(), log: (s) => logs.push(s), ...clock() })).toBe(0);
    expect(logs.join('\n')).toMatch(/3 rounds, 24 requests, 0 not 200/);
    const bad: string[] = [];
    const fetch = site({ '/uk/_next/static/chunks/u.css': new Response('', { status: 404 }) });
    expect(await runWatch(['--origin', 'https://h', '--duration', '2'], { fetch, log: (s) => bad.push(s), ...clock() })).toBe(1);
    expect(bad.join('\n')).toMatch(/404 ×1 \/uk\/_next\/static\/chunks\/u\.css/);
  });

  it('runWatch --until-file: зупиняється, щойно файл з\'явився (кінець викладання у workflow)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 't2f-watch-'));
    const flag = path.join(dir, 'done');
    let t = 0;
    const logs: string[] = [];
    const sleep = async (ms: number) => {
      t += ms;
      if (t >= 4000) fs.writeFileSync(flag, '');
    };
    expect(await runWatch(['--origin', 'https://h', '--duration', '600', '--interval', '2', '--until-file', flag], { fetch: site(), log: (s) => logs.push(s), now: () => t, sleep })).toBe(0);
    expect(logs.join('\n')).toMatch(/2 rounds, 16 requests, 0 not 200/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
