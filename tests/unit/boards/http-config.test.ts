import { describe, expect, it } from 'vitest';
import config from '../../../playwright.http.config';

describe('playwright.http.config', () => {
  it('runs at most 2 workers and starts no web server', () => {
    expect(config.workers).toBeLessThanOrEqual(2);
    expect(config).not.toHaveProperty('webServer');
  });

  it('has phone and desktop projects, the serial server-clock, site-state, i18n (SPEC-25 W39) and edge-offline projects, and ignores prod specs', () => {
    expect(config.projects?.map((p) => p.name)).toEqual(['phone', 'desktop', 'server-clock', 'site-state', 'i18n', 'edge-offline']);
    const serverClock = config.projects?.find((p) => p.name === 'server-clock');
    expect(serverClock?.fullyParallel).not.toBe(true);
    expect(String(config.testIgnore)).toContain('prod');
    // The language e2e run only in `i18n` (assembled per-locale build), never in phone/desktop.
    for (const name of ['phone', 'desktop']) expect(String(config.projects?.find((p) => p.name === name)?.testIgnore)).toContain('i18n');
  });
});
