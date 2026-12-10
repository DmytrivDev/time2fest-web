import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

/** Reads T2F_WEB_PORT from server/.env.local (same line format as server/test/integration/global-setup.ts). */
function webPort(): string | undefined {
  const file = path.join(process.cwd(), 'server', '.env.local');
  if (!fs.existsSync(file)) return undefined;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (m && m[1] === 'T2F_WEB_PORT') return m[2];
  }
  return undefined;
}

const port = webPort();
const baseURL = process.env.T2F_E2E_BASE ?? (port ? `http://127.0.0.1:${port}` : undefined);

// No webServer: the integration build and the server are started by `pnpm build:int`, `pnpm serve:int`, `pnpm stack`.
// The build is mixed (catalog over http, the other domains on sim, time machine = a view of the SERVER test clock, SPEC-07),
// so every domain e2e runs here unchanged. Smoke for the catalog switch (SPEC-04 W53 step 5): `tests/e2e/us2-country.spec.ts`.
//
// NFR-4: the time machine now moves ONE shared server clock, so every spec that uses it runs serially in `server-clock`
// and nowhere else. Two invocations (the serial one first):
//   npx playwright test -c playwright.http.config.ts --project=server-clock --workers=1
//   npx playwright test -c playwright.http.config.ts --project=phone --project=desktop --workers=1
// Many other domain specs also set the time machine (`?t=`, `gotoAt`) and so move the same server clock: in this
// config every project runs on ONE worker (two parallel workers made them overwrite each other's clock).
// `server-clock` needs T2F_E2E_SERVER=http://127.0.0.1:<server port> (test doors answer on loopback only).
// SPEC-25: the integration build is assembled per locale; specs open the Ukrainian site at `/uk/…` (en = root, es/fr under `/<l>/`).
// `edge-offline` is a separate project against a production-mode edge: see tests/e2e/edge-offline/server-stopped.spec.ts.
//
// Matching is by path under tests/e2e (testMatch/testIgnore), never by a worktree-path grep: a worktree named
// `spec-07-clock-server` would otherwise match every file.
const E2E = '.tests.e2e.'; // `.` = either path separator, no backslashes to escape
const CLOCK_SPECS = ['global-states', 'us1-air', 'us16-notifications', 'us17-pass', 'us3-room', 'us7-tv', 'us8-time-machine', 'us9-auth'];
const clockSpecs = new RegExp(`${E2E}(server-clock.[^.]*[.]spec[.]ts|(${CLOCK_SPECS.join('|')})[.]spec[.]ts)$`);
const edgeOffline = new RegExp(`${E2E}edge-offline.[^.]*[.]spec[.]ts$`);
const siteState = new RegExp(`${E2E}site-state.[^.]*[.]spec[.]ts$`);
// SPEC-25 (W39): language e2e over the assembled per-locale build, run with `--project=i18n`.
const i18nSpecs = new RegExp(`${E2E}i18n.[^.]*[.]spec[.]ts$`);

export default defineConfig({
  testDir: './tests/e2e',
  testIgnore: /.*\.prod\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', baseURL },
  projects: [
    { name: 'phone', use: { viewport: { width: 390, height: 844 } }, testIgnore: [/.*\.prod\.spec\.ts/, clockSpecs, edgeOffline, siteState, i18nSpecs] },
    { name: 'desktop', use: { viewport: { width: 1520, height: 900 } }, testIgnore: [/.*\.prod\.spec\.ts/, clockSpecs, edgeOffline, siteState, i18nSpecs] },
    {
      name: 'server-clock',
      use: { viewport: { width: 1520, height: 900 } },
      testMatch: clockSpecs,
      testIgnore: /.*\.prod\.spec\.ts/,
      fullyParallel: false,
    },
    {
      // SPEC-08 (AC-44, AC-52, AC-53): serial, they move the shared server clock / start their own edge. Run with
      //   npx playwright test -c playwright.http.config.ts --project=site-state --workers=2
      // (one worker per file group is enough: the files run in order inside the project, `fullyParallel: false`).
      name: 'site-state',
      use: { viewport: { width: 1520, height: 900 } },
      testMatch: siteState,
      fullyParallel: false,
    },
    {
      // SPEC-25 W39 (AC-4, 7, 9, 10, 11, 29, NFR-2): the assembled int build; locales from `T2F_I18N_LOCALES` (default en,uk,es,fr).
      // The default viewport is desktop 1440×900; specs that care set 375×812 themselves. Run:
      //   npx playwright test -c playwright.http.config.ts --project=i18n --workers=2
      name: 'i18n',
      use: { viewport: { width: 1440, height: 900 } },
      testMatch: i18nSpecs,
      fullyParallel: false,
    },
    {
      name: 'edge-offline',
      use: { viewport: { width: 1520, height: 900 }, baseURL: process.env.T2F_EDGE_BASE },
      testMatch: edgeOffline,
      fullyParallel: false,
    },
  ],
});
