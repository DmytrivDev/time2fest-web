# Implementation plan: Zone and US-region pages `/country/<urlSlug>/<slug>/` in 4 locales, 301 from multi-zone country pages, tabs as links, own SEO, 9 new US city-events, China single zone, kit keys `ISO@zone@region` (SPEC-24)

**Route** — A (spec-driven).
**Requirements source** — `docs/specs/SPEC-24-zone-pages.md` (Status: approved; no open questions). AC-1…AC-35, NFR-1…NFR-3, EC-1…EC-8, owner decisions В1–В17, session decisions [А1]–[А11]. This plan implements them; gaps → **Spec follow-ups**.
**Execution mode** — single conductor, sequential phases, at most two lanes with disjoint files. Lane A = data, routes, site, SEO, redirects, links. Lane B = contracts/server, kits pipeline, tests and CI.
**Out of scope** — spec Non-goals: new scenes/photos/texts/stamp art for regions; stream search for new cities; chat rooms per region; checkout, Creem, email copy; deploying anything; publishing kits.

Repository root for every path = worktree `D:/Work/Pets/Time2Fest/web/.claude/worktrees/spec-24` (branch `spec-24-zone-pages`, base `master` `b563407b` + spec commits). Branch name `spec-24-*` derives slot 48 > `MAX_SLOT` 47 (`server/scripts/lib/worktree.mjs:9,66-79`) → **`T2F_SLOT=5`** for every server/stack command (ports and DB names per `local-stack`).

`NOTES` = `C:/Users/ADMIN/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_359ad0f2-bcef-4e10-835b-0930d88a93eb/spec-24` (research, shots, reports — never committed).
`KITS` = `D:/Work/Pets/Time2Fest/dashboard/data/country-kits` (outside the web repo, not in CI; edited in place, no git — keep a `.bak` copy of each script in `NOTES/kits-bak/` before editing).

- Do not commit, never push (the conductor commits after each phase). Never stage `tsconfig.json`.
- Never read: `research_data/**`, `dashboard/secrets/**`, `.env*` except examples, `**/reference-boards/**`, `out*/`, `.next*/`, `docs/archive/**`, `Old Project/**`, `graphify-out/graph.json`, `pnpm-lock.yaml`, `docs/decision.md` whole (grep + range).
- No new dependency. Data files `data/schedule.json`, `data/countries.json`, `data/schedule.schema.json`, `data/prelaunch/names/*.json`, `data/prelaunch/countries.json` are **generated** — edit the seed/generator, then `pnpm data:schedule` and `pnpm data:prelaunch` (python `-X utf8`, tzdata 2026.6).
- Machine 16 GB: ≤2 implementers; Vitest `--maxWorkers=2`; Playwright `--workers=2`; one build at a time; check free space on D: before any build (< 15 GB → delete only this worktree's `out-*`/`.next-*`). **No full verify, no multi-locale full-site build, no full e2e on the laptop** — those run on GitHub Actions (L).

### Command shorthands
- **web files** = `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **server files** = same triple in `server/`.
- **one int file** = in `server/`: `T2F_SLOT=5 node scripts/lock.mjs --mode shared -- npx vitest run -c vitest.integration.config.ts --maxWorkers=1 test/integration/<file>`.
- **prelaunch dev** = `pnpm dev:prelaunch` on its own port (never 3000), for targeted Playwright and shots.

## Planner decisions

**D1 — One page model for all builds.** New module `packages/rules/src/pages/countryPages.ts` (pure, no data import): `zonePagePath(urlSlug, pageSlug?)` → `/country/<urlSlug>/` or `/country/<urlSlug>/<pageSlug>/`; `countryPages(country, cities)` → ordered pages `{slug, zoneId, regionId?, cityIds, main}` (order = zone midnight, then region order; main page = page of `mainCityId`). Site (`lib/pages/countryPages.ts` binds data), prelaunch and server all call it — one rule for tabs, links, sitemap, redirects and mail links (AC-17, AC-20).

**D2 — Source of slugs and regions = the seed.** `scripts/seed/countries.seed.json` city gets optional `pageSlug` (main city of every zone of a multi-zone country; every US city) and `regionId` (US only); the generator copies them to `data/schedule.json` and its schema; `canary` → `canary-islands`, `easter` → `easter-island`, US cities → region slug (В11, В12). Region descriptions (states, names and "у …" forms in 4 locales, split-state notes) → `data/prelaunch/regions.json` (hand-written data file, validated by a unit test). The catalog contract gains optional `urlSlug` (country), `pageSlug`, `regionId` (city) — additive (AC-21).

**D3 — Routes.** Prelaunch: new `app/[locale]/country/[slug]/[page]/page.pl.tsx`; `[slug]/page.pl.tsx` keeps generating only single-zone countries (multi-zone bases are served by `_redirects` only, no HTML). Full site: new `app/(live)/country/[slug]/[page]/page.tsx`; `[slug]/page.tsx` for a multi-zone country renders a tiny client redirect page (`noindex`, canonical → main page, maps `?zone=`/`?e=`/`&s=`, AC-8). Both `dynamicParams = false`. `CountryPage`/`CountryLive` take `pageSlug` from the route instead of `useState`/`?zone=`.

**D4 — Tabs are links, same component.** `CountryHeader` gets `zones[].href` and renders `NextLink` with `role` removed, `aria-current="page"` on the active one; `data-zone-option`, classes and sizes unchanged. US groups: a separator element between zone groups that reuses an existing caption/badge class (implementer picks from `CountryHeader.module.css` / design tokens, names it in the report; no new values). Height parity is measured, not assumed (AC-13).

**D5 — 301s.** `scripts/prelaunch/seo-files.mjs` `redirectsFile()` adds base → main page lines for every multi-zone country × 4 prefixes (+ `/en/`) × 2 forms, and re-targets `old-country-slugs.json` entries that denote a non-main zone (`bougainville`, `easter-island`, others found by matching old slug ↔ city) directly to the zone page. `check.mjs` asserts limits (NFR-1) and that every destination resolves to a file. Demo: `vercel.json` redirects for multi-zone bases (permanent).

**D6 — Catalog import removes Urumqi explicitly.** `importPlan` today never deletes (`server/src/domain/catalog/importPlan.ts`). Add a `remove` kind for cities/events absent from the file **only when the row was imported and never admin-edited**; dry-run lists them, the journal records them with undo, as for `change`. Stored schedules: the server's schedule read/write path drops ids of events that no longer exist before `validateScheduleIds` (AC-35). One Payload migration adds `cities.regionId`, `cities.pageSlug`, `countries.urlSlug`.

**D7 — New US cities (В15, [А11]).** Seed: `boston`, `washington`, `miami`, `detroit`, `dallas`, `nashville`, `st-louis`, `phoenix`, `seattle` (`main:false`, `celebrationType: countdown-only`, no landmark — as `las-vegas`), `mapPoint` by `x=(lon+180)/360, y=(90-lat)/180` (4 decimals; coordinates from Wikipedia/Wikidata, recorded in `NOTES/cities.md`); en/es/fr names in `scripts/prelaunch/names-esfr.json` / `CITY_EN` (`gen-data.mjs:99`) — real exonyms (es `Washington`, `San Luis`; fr `Saint-Louis`). Stamp art is per country (`illustrationId`) → automatically the US postcard (the "запасний" stamp). `MAP_CITY_IDS` (20 labels) unchanged — the new cities are points, not labels (Spec follow-up 2). Expected counts 297 → 305 cities/events in `tests/contract/catalog.suite.ts:64-66`, `server/test/unit/import-plan.test.ts:27`.

**D8 — Fallback for units without a kit** = the existing non-main-zone fallback (`CountryPage.tsx:71-106`): country postcard, no photo, country story under the country name; H1/title from the region or city name. Indexable only if the unit's own kit exists (generalised `countryIndexable(iso)` → `unitIndexable(unitKey)`), else `noindex`, no hreflang, not in sitemap (В14).

## Spec follow-ups
1. AC-31 "own stamp (fallback for now)": stamp art is per country, so all US events show the US postcard until per-unit stamps exist. Per-unit stamp art is the kits pipeline's later work; confirm no per-event stamp is expected in this wave.
2. AC-30 "point on the map": new cities get `mapPoint` (dots, tooltips, zone panel); the 20 labelled cities (`lib/map/model.ts:96-99`) stay as they are.
3. Deep South (`nashville`, UTC−6) and Great Lakes-east (`detroit`, UTC−5): cities chosen by [А11] largest-MSA rule; the data phase records the Census 2020 figures; the orchestrator may swap before D-phase.

## Requirements traceability
| AC | Phases / items |
|---|---|
| AC-1, AC-2, AC-5 | R1 (W6–W8), L |
| AC-3, AC-4 | D (W2, W3), R1 (W6) |
| AC-6, AC-7, NFR-1 | R2 (W12, W13) |
| AC-8, AC-9 | R1 (W8), R2 (W14) |
| AC-10…AC-13 | R1 (W9, W10), E (W27) |
| AC-14…AC-16 | R1 (W11), R2 (W11a) |
| AC-17, AC-18, AC-22 | K (W15, W16) |
| AC-19 | R2 (W12) |
| AC-20, AC-21 | S (W18–W21) |
| AC-23, AC-24 | P (W22–W24) |
| AC-25, AC-26 | K (W17), L (diff check) |
| AC-27, AC-28 | V (W25, W26), L |
| AC-29, AC-33 | D (W1–W4) |
| AC-30, AC-31, AC-32 | D (W4), S (W20), V (W26) |
| AC-34, AC-35 | D (W1), S (W19, W20) |
| NFR-2, NFR-3 | L |

## Affected surface
| Area | Files |
|---|---|
| Seed and generators | `scripts/seed/countries.seed.json`, `scripts/build_schedule.py`, `scripts/prelaunch/gen-data.mjs`, `scripts/prelaunch/names-esfr.json`; regenerated `data/schedule.json`, `data/schedule.schema.json`, `data/countries.json`, `data/prelaunch/{countries,names/*}.json`; new `data/prelaunch/regions.json` |
| Contracts and rules | `packages/contracts/src/{catalog.ts,catalog.schemas.ts}`, contract-surface snapshot; new `packages/rules/src/pages/countryPages.ts` + test + export |
| Server | `server/src/collections/catalog/{cities,countries}.ts`, migration, `server/src/payload-types.ts`, `server/src/domain/catalog/{fromData,assemble,importPlan}.ts`, `server/src/catalog/import.ts`, `server/src/domain/rights/schedule.ts`, `server/src/notifications/live.ts:85-88`, `reminderMail.ts:158`, `server/src/registries/subscribers.ts:155`; tests `server/test/unit/import-plan.test.ts`, new unit/int tests |
| Site types and data | `lib/data/types.ts`, `lib/data/load.ts` (to confirm), new `lib/pages/countryPages.ts` |
| Routes | new `app/(live)/country/[slug]/[page]/page.tsx`, `app/[locale]/country/[slug]/[page]/page.pl.tsx`; `app/(live)/country/[slug]/page.tsx`, `app/[locale]/country/[slug]/page.pl.tsx` |
| Country UI | `components/country/{CountryHeader.tsx,CountryHeader.module.css (to confirm),FocusFromUrl.tsx,useCountryPlayer.ts,countryHelpers.ts,CountryLive.tsx}`, `components/prelaunch/CountryPage.tsx`, `components/prelaunch/SiteProvider.tsx` |
| SEO and redirects | `lib/prelaunch/{seo.ts,siteData.ts,kits.ts,href.ts}`, `lib/i18n/fullSiteMeta.ts`, `content/prelaunch/seo-meta.json` (read only), `messages/*.json` (`prelaunch.meta.zone.*` only), `scripts/prelaunch/{seo-files,routes,check,build}.mjs`, `scripts/site/check.mjs`, `vercel.json` |
| Links | `lib/live/countryHref.ts`, `lib/prelaunch/countryHref.ts`, `lib/map/model.ts:90,148,170`, `components/stamp/Share.tsx:202`, `lib/notifications/demo.ts:9`, other callers from the survey (`lib/live/{countryData,homeData}.ts`, `lib/passport/passport.ts`, `lib/rating/rating.ts`, `lib/schedule/scheduleCountry.ts`, `lib/prefest/model.ts`, `lib/api/sim/NotificationsGenerator.tsx`, `components/player/PlayerBlock.tsx`, `components/country/useCountryStreams.ts`) |
| Kits pipeline | `KITS/_build/{queue,publish-plan,publish-apply,publish-payload}.mjs`, `dashboard/data/country-pipeline.json` (`skipped` cn+6 note), `lib/prelaunch/kits.ts` |
| Tests and CI | `tests/e2e/i18n/country-zone.spec.ts`, `tests/e2e/us2-country.spec.ts`, `us10-schedule`, `us1-map`, `perf-sc001`, `i18n/{switcher,links}`, `server-clock/prelaunch-account.spec.ts`; new `tests/e2e/i18n/zone-pages.spec.ts`; unit tests listed per item; `tests/contract/catalog.suite.ts`; `.github/workflows/verify.yml` (`demo-unchanged` allow-list) |
| Docs | `docs/specs/README.md`; docs patch for root `docs/site/*`, `specs/002-backend/waves.md`, `docs/process.md` (text in `NOTES/docs-patch.md`) |

## Contract changes
- Wire contract: **yes** — catalog: optional `urlSlug` (country), `pageSlug`, `regionId` (city); additive only (contract-surface check). Gate `contract-conformance` (catalog sim + http).
- Payload migration: **yes** — three nullable text columns; non-destructive. Gate `migration-safety`.
- Layout fidelity: **yes** — country page boards (AU, US, one single-zone) uk 1440/375; tab-block height parity. Gate `layout-fidelity` on country boards only.
- Seed and fixtures: **yes** — schedule seed, contract counts 297 → 305. Gate `seed-and-fixtures`.

## Work items

### D — Data: seed, generator, regions, China (A, sonnet)
- **W1** Seed: delete `urumqi` from CN; add the 9 US cities (D7) with `regionId`; add `pageSlug` (D2) to main cities of all multi-zone country-zones and to all 15 US cities (existing 6: `new-york`→new-york, `chicago`→chicago, `denver`→rocky-mountains, `los-angeles`/`las-vegas`→california-nevada, `anchorage`→alaska, `honolulu`→hawaii). Coordinates + MSA figures → `NOTES/cities.md`. AC-29, AC-33, AC-34.
- **W2** `build_schedule.py`: copy `pageSlug`, `regionId` to the schedule and `schema()`; invariants: every multi-zone country-zone's main city has `pageSlug`, `pageSlug` unique per country and `^[a-z0-9-]+$`, US cities all have `regionId`. Regenerate (`pnpm data:schedule`). AC-3.
- **W3** `gen-data.mjs` + `names-esfr.json`: en/es/fr names of new cities, remove Urumqi; `data/prelaunch/countries.json` unchanged except regenerated names. New `data/prelaunch/regions.json` (15 regions: id, zoneId, order, states, names + "у …" forms uk/en/es/fr from decision 25.11, split-state notes for FL KY IN MI TN KS NE SD ND TX ID OR) + `tests/unit/data/regions.test.ts` (every US city's `regionId` exists, each region has ≥1 city, one main per region). Translation en/es/fr by glossary; T-check by a second fresh agent (W3b, sonnet) as in SPEC-25 В7. AC-4, AC-14.
- **W4** Types and loader: `lib/data/types.ts` (`City.regionId?`, `City.pageSlug?`), contracts `catalog.ts`/`catalog.schemas.ts` (additive), contract-surface update; fix counts 297→305 (`tests/contract/catalog.suite.ts`, `server/test/unit/import-plan.test.ts`); run `tests/unit/data/*`, `tests/unit/schedule/*`, `packages/rules` schedule tests. AC-21, AC-29, AC-32.
- Verify: web files on changed files; `npx vitest run --maxWorkers=2 tests/unit/data tests/unit/schedule`; `pnpm data:prelaunch --check`; `cd packages/contracts && npx vitest run`.

### S — Server: migration, import remove, schedule pruning, mail links (B, **opus** — import deletion and stored-data semantics; after D)
- **W18** Payload: `cities.regionId`, `cities.pageSlug`, `countries.urlSlug` (nullable), migration, `payload-types.ts`, `fromData.ts` `IMPORTED_FIELDS`, `assemble.ts`. AC-21.
- **W19** `importPlan` `remove` kind (D6): only imported, non-admin-edited rows; dry-run output, journal + undo; idempotent second run = no changes. Unit + one int test (`catalog-import-remove.int.test.ts`): Urumqi city/event removed, CN `zoneIds` = `[utc+0800]`, `utc+0600` representative → omsk. AC-34, AC-35.
- **W20** `domain/rights/schedule.ts`: drop unknown/removed event ids from a stored schedule on read and before validate on write; test with `evt_urumqi_2027`; test that two US events in one zone count one country (AC-32).
- **W21** `zonePagePath` in `notifications/live.ts`, `reminderMail.ts`, `registries/subscribers.ts`: event → `/country/<urlSlug>/<pageSlug>/?e=<id>` (single-zone → `/country/<urlSlug>/?e=`); chat reply → main page; existing mail tests updated for paths only; copy unchanged. AC-20, AC-26.
- Verify: server files; one int file × 2 (`catalog-import-remove`, existing reminder-mail int); `migration-safety` gate at L.

### R1 — Routes, page model, tabs, content (A, **opus** — routing for two builds, client redirect page, accessibility of tabs; after D)
- **W5** `packages/rules/src/pages/countryPages.ts` + tests (order, main page, US regions, single-zone → one page without slug, unknown slug). `lib/pages/countryPages.ts` binds site data. AC-1, AC-3, AC-4.
- **W6** Prelaunch route `app/[locale]/country/[slug]/[page]/page.pl.tsx` (static params from the model × locales via layout); `[slug]/page.pl.tsx` → single-zone countries only. AC-1, AC-2, AC-5.
- **W7** Full-site route `app/(live)/country/[slug]/[page]/page.tsx`; demo keeps catalog slugs per SPEC-25 D5 (`IS_DEMO_BUILD`) — zone segment the same. AC-1.
- **W8** Full-site base page for multi-zone countries = client redirect (`noindex`, canonical → main page; `?zone=`/`?e=`/`&s=` → page; unknown → main page; `location.replace`). Zone page: `?e=` of another page → replace (AC-9). AC-8, AC-9.
- **W9** `CountryHeader`: tabs/sheet options as links (D4); `aria-current`; keep `data-zone-option`. AC-10, AC-11.
- **W10** US: 15 tabs grouped by zone with separator (existing caption/badge style); phone sheet groups. AC-13.
- **W11** `CountryPage` (prelaunch) and `CountryLive` (full) read the page from the route; content per unit (story/scene/media by unit key with fallback D8), H1/title with region/city name, split-state note (`regions.json`), FAQ midnight of the page's zone, neighbours of the page's zone. Language switcher keeps the page (AC-12). AC-12, AC-14, AC-15.
- Verify: web files; unit tests of W5; **prelaunch dev** + targeted Playwright `tests/e2e/i18n/zone-pages.spec.ts` (written in V, run here on AU/US/JP uk only, `--workers=2`).

### R2 — SEO, sitemap, redirects, checks (A, sonnet; after R1)
- **W11a** `seo.ts`: `zoneMetadata(locale, unit…)` — unit meta, else main → country meta, else template `prelaunch.meta.zone.{title,description}` (new keys × 4 locales by glossary; `uk.json` existing values untouched); breadcrumb JSON-LD 3 levels; `unitIndexable(unitKey)` (D8). Full site `fullSiteMeta` same rule. AC-14, AC-16.
- **W12** `seo-files.mjs`/`routes.mjs`: sitemap = indexable pages (single-zone countries + indexable zone pages), no multi-zone base; `_redirects` (D5). AC-6, AC-7, AC-19, NFR-1.
- **W13** `scripts/prelaunch/check.mjs`: every page × 4 locales exists; every multi-zone base has 301 lines for all prefixes/forms; `_redirects` limits; no internal `<a href>` to a redirecting path or to `?zone=`; sitemap ⊆ indexable; `noindex` pages have no hreflang. AC-18, AC-27.
- **W14** `scripts/site/check.mjs` (full site): pages exist, base fallback pages `noindex` + canonical, link audit as W13; `vercel.json` 301s for demo bases. AC-8, AC-18, AC-27.
- Verify: web files; `node scripts/prelaunch/check.mjs` unit tests (`tests/unit/prelaunch/seo*.test.ts`, `redirects` test added). One local `pnpm build:prelaunch:domain && pnpm check:prelaunch` allowed **once** at the end of R2 (prelaunch build is single-tree; check disk first) — produces the redirect table for the evidence.

### K — Links (A, sonnet; after R1)
- **W15** `lib/live/countryHref.ts` and `lib/prelaunch/countryHref.ts` → page model (event → its page, zone → main page of zone, none → main page; keep `?e=`/`&s=` in full site; never `?zone=`). Unit tests updated (`tests/unit/i18n/country-slug.test.ts`, `tests/unit/live/country-focus.test.ts`, `tests/unit/prelaunch/countryHref.test.ts`). AC-17.
- **W16** Callers that build paths themselves: `lib/map/model.ts:90`, `SiteProvider.tsx:27,80` (prefest cards/map/neighbours), `components/stamp/Share.tsx:202`, `lib/notifications/demo.ts:9`, `useCountryPlayer.ts:144`, `CountryEvents.tsx:120` and `PassportPage.tsx:94` (`/countries/?zone=` — list filter, unchanged by spec; leave), `Menu.tsx:169`/`ShellHeader.tsx:50`/`LiveSkeletons.tsx:394` (`startsWith('/country/')` still true). AC-18, AC-22.
- **W17** Room/chat: confirm `country:ISO` room from any page of the country (no code change expected; test). AC-25.
- Verify: web files; `npx vitest run --maxWorkers=2 tests/unit/live tests/unit/i18n tests/unit/prelaunch`.

### P — Kits pipeline and kit keys (B, sonnet; after D)
- **W22** `lib/prelaunch/kits.ts`: `unitKey(iso, zoneId, regionId?)`; scenes/media/stories lookup by 3-part key with fallback (D8); existing keys resolve identically (unit test on all current keys). AC-23.
- **W23** `KITS/_build/queue.mjs`: units from `data/schedule.json` cities with `regionId` that are not their zone's main city → `us-<n>-<regionId>`, dir `US/utc-<n>/<regionId>/`, key `US@<zoneId>@<regionId>`; `cn+6` disappears from data — remove it from `skipped` in `country-pipeline.json` with a note. `node queue.mjs` output diff in `NOTES/queue-diff.txt` (9 new units, no other change). AC-24.
- **W24** `publish-plan/apply/payload.mjs`: write content/meta/media/scene under the unit key; dry-run publish of 3 existing kits (one main, one zone, one US) → byte-identical output to the master copy (`NOTES/kits-bak`). AC-24.
- Verify: `node KITS/_build/queue.mjs --list` (or its existing flag), dry-run publish compare; web files on `kits.ts`.

### V — Tests and CI (B, sonnet; after R1 and K)
- **W25** Re-address e2e from `?zone=` to page URLs: `tests/e2e/i18n/country-zone.spec.ts`, `us2-country.spec.ts:272,287-290`, `us10-schedule`, `us1-map`, `perf-sc001`, `i18n/{switcher,links}`, `server-clock/prelaunch-account.spec.ts`. AC-28.
- **W26** New `tests/e2e/i18n/zone-pages.spec.ts`: AU tabs = links, `aria-current`, click navigates; language switch keeps page; full-site base `?zone=`/`?e=` fallback redirect; US 15 tabs grouped, separator present, tab block height equals the master value stored in the spec (measured in E/W27 from master); new city event visible in schedule and map tooltip; China single zone. Add to `i18n` project of `i18n-e2e` job; prelaunch check already runs in that job. `verify.yml` `demo-unchanged`: allow-list (multi-zone country paths, `sitemap*`, `_redirects`; В17). AC-13, AC-28, AC-30, AC-34.
- Verify: `npx playwright test tests/e2e/i18n/zone-pages.spec.ts --workers=2` against prelaunch dev (uk) only; `actionlint`-style YAML parse of `verify.yml` (`node -e` yaml parse).

### E — Evidence (A, sonnet — alone on the machine; after R2, K, V)
- **W27** Shots via **prelaunch dev** (+ demo dev for full site): AU (`/country/australia/perth/`), US (`/country/united-states/texas/`), JP (`/country/japan/`) × uk/en/es/fr × 1440 and 375 → `NOTES/shots/`; plus master shots of AU and US header for height parity (`NOTES/shots/master-*`). Eyes check: separator style, no second row, no overflow on 375.
- **W28** Redirect table "old → new" for every multi-zone country (from `out-prelaunch/_redirects` of R2's build) → `NOTES/redirects.md`; docs patch text → `NOTES/docs-patch.md` (country.md, prelaunch-countries.md, prelaunch-edge.md, us-regions-analysis.md, country-kit.md §6д, country-kit-handoff.md, waves.md §10a status, process.md entry); `docs/specs/README.md` row in repo.

## Execution
| Phase | Executor | Model | Items | Files (disjoint) | Depends on | Parallel with |
|---|---|---|---|---|---|---|
| D — data | implementer | sonnet | W1–W4 (+W3b check) | seed, generators, `data/**`, `lib/data/types.ts`, contracts catalog, count tests | — | — |
| S — server | implementer | **opus** | W18–W21 | `server/**` | D | R1 |
| R1 — routes, tabs, content | implementer | **opus** | W5–W11 | `packages/rules/src/pages/**`, `lib/pages/**`, `app/**/country/**`, `components/country/**`, `components/prelaunch/CountryPage.tsx` | D | S |
| P — kits | implementer | sonnet | W22–W24 | `lib/prelaunch/kits.ts`, `KITS/_build/*`, `country-pipeline.json` | D | R2 |
| R2 — SEO, redirects, checks | implementer | sonnet | W11a–W14 | `lib/prelaunch/{seo,siteData,href}.ts`, `lib/i18n/fullSiteMeta.ts`, `messages/*.json` (`prelaunch.meta.zone.*`), `scripts/prelaunch/*`, `scripts/site/check.mjs`, `vercel.json` | R1 | P |
| K — links | implementer | sonnet | W15–W17 | `lib/live/countryHref.ts`, `lib/prelaunch/countryHref.ts`, callers in W16, `SiteProvider.tsx` | R1 | V-W25 |
| V — tests and CI | implementer | sonnet | W25–W26 | `tests/e2e/**`, `.github/workflows/verify.yml` | R1, K | — |
| E — evidence | implementer | sonnet | W27–W28 | `NOTES/**`, `docs/specs/README.md` | R2, K, V | — |
| L — integration | conductor | — | — | — | E | — |

**L (conductor):** rebase on `master` → gates (contract-conformance catalog, migration-safety, layout-fidelity country boards uk, seed-and-fixtures) → review round (architecture-reviewer + security-reviewer, one diff) → commit → ask the orchestrator to push `spec-24-zone-pages` → read CI (`verify`, `i18n-e2e`, `demo-unchanged`) → fix rounds → report.

## Verification plan
| Command | Where | Passing means |
|---|---|---|
| web files / server files per phase | repo / `server` | typecheck, lint, related tests green |
| `pnpm data:schedule && pnpm data:prelaunch --check` | repo | generated data current, invariants hold (AC-3, AC-29, AC-34) |
| `npx vitest run --maxWorkers=2 tests/unit/{data,schedule,live,i18n,prelaunch}` | repo | units green |
| one int file × 2 | `server` | import remove, mail links |
| `pnpm build:prelaunch:domain && pnpm check:prelaunch` (once, end of R2) | repo | AC-1…AC-7, AC-16, AC-18, AC-19, NFR-1 on prelaunch output |
| targeted Playwright `zone-pages.spec.ts` on prelaunch dev | repo | AC-10…AC-13 (uk) |
| CI `verify`, `i18n-e2e` (4 locales, full-site check), `demo-unchanged` (allow-list) | GitHub Actions | full suite — the only full run |
| manual: shots, redirect table, docs patch | `NOTES` | evidence for the orchestrator |

## Assumptions
- Cloudflare Workers static assets apply `_redirects` before serving assets (the base pages have no HTML anyway, so either order works).
- `html_handling: force-trailing-slash` adds the slash before `_redirects` matching — both forms are emitted regardless.
- Next static export allows nested `[slug]/[page]` with `generateStaticParams` per segment in both route groups (standard).
- No production profile stores `evt_urumqi_2027` in a way that needs migration beyond the read/write pruning (W20); the server holds no stamps for it (season not started).

## Open questions
None blocking. Spec follow-ups 1–3 are confirmations for the orchestrator.

## Research used
- Spec (whole); two read-only surveys by Explore agents (2026-12-10): zone-link touchpoints and city-event add/remove (facts summarised in D1–D8 and Affected surface).
- Code read directly: `lib/prelaunch/countryHref.ts`, `lib/live/countryHref.ts`, `components/prelaunch/CountryPage.tsx:1-110`, `lib/prefest/model.ts:140-175`, `workers/prelaunch/src/index.js:1-30`, `out-prelaunch/_redirects` (head), `KITS/_build/queue.mjs` (grep), `server/scripts/lib/worktree.mjs` (grep), `run-plan-auto` skill.

## Rollback / blast radius
- Revert the branch and the migration (three nullable columns — down migration drops them). Catalog rows removed by W19 come back with a re-import from master data (journal has undo).
- time2fest.com is not deployed by this wave; the owner/orchestrator deploys the prelaunch build after merge — 301s go live only then.
- Kits pipeline scripts are outside git: `.bak` copies in `NOTES/kits-bak/` restore them.
