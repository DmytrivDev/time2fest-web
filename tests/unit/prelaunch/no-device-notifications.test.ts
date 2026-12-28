import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const SKIP = new Set(['node_modules', '.next', 'out', 'out-prelaunch', 'graphify-out', '.claude', 'storybook-static', 'test-results', 'playwright-report']);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith('.next')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}

const sources = ['app', 'components', 'lib', 'stores', 'next.config.ts'].flatMap((d) => {
  const p = path.join(ROOT, d);
  return fs.existsSync(p) ? (fs.statSync(p).isDirectory() ? walk(p) : [p]) : [];
});

describe('prelaunch has no device notifications or client reminders (AC-33, AC-37)', () => {
  it('removed files stay removed', () => {
    for (const f of [
      'lib/api/http/prelaunchFactories.ts',
      'lib/prelaunch/noApi/httpFactories.ts',
      'lib/prelaunch/deviceNotifications.ts',
      'lib/prelaunch/reminders.ts',
      'components/prelaunch/ReminderWatcher.tsx',
    ]) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(false);
  });

  it('no module imports the removed ones', () => {
    const re = /(?:from|import)\s*\(?\s*['"][^'"]*(deviceNotifications|prelaunchFactories|ReminderWatcher|prelaunch\/reminders)['"]/;
    const bad = sources.filter((f) => re.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
    expect(bad).toEqual([]);
  });

  // One reader only (owner, 2026-12-28): it picks the words «in your schedule» once the server's reminder can no longer come.
  const LABEL = path.join(ROOT, 'components/schedule/useScheduledLabel.ts');

  it('no component calls isInReminderWindow (reminders come from the server)', () => {
    const bad = sources
      .filter((f) => /[\\/]components[\\/]/.test(f) && f !== LABEL)
      .filter((f) => fs.readFileSync(f, 'utf8').includes('isInReminderWindow'))
      .map((f) => path.relative(ROOT, f));
    expect(bad).toEqual([]);
  });

  it('the label reader only returns text: no timers, no notifications', () => {
    expect(fs.readFileSync(LABEL, 'utf8')).not.toMatch(/setTimeout|setInterval|Notification\b|useEffect|notify/);
  });
});
