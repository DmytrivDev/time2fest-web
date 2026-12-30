import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { R2_PREFIX_PATTERN } from '../src/env';

type Env = {
  triggers?: { crons?: string[] };
  workers_dev?: boolean;
  preview_urls?: boolean;
  assets?: { directory?: string; html_handling?: string; not_found_handling?: string; run_worker_first?: string[] };
  vars?: Record<string, string>;
  r2_buckets?: { binding?: string; bucket_name?: string }[];
} & Record<string, unknown>;

const config = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8')) as {
  env: Record<string, Env>;
} & Record<string, unknown>;
/** The R2 bucket of each environment (docs/services/cloudflare.md, 2026-11-16); prelaunch has none. */
const BUCKETS: Record<string, string> = {
  test: 'time2fest-test',
  rehearsal: 'time2fest-rehearsal',
  production: 'time2fest-prod',
};
const PRELAUNCH_FIRST = (
  JSON.parse(readFileSync(new URL('../../prelaunch/wrangler.json', import.meta.url), 'utf8')) as {
    assets: { run_worker_first: string[] };
  }
).assets.run_worker_first;
const NAMES = ['test', 'rehearsal', 'prelaunch', 'production'] as const;

describe('wrangler.json', () => {
  it('declares exactly the four environments', () => {
    expect(Object.keys(config.env).sort()).toEqual([...NAMES].sort());
  });

  it('counts visits only where the counter Worker of the same environment exists', () => {
    const stats = JSON.parse(readFileSync(new URL('../../stats/wrangler.json', import.meta.url), 'utf8')) as { name: string; env: Record<string, { name?: string }> };
    for (const name of NAMES) {
      const bindings = (config.env[name] as { durable_objects?: { bindings: unknown[] } }).durable_objects?.bindings;
      if (!stats.env[name]) expect(bindings, name).toBeUndefined();
      else expect(bindings, name).toEqual([{ name: 'STATS', class_name: 'SiteStats', script_name: stats.env[name].name ?? `${stats.name}-${name}` }]);
    }
  });

  for (const name of NAMES) {
    it(`${name}: assets, worker-first API paths, no workers.dev bypass`, () => {
      const env = config.env[name]!;
      expect(env.assets?.directory).toBeTruthy();
      if (name === 'rehearsal' || name === 'production') {
        // SPEC-22b M1: ті самі шляхи «спершу Worker», що й у передстартовому Worker-і; стан сайту (2026-12-22) — плюс
        // `/*` для сторінок і винятки `!/…` для статики.
        // Wrangler відкидає шаблони, які `/*` робить зайвими, тож шляхи передстарту покриває `/*` (перевірка нижче).
        const first = env.assets?.run_worker_first ?? [];
        expect(first[0]).toBe('/*');
        expect(first.slice(1).every((p) => p.startsWith('!/')), name).toBe(true);
        expect(PRELAUNCH_FIRST.length).toBeGreaterThan(0);
        expect(env.assets?.not_found_handling).toBe('404-page');
      } else {
        expect(env.assets?.run_worker_first).toEqual(['/api', '/api/*']);
      }
      expect(env.assets?.html_handling).toBe('force-trailing-slash');
      expect(env.workers_dev).toBe(false);
      expect(env.preview_urls).toBe(false);
    });
  }

  it('prelaunch has no ORIGIN_URL and its own assets directory', () => {
    expect(config.env.prelaunch!.vars).not.toHaveProperty('ORIGIN_URL');
    const others = NAMES.filter((n) => n !== 'prelaunch').map((n) => config.env[n]!.assets?.directory);
    expect(others).not.toContain(config.env.prelaunch!.assets?.directory);
  });

  it('holds no secret-looking var', () => {
    for (const name of NAMES) {
      for (const key of Object.keys(config.env[name]!.vars ?? {})) {
        expect(key).not.toMatch(/secret|token|key|password/i);
      }
    }
  });

  it('AC-32: no `cache` key at the top level or in any env', () => {
    expect(config).not.toHaveProperty('cache');
    for (const name of NAMES) expect(config.env[name], name).not.toHaveProperty('cache');
  });

  it('SITE_BUCKET: bound only in rehearsal (its bucket, prefix `rehearsal/`); never in test, production or prelaunch', () => {
    expect(config).not.toHaveProperty('r2_buckets');
    expect(config.env.rehearsal!.r2_buckets).toEqual([
      { binding: 'SITE_BUCKET', bucket_name: BUCKETS.rehearsal },
    ]);
    expect(config.env.rehearsal!.vars?.R2_PREFIX).toBe('rehearsal/');
    for (const name of ['test', 'production', 'prelaunch'] as const) {
      expect((config.env[name]!.r2_buckets ?? []).filter((b) => b.binding === 'SITE_BUCKET'), name).toEqual([]);
      expect(config.env[name]!.vars, name).not.toHaveProperty('R2_PREFIX');
    }
  });

  it('S8-06: every env that binds SITE_BUCKET has an R2_PREFIX the edge accepts, named after the env', () => {
    for (const name of NAMES) {
      const binds = (config.env[name]!.r2_buckets ?? []).some((b) => b.binding === 'SITE_BUCKET');
      if (!binds) continue;
      const prefix = config.env[name]!.vars?.R2_PREFIX;
      expect(prefix, name).toMatch(R2_PREFIX_PATTERN);
      expect(prefix, name).toBe(`${name}/`);
    }
  });

  it('SPEC-22a AC-7: the origin-check cron runs every minute in rehearsal, prelaunch and production; never in test', () => {
    expect(config).not.toHaveProperty('triggers');
    for (const name of ['rehearsal', 'prelaunch', 'production'] as const) {
      expect(config.env[name]!.triggers?.crons, name).toEqual(['* * * * *']);
    }
    expect(config.env.test!.triggers?.crons ?? []).toEqual([]);
  });

  it('SPEC-22a: production writes the ops state through OPS_BUCKET (its bucket, prefix `production/`), nowhere else', () => {
    // Security review S1: a dedicated ops bucket, never the R/W catalog/backup bucket `time2fest-prod`.
    expect(config.env.production!.r2_buckets).toEqual([{ binding: 'OPS_BUCKET', bucket_name: 'time2fest-prod-ops' }]);
    expect(JSON.stringify(config.env.production!.r2_buckets)).not.toContain(`"${BUCKETS.production}"`);
    expect(config.env.production!.vars?.OPS_R2_PREFIX).toBe('production/');
    expect(config.env.production!.vars?.OPS_R2_PREFIX).toMatch(R2_PREFIX_PATTERN);
    for (const name of ['test', 'rehearsal', 'prelaunch'] as const) {
      expect((config.env[name]!.r2_buckets ?? []).filter((b) => b.binding === 'OPS_BUCKET'), name).toEqual([]);
    }
  });

  it('SPEC-22b [А5]: production — той самий Worker, що тримає time2fest.com (t2f-prelaunch): перемикання й відкат — versions deploy', () => {
    expect((config.env.production as { name?: string }).name).toBe('t2f-prelaunch');
    for (const name of ['test', 'rehearsal', 'prelaunch'] as const) expect((config.env[name] as { name?: string }).name).toBeUndefined();
  });
  it('лічильник воронки (2026-12-22): FUNNEL лише в production, той самий датасет, що в передстарті', () => {
    const pre = JSON.parse(readFileSync(new URL('../../prelaunch/wrangler.json', import.meta.url), 'utf8')) as {
      analytics_engine_datasets?: unknown;
    };
    expect(config.env.production!.analytics_engine_datasets).toEqual(pre.analytics_engine_datasets);
    expect(config.env.production!.analytics_engine_datasets).toEqual([{ binding: 'FUNNEL', dataset: 't2f_funnel' }]);
    for (const name of ['test', 'rehearsal', 'prelaunch'] as const) expect(config.env[name]!.analytics_engine_datasets, name).toBeUndefined();
  });

  describe('стан сайту (2026-12-22)', () => {
    type Kv = { binding?: string; id?: string };
    /** Шаблон run_worker_first → RegExp (`*` — будь-що, глибоко). */
    const re = (p: string) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    const runsFirst = (patterns: string[], path: string) =>
      patterns.filter((p) => !p.startsWith('!')).some((p) => re(p).test(path)) &&
      !patterns.filter((p) => p.startsWith('!')).some((p) => re(p.slice(1)).test(path));

    it('SITE_STATE: KV лише в rehearsal і production', () => {
      for (const name of ['rehearsal', 'production'] as const) {
        const kv = (config.env[name]!.kv_namespaces ?? []) as Kv[];
        expect(kv.filter((k) => k.binding === 'SITE_STATE'), name).toHaveLength(1);
      }
      for (const name of ['test', 'prelaunch'] as const) expect(config.env[name]!.kv_namespaces, name).toBeUndefined();
    });

    for (const name of ['rehearsal', 'production'] as const) {
      it(`${name}: Worker першим для сторінок і RSC, але не для статики; маршрути Worker-а не затінені`, () => {
        const first = config.env[name]!.assets!.run_worker_first!;
        expect(first.length).toBeLessThanOrEqual(100);
        for (const path of ['/', '/pass/', '/uk/pass/', '/country/ua/index.txt', '/pass/__next._full.txt', '/__fest/x/', '/s/abcdefgh', '/api/state'])
          expect(runsFirst(first, path), path).toBe(true);
        for (const path of ['/_next/static/chunks/a.js', '/uk/_next/static/a.css', '/flags/ua.svg', '/scenes/ua.webp', '/media/photos/a.jpg', '/favicon.ico', '/sitemap.xml'])
          expect(runsFirst(first, path), path).toBe(false);
        for (const path of PRELAUNCH_FIRST.map((p) => p.replace('*', 'x')))
          expect(runsFirst(first, path), path).toBe(true);
      });
    }
  });
});
