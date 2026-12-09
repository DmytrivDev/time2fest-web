# Implementation plan: Full-site translations uk/en/es/fr at the time2fest.com address scheme (English unprefixed, `/uk/`, `/es/`, `/fr/`), language switcher, canonical and hreflang, complete en/es/fr catalogs, mail and order language proofs, zero impact on sales, the prelaunch mode and the demo (SPEC-25)

**Route** — A (spec-driven).
**Requirements source** — `docs/specs/SPEC-25-i18n.md` (Status: approved; 0 `[NEEDS CLARIFICATION]` markers; OQ-1, OQ-2 are deferred and block no AC). AC-1…AC-55, NFR-1…NFR-3, EC-1…EC-18, owner decisions В1–В12, session decisions [А1]–[А11]. Line numbers below refer to that file.
This plan implements those requirements; it does not define or change them. Gaps are listed under **Spec follow-ups**, not patched here.
**Execution mode** — **single conductor, sequential phases, two lanes with disjoint files** (as SPEC-17/19) — the planner's recommendation, recorded from the orchestrator's brief of 2026-12-09; the orchestrator confirms it when starting `run-plan-auto`. Lane A = routing, build, site code and the evidence builds (P0–P6, V3). Lane B = catalogs, glossary/docs, server proofs and test re-addressing (T1–T5, S, V1, V2). Pairs: P0∥T1, P1∥T2, P2∥T3, P3∥S, P4∥V1, P5∥V2; then P6, T4, T5, V3 alone (see `Execution`). Reason: `messages/*.json` has exactly one writer (T4, later T5/V3 fixes, all serialized); lane A never edits it. P1 is a **go/no-go gate**: if it fails, lane A stops and the orchestrator re-plans; lane B text work up to T3 stays valid either way.
**Out of scope** — the spec's Non-goals (`:61-74`): mode switch, deploying the full site, `/about/` translation, demo changes, re-publishing time2fest.com, sitemap/robots/redirects/`noindex` removal and the edge Worker's handling of `/uk/…` (SPEC-22b, OQ-2), zone pages (SPEC-24), profile language, anything per-locale in Creem, chat message translation, contract changes for multi-language titles, `ready` status, browser-language redirect and `LangHint`, `/pricing/` in the festive mode (OQ-1), the support-inbox letter. Rebase, the layout-fidelity gate, the one full verify, the combined review (security-reviewer Opus + architecture Sonnet), the fix round, merge and push belong to the conductor (**L**), not to any phase.

Repository root for every path = this worktree `D:/Work/Pets/Time2Fest/web/.claude/worktrees/spec-25-i18n` (branch `spec-25-i18n`, base `master` at `aa6bc894` + spec commit `da02dc2d`). **Port slot 1** (`T2F_SLOT=1` — `spec-25` would derive 50 > `MAX_SLOT` 47, `server/scripts/lib/worktree.mjs:9,62-79`): server **4010**, web **4011**; databases `t2f_spec25` / `t2f_spec25_test` (skill `local-stack`).

`NOTES` = `C:/Users/ADMIN/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_359ad0f2-bcef-4e10-835b-0930d88a93eb/spec-25` (research notes, translation scratch, mail samples, shots, reports — outside the repo, never committed).
`BT` = `D:/Work/Pets/Time2Fest/docs/bmad/planning-artifacts/ux-designs/ux-Time2Fest-2026-10-21/board-tools` (reference shots, manifests, `snapshot.mjs`; outside the web repo — **never written by a phase**).

- **Do not commit, never push** (the conductor commits after each phase). Never stage `tsconfig.json`.
- **Never read** (`sdd-routing.md` §6): `research_data/**`, `dashboard/secrets/**`, `.env*` other than `*.env.example`, `**/reference-boards/**`, `BT/shots/**` except flagged `*.fid.png`/`*.diff.png`, `out*/`, `.next*/` (scripts may *process* them; agents do not Read them), `docs/archive/**`, `Old Project/**`, `graphify-out/graph.json`, `pnpm-lock.yaml`, `docs/decision.md` whole (grep + range only).
- **No new dependency.** No change to `packages/contracts/**` (AC-48) or `server/src/**` (spec: "no new or changed contracts", `:305`). A phase that finds a server defect stops that item and reports it (escalation to Opus + security-reviewer is the conductor's call).
- **`messages/*.json` are written only by T4, T5 and V3** (serialized). Any lane-A phase that needs a new UI key writes it with all 4 values into `NOTES/i18n/new-keys.<phase>.json` (`{"<flat.key>": {"uk":…,"en":…,"es":…,"fr":…}}`) and, until T4 merges it, uses the existing nearest key — it never edits the catalogs. `uk.json` existing values are frozen (AC-21).
- **Machine (16 GB):** ≤2 implementers at once; Vitest `--maxWorkers=2`; Playwright `--workers=2`; one build/capture at a time on the machine. **Before every build** check free space on D: (`node -e "const s=require('fs').statfsSync('D:/');console.log((s.bavail*s.bsize/2**30).toFixed(1)+' GB')"`); below 15 GB → delete only this worktree's own `out-*`/`.next-*` (never `out-base/`) and re-check; still below → STOP and report.
- Paths marked **(to confirm)** were not opened by the planner; the implementer checks them with Grep / `graphify explain` (skill `graphify-rules`) before editing and keeps the plan's intent.
- Phase ids P0–P6, T1–T5, S, V1–V3 (+ L); work items W1…W45. Every phase brief: plan header, own `Execution` row, own items, the `Affected surface` rows of its files, the ACs its items cite (`sdd-routing.md` §5 budget; over budget → finish the current item green and return `Status: PARTIAL`).

### Command shorthands used in `Verify` lines
- **web files** = repo root: `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}` (config `verify` web `files`).
- **server files** = in `server/`: same triple (config `verify` server `files`).
- **one int file** = in `server/`: `node scripts/lock.mjs --mode shared -- npx vitest run -c vitest.integration.config.ts --maxWorkers=1 test/integration/<file>` (stack up per `local-stack`, slot 1, DB migrated and seeded; fake Creem started by the test via `startFakeCreem({port:0})`; one file per command; never `pnpm` after `--` on Windows).
- **site build** = repo root: `node scripts/site/build.mjs --flavor <prod|test|int|edge-test|rehearsal> [--locales en,uk,es,fr] [--out <dir>]` (W6). Default locales = all 4.
- **serve** = repo root: `cross-env T2F_SERVE_DIR=<dir> node server/scripts/serve-int.mjs` (web port 4011, `/api/*` → 4010).
- **http e2e** = repo root, built and served as above + server (`node server/scripts/stack.mjs serve`, slot 1): `npx playwright test -c playwright.http.config.ts <spec> --workers=2`.
- **dev e2e** = repo root: `npx playwright test <spec> --project=phone --project=desktop --workers=2` (webServer `pnpm dev:test`).
- **fingerprint** = `node scripts/site/css-fingerprint.mjs <outDir> [--strip-prefix /uk] [--compare <a.json> <b.json>]` (W1).

## Planner decisions

**D1 — Routing approach: one Next build per locale with `basePath`, assembled into one output (chosen; proven by the P1 spike before any mass work).** Every full-site build (prod, test, int, edge-test, rehearsal) runs `next build` once per locale with `NEXT_PUBLIC_SITE_LOCALE=<l>`; `next.config.ts` sets `basePath` = `''` for `en` and `/<l>` for `uk|es|fr` (never in the demo or prelaunch build). The assembler (`scripts/site/build.mjs`) places the `en` export at the root of the output and each other export under `/<l>/`. Why this and not a `[locale]` segment in one build:
- The Ukrainian build compiles **the same page set from the same files** as today; only `basePath` and the env value differ. Turbopack's CSS grouping depends on the page set (`next.config.ts:47-51`, shift of `/before` and a button on 2026-11-18), so the uk CSS chunk order should be unchanged by construction — P1 measures it (CSS fingerprint + board sample) instead of assuming it.
- `<html lang>` (AC-8), metadata language, `getTranslations`, `SITE_LOCALE`, `defaultTimeLocale()` (hence checkout `locale`, AC-37) all follow from one build-time constant, as the demo already does for `en` (`lib/i18n/siteLocale.ts:9`, `i18n/request.ts:18-28`).
- Each locale's client payload carries only its own catalog (NFR-1).
- Internal `next/link`/`router` paths stay unprefixed in code (Next adds `basePath`); only cross-locale links (switcher, legal "other languages", hreflang) and raw `<a>`/`location`/public-asset paths need attention (W11).
- `build:demo`, `build:prelaunch*`, `dev:prelaunch`, `dev:demo` and `vercel.json` are untouched (AC-44…AC-46, AC-49).
- Cost: 4 builds per full-site output (time ×4, `_next` ×4). `--locales` limits local runs (e.g. `--locales uk` for fidelity); CI `verify.yml:101` keeps its single `next build` (defaults to uk).
- **Fallback if P1 is NO-GO:** lane A stops; the conductor reports the measurements to the orchestrator for a re-plan. The known alternative — moving `app/(live)`, `app/(prefest)`, `app/<pages>` under one `[lang]` segment in a single build and moving `en` to the root after the build (the prelaunch mechanism, `scripts/prelaunch/build.mjs:117-150`) — changes every route file and is exactly what caused the 2026-11-18 shift, so it is not started without a new plan.

**D2 — Prelaunch mechanism reused only for conventions, not code.** Address helpers `localeHref(locale, path, true)`, `absoluteUrl`, `alternatesFor` (`lib/prelaunch/href.ts:36-46`, `lib/prelaunch/seo.ts:75-84`) and `PRIVATE_ROUTES`/`ENABLED_ROUTES` (`lib/prelaunch/pages.mjs:40`) are imported by the full site so canonical/hreflang are byte-identical to the prelaunch output (AC-13). The prelaunch build itself is not modified.

**D3 — Legacy `/en|es|fr/<doc>/` routes (`app/{en,es,fr}/[doc]`) stay in the source** (the demo needs them, AC-49); the assembler prunes `<locale-root>/{en,es,fr}/<doc>/` from every full-site output (AC-6). Pruning output instead of excluding routes keeps the page set — and so the CSS grouping — of every build identical to today.

**D4 — `/about/`** stays in every locale output as today (header and menu link to it: `components/shell/Header.tsx:169`, `components/shell/Menu.tsx:247`; 6 reference boards use it). It is not in the [А2] list, so it is excluded from AC-2/AC-29/AC-51 lists and allowed as an extra by the checker (Spec follow-up 1).

**D5 — Country addresses.** Full-site non-demo builds generate `/country/<urlSlug>/` (urlSlug from `data/prelaunch/countries.json`, fallback catalog slug — EC-1, as `lib/prelaunch/countryHref.ts:16`); the demo keeps catalog slugs (`IS_DEMO_BUILD`) so its address list is unchanged (AC-49, EC-11).

**D6 — Translation scratch + one merge.** Translators (T2, T3, T4, T5) write partial JSON into `NOTES/i18n/<locale>/<namespace>.json`; `scripts/i18n/merge.mjs` (T1) validates and writes `messages/*.json` in `uk.json` key order. Lanes never collide on the catalogs.

**D7 — Board manifests.** `BT/manifests/*.json` are outside the repo and shared by every worktree; re-addressing them in place before merge would break fidelity runs on `master`. `scripts/boards/readdress.mjs` (W7) writes re-addressed copies (`/uk/…`, urlSlug) into a temp dir for this wave's runs; the orchestrator applies the same script in place **after merge** (docs patch). AC-50/AC-52 are proven with the re-addressed copies.

**D8 — Dev server.** `pnpm dev:test` serves one locale (default `uk` at `/uk/`; another via `NEXT_PUBLIC_SITE_LOCALE`). Multi-locale e2e (switcher, 404, link crawl, overflow, a11y × 4) runs on the assembled int build through `playwright.http.config.ts`. If raw public-asset paths 404 in dev under `basePath`, `next.config.ts` adds dev-only rewrites with `basePath: false` (the same dev-only pattern as `DEV_API_PROXY`, `next.config.ts:31,113`).

## Spec follow-ups
1. **AC-2 / `/about/`** — "not in the list of translated pages" does not say whether `/about/` disappears from en/es/fr outputs. Plan keeps it (D4) because header/menu link to it (AC-7 "0 links to nowhere") and 6 boards use it. Confirm or decide otherwise.
2. **AC-49 sample size** — "знімки сторінок" is implemented as one board per distinct manifest URL path × both breakpoints (≈46 boards), not all 965. Confirm.
3. **AC-29 / AC-51 widths** — 375 and 1440 differ from the repo projects (390/1520); the new specs set their own viewports.
4. **Boards on `/support/` (9) and `/payments/` (1)** exist only as Vercel redirects (`vercel.json`); re-addressed to `/uk/support/`, `/uk/payments/` they behave as on the current int build (404 page). Not a SPEC-25 change.
5. **AC-1 "test (`dev:test`)"** — a dev server serves one locale per process (D8); the 4-variant property is proven on static builds.
6. **AC-50 "manifests translated"** — applied to `BT/manifests` by the orchestrator after merge (D7); during the wave the re-addressed copies are the evidence.
7. **AC-41 Google return** — proven at e2e level only if the local stack's mock OAuth provider is reachable from the int build (to confirm in V2); otherwise W17's unit proof + `auth-google.int.test.ts`-level check of the stored `returnPath`, and the gap is reported.

## Requirements traceability
| Req | Requirement (short) | Source | Work items | Checked by |
|---|---|---|---|---|
| AC-1 | 4 variants per page in prod/test/int/rehearsal builds | spec `:91-92` | W5, W6, W8, W13, W42 | W13 checker on int + prod outputs; W39 200s |
| AC-2 | [А2] pages × 4, no `/about/` in translated list | `:94-95` | W6, W13, W42 | W13 |
| AC-3 | prelaunch addresses ⊂ full prod build (minus `/pricing/`) | `:97-98` | W9, W13, W42 | W13 `--prelaunch` |
| AC-4 | country address from urlSlug, params kept | `:100-101` | W9, W39 | unit W9; e2e W39 |
| AC-5 | no catalog-slug country pages | `:103-104` | W9, W13 | W13 |
| AC-6 | no `/en/` pages (non-demo) | `:106-107` | W6, W10, W13 | W13 |
| AC-7 | internal links keep page language | `:109-110` | W10, W11, W39 | e2e crawl W39 |
| AC-8 | `<html lang>` = address language | `:112-113` | W5, W13 | W13 |
| AC-9 | 404 in prefix language | `:115-116` | W12, W39 | e2e W39 |
| AC-10 | switcher → same page/query/hash | `:120-121` | W14, W15, W39 | e2e W39 |
| AC-11 | `t2f:lang`, no auto-redirect | `:123-124` | W15, W39 | e2e W39 |
| AC-12 | switcher target same-origin only | `:126-127` | W14 | unit W14 |
| AC-13 | canonical + hreflang = prelaunch | `:131-132` | W16, W13 | W13 `--prelaunch` |
| AC-14 | private pages noindex, no hreflang | `:134-135` | W16, W13 | W13 |
| AC-15 | whole full site noindex | `:137-138` | W16, W13 | W13 |
| AC-16 | title/description/OG in page language | `:140-141` | W16, W23, W13 | W13 |
| AC-17 | en/es/fr have every uk key (minus overrides) | `:145-146` | W28, T2, T3 (W30a), W34 | parity test W28 |
| AC-18 | ICU args/tags equal | `:148-149` | W28, W29, W34 | ICU test W28 |
| AC-19 | same-value copies translated or allowlisted | `:151-152` | W28, W33, W34 | W28 |
| AC-20 | glossary term lint | `:154-155` | W26, W28, W33, W36 | W28 |
| AC-21 | uk values byte-identical | `:157-158` | W28, W29 | frozen test W28 |
| AC-22 | consent keys byte-identical in 4 files | `:160-161` | W28, W29 | W28 + `server/test/unit/mail-pass-purchase-consent.test.ts` |
| AC-23 | runtime fallback locale → en → uk | `:163-164` | W5 | unit W5 |
| AC-24 | no Cyrillic in en/es/fr HTML; code strings 4-valued | `:166-167` | W18, W13 | W13; unit W18 |
| AC-25 | time phrases per locale | `:169-170` | W20 | unit W20 |
| AC-26 | dates/numbers per locale, 12/24 rule, `hour12` | `:172-173` | W20 | unit W20 |
| AC-27 | country sort/search per locale | `:175-176` | W21 | unit W21 |
| AC-28 | chat translate target + numbers per locale | `:178-179` | W22 | unit W22 |
| AC-29 | no overflow 375/1440 × 4 × [А2] | `:181-182` | W39, W42 | e2e W39 on W42 build |
| AC-30 | names/stories from locale data | `:186-187` | W23 | unit W23; W13 story check |
| AC-31 | stream title = localized city + landmark/kind | `:189-190` | W24 | unit W24 |
| AC-32 | demo data es/fr parity | `:193-194` | W30b | unit W30b |
| AC-33 | in-site notifications in page language | `:196-197` | W22 | unit W22 |
| AC-34 | sign-in code letter by Referer | `:201-202` | W31 | int W31 |
| AC-35 | change-email letter by Referer | `:204-205` | W31 | int W31 |
| AC-36 | no Referer → Accept-Language → en; no header echo | `:207-208` | W31 | int W31 |
| AC-37 | checkout start `locale` = page language | `:210-211` | W17, W40 | unit W17; e2e W40 |
| AC-38 | order `locale` + consent letter in X | `:213-214` | W32 | int W32 |
| AC-39 | auto-refund letter in X | `:216-217` | W32 | int W32 |
| AC-40 | reminder in latest-order language, else en | `:219-220` | W32 | int W32 |
| AC-41 | return pages keep language | `:222-223` | W17, W40 | unit W17; e2e W40 (follow-up 7) |
| AC-42 | Creem: one `product_id`, `customer.email` only | `:225-226` | W32 | int W32 |
| AC-43 | 20 rendered mail samples | `:228-229` | W33m | script self-check W33m; manual |
| AC-44 | `build:prelaunch:domain` + `check:prelaunch` exit 0 | `:233-234` | W2, W43 | W43 |
| AC-45 | sitemap/robots/_redirects byte-identical | `:236-237` | W2, W43 | W43 |
| AC-46 | prelaunch shots: no layout change | `:239-240` | W2, W35, W43 | W43 + manual eyes |
| AC-47 | prelaunch purchase × 4 languages | `:242-243` | W40 | e2e W40 |
| AC-48 | `checkout`/`auth` contract surface unchanged | `:245-246` | (no item touches contracts) | L full verify `contract-surface --check` |
| AC-49 | demo: same addresses, en, no switcher, ≤0.1 % | `:248-249` | W3, W8, W44 | W8 (early), W44 (final) |
| AC-50 | uk boards at `/uk/…` ≤0.1 % | `:251-252` | W7, W8, W38 | W8 sample; L fidelity gate (full) |
| AC-51 | shots en/es/fr 375/1440 beside uk | `:254-255` | W41, W45 | manual (orchestrator) |
| AC-52 | full suite green with re-addressed tests | `:257-258` | W37, W38 | L full verify |
| AC-53 | §6.6 and glossary updated | `:262-263` | W26, W27 | manual (orchestrator) |
| AC-54 | independent es/fr check report | `:265-266` | W36 | manual report |
| AC-55 | `LOCALE_STATUS` en/es/fr stay `draft` | `:268-269` | W45 | `tests/unit/prelaunch/locales.test.ts` |
| NFR-1 | no other-locale catalog values in client payload | `:294-295` | W5, W13 | W13 |
| NFR-2 | a11y-all on 4 prefixes | `:297-298` | W39 | e2e W39 |
| NFR-3 | new UI strings keyed in 4 files | `:300-301` | W28, W34 | parity test W28 |

(Work-item ids W30a/W30b/W33m are T3's and S's items; see below.)

## Affected surface
Skills per `sdd-routing.md` §1: **FUA** = `engineering-paved-path:frontend-ui-architecture`, **NBP** = `engineering-paved-path:next-best-practices`, **RBP** = `engineering-paved-path:react-best-practices`, **SEC** = `engineering-paved-path:security`, **RTL** = `engineering-paved-path:react-testing-library`.

| File | New/Mod | Package | Home | Skills | Constraint to respect |
|---|---|---|---|---|---|
| `next.config.ts` | Mod | web | build config | NBP | `pageExtensions` and the prelaunch alias block untouched (`:47-51`, `:73-95`); `basePath` never in demo/prelaunch; keep the env literal block (`:56-68`) pattern for `NEXT_PUBLIC_SITE_LOCALE` |
| `lib/i18n/siteLocale.ts` | Mod | web | shared lib | (unrouted) | demo stays `en` (`:9`); uk default |
| `lib/i18n/messages.ts` | New | web | shared lib | (unrouted) | fallback locale→en→uk like `localeMessages` (`lib/prelaunch/messageSet.mjs:143-167`); strip `prelaunch.overrides` for en/es/fr ([А5]) |
| `i18n/request.ts` | Mod | web | i18n config | (unrouted) | uk branch returns the same `uk.json` object as today (`:30`); demo branch unchanged (`:18-28`) |
| `package.json` | Mod | web | scripts | SEC | `build:demo`, `build:prelaunch*`, `dev:*` unchanged (`:16,18-24`) |
| `scripts/site/build.mjs`, `scripts/site/css-fingerprint.mjs`, `scripts/site/check.mjs`, `scripts/site/shots.mjs` | New | web | build scripts | (unrouted) | flavor envs equal today's scripts (`package.json:13-14,40,43-44`); never delete `out-base/` |
| `scripts/site/assemble.mjs` (pure merge/prune plan, imported by build.mjs) | New | web | build scripts | (unrouted) | prune list = D3 |
| `scripts/boards/readdress.mjs` | New | web | board tools | SEC (`scripts/boards/**`) | never writes into `BT/` |
| `scripts/i18n/merge.mjs` | New | web | text tooling | (unrouted) | refuses uk value changes and consent keys |
| `app/(live)/country/[slug]/page.tsx` | Mod | web | route | FUA, NBP, RBP | `generateStaticParams` (`:14`), title (`:25`) |
| `app/(live)/*/page.tsx`, `app/(prefest)/before/page.tsx`, `app/{login,signup,pass,tv,cookies,credits,help,privacy,refunds,rules,terms}/page.tsx`, `app/not-found.tsx` | Mod | web | routes | FUA, NBP | metadata only; no markup change |
| `lib/live/countryHref.ts`, `lib/i18n/countrySlug.ts` (new) | Mod/New | web | shared lib | (unrouted) | params `e`, `zone`, `s` kept (`lib/live/countryHref.ts:13-18`) |
| `lib/legal/siteLinks.ts`, `lib/legal/sitePages.tsx` | Mod | web | shared lib | RBP (`.tsx`) | demo keeps `/en/<doc>/` |
| `lib/i18n/basePath.ts` (new) + files found by the W11 audit | New/Mod | web | shared lib | FUA/RBP per file | `/api/*` stays at the root |
| `server/scripts/serve-int.mjs` | Mod | server | test server | SEC (`server/scripts/**`) | path traversal guard as today (`:48`) |
| `lib/i18n/switchTarget.ts`, `lib/i18n/fullSiteMeta.ts` | New | web | shared lib | (unrouted) | reuse `absoluteUrl`/`alternatesFor` |
| `components/shell/Menu.tsx`, `components/account/AccountSettings.tsx` | Mod | web | shared components | FUA, RBP | same component and markup; hidden in demo (`Menu.tsx:181-197`) |
| `stores/pass.ts`, `stores/guest.ts`, `lib/auth/paths.ts` (to confirm) | Mod | web | stores/lib | FUA (`stores/**`) | `locale` field only as the contract allows (`packages/contracts/src/checkout.ts:40-42`) |
| 16 files with `inSiteLocale` (list in W18) | Mod | web | various | FUA/RBP per file | values only; no markup change |
| `lib/i18n/time.ts`, `lib/search/countrySearch.ts`, `lib/prefest/model.ts`, chat translate/Message, `lib/notifications/itemText.ts`, files with `'uk-UA'`/`'uk'` literals (W20–W22) | Mod | web | various | FUA/RBP per file | uk output identical (unit tests pin uk strings) |
| `lib/data/load.ts`, `lib/data/demoLocale.ts`, `lib/live/streamTitle.ts` (new), `lib/chat-sim/script.ts` | Mod/New | web | data lib | (unrouted) | demo output identical |
| `data/demo/es.json`, `data/demo/fr.json` | New | web | data | (unrouted) | same keys as `data/demo/en.json` |
| `messages/{uk,en,es,fr}.json` | Mod | web | catalogs | (unrouted; drift-check) | uk: only new keys added; consent keys frozen |
| `tests/unit/i18n/*.test.ts`, `tests/unit/site/*.test.ts`, `tests/unit/data/demo-locale-parity.test.ts`, `tests/unit/i18n/uk-base.sha.json`, `tests/unit/i18n/same-value-allowlist.json` | New | web | tests | (unrouted `.test.ts`); RTL for `.test.tsx` | targeted runs only |
| `tests/e2e/**` (34 files, 92 `goto`), `tests/e2e/i18n/*.spec.ts` (new), `tests/e2e/server-clock/{pass-http,prelaunch-pass}.spec.ts`, `playwright.config.ts`, `playwright.http.config.ts` | Mod/New | web | e2e | (unrouted) | `--workers=2` |
| `.claude/skills/layout-fidelity/SKILL.md` | Mod | web | skill text | (unrouted) | only the build/manifest steps change |
| `server/test/integration/mail-locale-auth.int.test.ts` (new), `payments-consent-mail.int.test.ts`, `payments-refunds.int.test.ts`, `reminder-mail.int.test.ts` | New/Mod | server | tests | (unrouted `server/test/**`) | serial under the shared lock |
| `server/scripts/mail-samples.ts` | New | server | script | SEC (`server/scripts/**`) | writes only to `NOTES/mail-samples/`; synthetic addresses |
| `D:/Work/Pets/Time2Fest/docs/site/prelaunch-content/glossary.md`, `D:/Work/Pets/Time2Fest/docs/site/00-overview.md` §6.6 | Mod | docs | root docs | (unrouted) | AC-53 is in-wave (`:262`) |

**Coverage gaps (unrouted, named):** `lib/i18n/**`, `lib/legal/siteLinks.ts`, `lib/live/**`, `lib/data/**`, `lib/search/**`, `lib/notifications/**`, `lib/emoji/brand.ts`, `lib/chat-sim/**`, `i18n/request.ts`, `scripts/site/**`, `scripts/i18n/**`, `messages/*.json`, `data/demo/*.json`, `tests/unit/**/*.test.ts`, `tests/e2e/**`, `playwright*.config.ts`, `server/test/**`, `.claude/skills/**`, root docs. Reviewers judge them by the plan and the code-map, not by a stack skill.

## Contract changes
- **Shared contracts / schemas:** no. `checkout.locale` (`packages/contracts/src/checkout.ts:40-42`) and `/api/auth` are used as they are; AC-48 is proven by `node scripts/contract-surface.mjs --check` in L.
- **Migration:** no (`orders.locale` exists, `migrations/20261130_122614_spec17_payments.ts:35`).
- **Seed / fixture data:** no new seed rows. New *data* files `data/demo/{es,fr}.json` (W30b) are build inputs, not seed.
- **Build-only failures:** **yes** → `basePath`, per-locale env, the assembler, the catalog alias per `distDir` (`next.config.ts:41-42`), output pruning and per-locale message imports only show in builds. Checked by: P1 (W8) spike builds; `scripts/site/check.mjs` on the int output (W42) and on a prod output (L); `pnpm build:prelaunch:domain` + `pnpm check:prelaunch` (W43); `pnpm build:demo` (W44); `node scripts/check-bundle.mjs out-verify` in L.
- **Wire contract:** no (no route, channel, ApiError or schema changes; spec `:305`).
- **Layout fidelity:** **yes** → full uk run on the int build at `/uk/…` with re-addressed manifests (AC-50, L gate, after W8's early sample); demo sample vs baseline (AC-49, W8/W44); prelaunch shots vs baseline (AC-46, W43). Rule: fix data/adapter/address/mask, never layout, never `messages/uk.json`.
- **Payload migration:** no.
- **Test doors:** no new or changed door; S uses the existing doors/fakes.
- **Agent write surface:** no.
- **Seed and fixtures:** no (board seeds `scripts/boards/http-seeds.mjs` unchanged).

**Shared-file risks (serialize):** `messages/*.json` (T4 → T5 → V3 only); `package.json` (P1 only); `next.config.ts` (P1, P2 only if dev rewrites are needed — P2 after P1); `lib/i18n/siteLocale.ts` (P1, P4); `components/shell/Menu.tsx` (P3 then P5 for the `'uk'` default — P5 after P3); `stores/pass.ts` (P3 only); `tests/e2e/server-clock/{pass-http,prelaunch-pass}.spec.ts` (V1 re-address, then V2 extension — same lane, sequential).

## Work items

### P0 — Baselines before any source change (A, sonnet — builds and captures by recipe)
Runs first; no source file of the site is touched until W2–W4 finished. Outputs go to `out-base/` (matched by `.gitignore` `out-*`) and `NOTES/baseline/`.
#### W1 — CSS fingerprint tool
- **Serves:** enables AC-46, AC-49, AC-50 (EC-18). **Do:** `scripts/site/css-fingerprint.mjs <outDir>`: for every `*.html` under the dir → ordered list of `<link rel="stylesheet">` hrefs and inline `<style>` hashes, keyed by page path (optional `--strip-prefix /uk` removes a leading prefix from keys and hrefs); `--compare a.json b.json` prints differing pages and exits 1 on any difference. Unit test on a 3-file synthetic tree.
- **Files:** `scripts/site/css-fingerprint.mjs`, `tests/unit/site/css-fingerprint.test.ts`. **Done means:** test green; compare of a tree against itself exits 0. **Verify:** web files.
#### W2 — Prelaunch baseline
- **Serves:** AC-44, AC-45, AC-46. **Do:** disk check; `pnpm build:prelaunch:domain`; copy `out-prelaunch/{sitemap.xml,robots.txt,_redirects}` and the sorted HTML path list to `out-base/prelaunch/`; serve (`node scripts/prelaunch/serve.mjs out-prelaunch --port 4011`) and `node scripts/prelaunch/shots.mjs --out out-base/prelaunch-shots --base http://127.0.0.1:4011` (375 and 1440 × 4 locales per its config — to confirm flags; add a width option only if the script lacks 375/1440, in this item). Remove `out-prelaunch` afterwards.
- **Files:** none in the repo except, if needed, `scripts/prelaunch/shots.mjs` (width flag only). **Done means:** the three files, the path list and `report.json` of the shots exist in `out-base/`. **Verify:** listing of `out-base/prelaunch*`.
#### W3 — Demo baseline
- **Serves:** AC-49. **Do:** `pnpm build:demo`; `out-base/demo/paths.txt` (sorted HTML paths) and `out-base/demo/css.json` (W1); build the demo board sample `NOTES/fid/_fid-spec25-demo.json` = from `BT/manifests/batch-*.json`, one entry per distinct `url` path × both breakpoints (≈46; addresses unchanged); serve `out-demo` (serve shorthand with `T2F_SERVE_DIR=out-demo`; demo is sim, no server needed) and run `node BT/snapshot.mjs --manifest NOTES/fid/_fid-spec25-demo.json --base http://localhost:4011 --web <worktree> --shots out-base/demo-shots --project <tmp>`; delete the `BT/reports/_fid-…json` it writes.
- **Files:** none in the repo. **Done means:** paths, fingerprint and ≈46 shots in `out-base/`. **Verify:** counts printed.
#### W4 — Full-site int baseline
- **Serves:** AC-50, EC-18. **Do:** `pnpm build:int` (today's single uk build); `out-base/int/css.json` (W1) and `out-base/int/paths.txt`. Delete `out-int` afterwards.
- **Files:** none. **Done means:** both files exist. **Verify:** listing.

### P1 — Spike: per-locale builds with `basePath` (A, **opus** — build architecture under the Turbopack CSS-order constraint; go/no-go gate)
#### W5 — Build locale, message set, fallback
- **Serves:** AC-1, AC-8, AC-23, NFR-1. **Do:**
  - `lib/i18n/siteLocale.ts`: `SITE_LOCALE: Locale` = `IS_DEMO_BUILD ? 'en' : (isLocale(process.env.NEXT_PUBLIC_SITE_LOCALE) ? it : 'uk')`; `inSiteLocale(text: {uk:string; en:string; es?:string; fr?:string})` returns `text[SITE_LOCALE] ?? text.en` (temporary — W18 makes es/fr required).
  - `next.config.ts`: `SITE_LOCALE_BUILD` from env; `basePath: !PRELAUNCH_BUILD && !DEMO && locale !== 'en' ? '/<l>' : ''` (spread only when non-empty, so demo/prelaunch config objects are unchanged); inline `NEXT_PUBLIC_SITE_LOCALE` in `env`.
  - `lib/i18n/messages.ts`: pure `fullSiteMessages(locale, {uk,en,es,fr})` = uk → `uk` unchanged object; else `mergeMessages(mergeMessages(ukWithoutPrelaunchOverrides, en), locale)` (empty string never overrides, as `messageSet.mjs`).
  - `i18n/request.ts`: non-demo branch → `{ locale: SITE_LOCALE, messages }`, importing only the needed JSON files statically per branch (uk branch keeps `(await import('../messages/uk.json')).default`).
  - Unit tests: `tests/unit/i18n/messages-fallback.test.ts` (AC-23: es without key → en; without en → uk; `prelaunch.overrides` absent from es set), `tests/unit/i18n/site-locale.test.ts` (env → locale, demo → en).
- **Files:** `lib/i18n/siteLocale.ts`, `lib/i18n/messages.ts`, `i18n/request.ts`, `next.config.ts`, `tests/unit/i18n/{messages-fallback,site-locale}.test.ts`, `tests/unit/next-config.test.ts` (extend). **Done means:** tests green; a plain `next build` without the env produces a uk build. **Verify:** web files. **Rules:** NBP → static export config; RBP n/a.
#### W6 — Assembler and build scripts
- **Serves:** AC-1, AC-2, AC-6, AC-9 (placement). **Do:** `scripts/site/assemble.mjs` (pure: given per-locale export dirs → copy plan: `en` → root, `uk|es|fr` → `/<l>/`; prune `{en,es,fr}/<doc>/` for the 7 legal ids under every locale root (D3); copy `public/` entries to the root when `en` is not built; each locale's `404.html` stays at its locale root); `scripts/site/build.mjs --flavor prod|test|int|edge-test|rehearsal [--locales] [--out] [--skip-next]`: per locale `next build` with the flavor env copied from today's scripts (`package.json:13-14,40,43-44`) + `NEXT_PUBLIC_SITE_LOCALE`, `NEXT_DIST_DIR=out-<flavor>-<l>`, then assemble into `--out` (default: `out` for prod, `out-test`, `out-int`, `out-edge-test`, `out-edge-rehearsal`); prints per-locale wall time, output size and file count. `package.json`: `build`, `build:test`, `build:int`, `build:edge:test`, `build:edge:rehearsal` → `node scripts/site/build.mjs --flavor …`; nothing else changes. Unit test of the copy/prune plan.
- **Files:** `scripts/site/{assemble,build}.mjs`, `package.json`, `tests/unit/site/assemble.test.ts`. **Done means:** test green; `--flavor int --locales uk` produces `out-int/uk/index.html`. **Verify:** web files; the build command. **Rules:** SEC → `package.json` scripts only call repo files, no new packages.
#### W7 — Manifest re-addressing (copies only)
- **Serves:** AC-50, AC-52 (enables). **Do:** `scripts/boards/readdress.mjs --in BT/manifests --out <dir> [--prefix /uk]`: rewrites every `url` path to `/uk/…` and `/country/<catalog slug>/` to `/country/<urlSlug>/` (catalog slug → `iso` from `data/countries.json` → `urlSlug` from `data/prelaunch/countries.json`; unknown → keep slug, EC-1), keeps query, writes `_common.json` and all batches to `--out`; refuses an `--out` inside `BT`. If `BT/snapshot.mjs` reads `_common.json` from its own folder rather than the manifest's, note it in the report (the re-addressed batches then inherit defaults unchanged — urls are batch fields). Unit test with a 3-entry fixture (`velyka-brytaniia` → `united-kingdom`).
- **Files:** `scripts/boards/readdress.mjs`, `tests/unit/site/readdress.test.ts`. **Done means:** test green; re-addressed copies written to `NOTES/fid/manifests/`. **Verify:** web files. **Rules:** SEC → reads `BT` read-only.
#### W8 — Measurements and the GO / NO-GO verdict
- **Serves:** AC-46, AC-49, AC-50 (early proof), EC-18. **Do (disk check before each build):**
  1. `site build --flavor int --locales uk` → `fingerprint out-int/uk --strip-prefix /uk` vs `out-base/int/css.json` (`--compare`).
  2. Fidelity sample: from `NOTES/fid/manifests/` pick 2 states per page (all 16 pages) × both bps (≈64) → stack up (slot 1), serve `out-int`, `BT/snapshot.mjs … --base http://localhost:4011 --shots <tmp>/shots --project <tmp>/project`, `node scripts/boards/compare-live.mjs --ref BT/shots --new <tmp>/shots --ids … --out <tmp>/fid`; delete `BT/reports/_fid-*`.
  3. Client navigation smoke (Playwright one-off script in `<tmp>`, not committed): open `/uk/`, click a menu link to `/uk/countries/` → no document reload, no 404 responses, all `/uk/_next/*` 200.
  4. `site build --flavor int --locales en,es` → both build (es falls back for missing keys); record times; `out-int/` has root `index.html` (en) and `es/index.html`.
  5. `pnpm build:demo` → `paths.txt` and fingerprint equal to `out-base/demo/*`; demo sample shots vs `out-base/demo-shots` with `compare-live.mjs --ref out-base/demo-shots` ≤0.1 %.
  6. `pnpm build:prelaunch:domain` → the three files byte-equal to `out-base/prelaunch/`.
  7. Write `NOTES/spike.md`: table of each check, timings per locale build, total output size and file count (for SPEC-22b's asset limits), D: free space.
- **GO** when all hold: (1) fingerprint identical for every page; (2) sample: 0 boards > 0.1 % after `fidelity-triager` classes `render`/`dynamic`, 0 `layout`; (3) navigation smoke clean; (4) en and es builds succeed; (5) demo paths + fingerprint identical and sample ≤0.1 %; (6) prelaunch files identical; one locale build ≤ 15 min. **NO-GO** on any failure → `Status: BLOCKED` with `NOTES/spike.md`; the conductor stops lane A and reports to the orchestrator (D1 fallback). A failure caused by a fixable detail of W5–W6 (e.g. a missing env) is fixed in this phase and re-measured once.
- **Files:** none new in the repo (temp scripts in the OS temp dir). **Done means:** `NOTES/spike.md` with verdict GO and every row green. **Verify:** the commands above.

### P2 — Addresses: countries, legal links, link audit, 404, output checker (A, sonnet — address plumbing and a file-tree checker by spec list)
#### W9 — Country pages by urlSlug
- **Serves:** AC-3, AC-4, AC-5, EC-1, EC-11. **Do:** `lib/i18n/countrySlug.ts`: `urlSlugOf(country)` / `countryBySlugParam(param)` from a slim map `{catalogSlug: urlSlug}` built from `data/countries.json` + `data/prelaunch/countries.json` (import only the needed fields; check `node scripts/check-bundle.mjs` limits in L); non-demo builds use urlSlug, demo the catalog slug (`IS_DEMO_BUILD`). `app/(live)/country/[slug]/page.tsx` `generateStaticParams` (`:14`) and lookup through it. `lib/live/countryHref.ts` builds `/country/<urlSlugOf>/` + the same `e`/`s`/`zone` params. Unit tests: with urlSlug, without (fallback), each param, demo keeps catalog slug.
- **Files:** `lib/i18n/countrySlug.ts`, `app/(live)/country/[slug]/page.tsx`, `lib/live/countryHref.ts`, `tests/unit/i18n/country-slug.test.ts`, existing `countryHref` tests (to confirm path). **Done means:** tests green. **Verify:** web files. **Rules:** NBP → `generateStaticParams` with `dynamicParams=false` semantics unchanged; FUA → helper lives in `lib/` (used by route + components).
#### W10 — Legal "other languages" links
- **Serves:** AC-6, AC-7. **Do:** `lib/legal/siteLinks.ts` / `lib/legal/sitePages.tsx`: in non-demo builds the doc in language `l` = `localeHref(l, '/<doc>/', true)` rendered as a plain anchor (cross-build navigation — not `next/link`, which would add the current `basePath`); the page's own language = `SITE_LOCALE` (`sitePages.tsx:24`). Demo keeps `/en/<doc>/` links and the `app/{en,es,fr}/[doc]` routes. Unit test of the href table for uk build and demo.
- **Files:** `lib/legal/siteLinks.ts`, `lib/legal/sitePages.tsx`, `tests/unit/legal/site-links.test.ts` (new or extend — to confirm). **Done means:** test green. **Verify:** web files.
#### W11 — Internal link audit under `basePath`
- **Serves:** AC-7. **Do:** grep the full-site code (`app`, `components`, `lib`, `stores`; excluding `components/prelaunch/**`, `lib/prelaunch/**`) for raw `<a href="/…">` (44 hits of `href="/` to classify), `window.location.(assign|href|replace)` (11), `router.push|replace('/…')`, `new URL('/…')`, and public asset paths (`/brand/`, `/emoji/`, `/flags/`, `/mail/`, `/sounds/`, `/yt/`, `/media/`). Classify each: `next/link`/router → fine; raw same-locale navigation → `withBasePath()` from new `lib/i18n/basePath.ts` (reads the inlined locale); `/api/*` → unchanged (root); public assets → unchanged (served at the root by the assembler) plus D8 dev rewrite in `next.config.ts` only if `pnpm dev:test` shows 404s. Record the table (file:line, class, action) in the phase report. Unit test for `withBasePath`.
- **Files:** `lib/i18n/basePath.ts`, `tests/unit/i18n/base-path.test.ts`, the audited files that need a change (expected ≤10; list in report), `next.config.ts` (dev rewrite only if needed). **Done means:** every raw navigation in the table is either justified or fixed; tests green. **Verify:** web files.
#### W12 — 404 per locale on the int server
- **Serves:** AC-9. **Do:** `server/scripts/serve-int.mjs` (`:94-99`): when no file matches, serve `<first segment ∈ uk|es|fr>/404.html` if present, else root `404.html` (same traversal guard). Extract the resolver into a small exported function and unit-test it (existing tests of serve-int — to confirm; else `server/test/unit/serve-int-404.test.ts`).
- **Files:** `server/scripts/serve-int.mjs`, its unit test. **Done means:** test green. **Verify:** server files. **Rules:** SEC → no path outside `outDir`.
#### W13 — Output checker
- **Serves:** AC-1, AC-2, AC-3, AC-5, AC-6, AC-8, AC-13, AC-14, AC-15, AC-16, AC-24, AC-30 (story equality), NFR-1. **Do:** `scripts/site/check.mjs <outDir> [--prelaunch <out-prelaunch>]` → exit 1 with a list on any failure:
  - pages: for each [А2] path (`/`, `/before/`, `/countries/`, every `/country/<urlSlug>/`, `/room/`, `/schedule/`, `/passport/`, `/rating/`, `/tv/`, `/tv-info/`, `/login/`, `/signup/`, `/account/`, `/pass/`, 7 docs) an `index.html` at root, `/uk/`, `/es/`, `/fr/`; `404.html` at each locale root; extras allowed: `/about/` (D4); no path starting `/en/`; no `/country/<catalog slug ≠ urlSlug>/`;
  - `--prelaunch`: every prelaunch HTML path except `/pricing/` (all locales) exists in the output (AC-3); for shared public paths `<link rel=canonical|alternate>` sets are equal (AC-13); `/es/country/japan/` story paragraph text equals the prelaunch page's (AC-30);
  - `<html lang>` = address language; private paths (`PRIVATE_ROUTES`) have `noindex` and no `hreflang`; every HTML has `noindex`; root `_headers` has `X-Robots-Tag: noindex`;
  - en/es/fr: no Cyrillic in `<title>`/`description`; no Cyrillic anywhere in HTML except the allowlist («Українська» in the switcher, legal document names in the "other languages" block); `/fr/country/japan/` title contains «Japon»;
  - NFR-1: 20 control strings per catalog (values ≥12 chars unique to that catalog, from namespaces rendered on every page: `menu`, `nav`, `footer`, `header`, `common`) must not occur in any file under `/es/` for fr/uk/en values (and symmetrically for `/fr/`, `/uk/`, root).
  Unit test on a synthetic mini tree with one violation per rule.
- **Files:** `scripts/site/check.mjs`, `tests/unit/site/check.test.ts`. **Done means:** test green (the real run is W42/L). **Verify:** web files.

### P3 — Switcher, SEO metadata, checkout and sign-in return paths (A, **opus** — open-redirect guard, auth and checkout return paths, byte parity of SEO tags)
#### W14 — Switch target
- **Serves:** AC-12, EC-16. **Do:** `lib/i18n/switchTarget.ts`: `switchTarget(target: Locale, pathname: string /* without basePath */, search: string, hash: string): string` = `localeHref(target, normalize(pathname), true) + search + hash`, where `normalize` collapses leading `/`+`\` runs to one `/`, drops any scheme/host, and falls back to `/`; result always starts with exactly one `/` and `new URL(result, 'https://time2fest.com').origin` is that origin. Unit tests: `?next=https://evil.example`, pathname `//evil.example`, `/\evil.example`, `#settings`, `?zone=…`.
- **Files:** `lib/i18n/switchTarget.ts`, `tests/unit/i18n/switch-target.test.ts`. **Done means:** tests green. **Verify:** web files. **Rules:** SEC → same-origin path only.
#### W15 — Menu pills and cabinet setting navigate
- **Serves:** AC-10, AC-11, EC-7, EC-13. **Do:** `components/shell/Menu.tsx`: selected pill = `SITE_LOCALE` (non-demo); on change → `rememberLocale(l)` (`t2f:lang`, `components/prelaunch/LangSwitch.tsx:17`) + `window.location.assign(switchTarget(l, usePathname(), location.search, location.hash))`; order EN · ES · FR · УКР unchanged (`:32-37`); demo branch (`IS_DEMO_BUILD ? null`) unchanged. `components/account/AccountSettings.tsx:40-55` full-site branch does the same (hash `#settings`). No markup/CSS change. RTL test: choosing ES calls `assign` with `/es/…` and stores `es`.
- **Files:** `components/shell/Menu.tsx`, `components/account/AccountSettings.tsx`, `tests/unit/i18n/lang-switch.test.tsx`. **Done means:** test green; existing Menu/Account unit tests green. **Verify:** web files. **Rules:** RBP → no effect for navigation; event handler only. FUA → shared component, no new component.
#### W16 — Full-site SEO metadata
- **Serves:** AC-13, AC-14, AC-15, AC-16. **Do:** `lib/i18n/fullSiteMeta.ts`: `fullSiteMetadata({path, title, description, private})` → `alternates.canonical = absoluteUrl(SITE_LOCALE, path)`, `alternates.languages = alternatesFor(path)` only when public (list = `PRIVATE_ROUTES`, `lib/prelaunch/pages.mjs:40`), `robots: {index:false, follow:false}` (AC-15; root `app/layout.tsx:21` unchanged), `openGraph.locale` by `OG_LOCALE`; ensure `alternatesFor` uses all 4 locales in full-site builds (`lib/prelaunch/env.ts:10` `SITE_LOCALES` — to confirm its value outside the prelaunch build; if it is not all 4, pass the list explicitly). Apply to every full-site page's `generateMetadata`/`metadata` (titles keep `siteMeta.*`; country page title from the localized name — W23 provides it; until then `name.uk` is already localized by load for non-uk builds only after W23, so the check runs in W42). Unit test: canonical/hreflang for `/country/japan/` and `/account/` in an es build equal the prelaunch helpers' output.
- **Files:** `lib/i18n/fullSiteMeta.ts`, `app/(live)/{account,countries,country/[slug],passport,rating,room,schedule,tv-info}/page.tsx`, `app/(live)/page.tsx`, `app/(prefest)/before/page.tsx`, `app/{login,signup,pass,tv}/page.tsx`, `lib/legal/sitePages.tsx` (`legalMetadata`), `app/not-found.tsx` (title only), `tests/unit/i18n/full-site-meta.test.ts`. **Done means:** test green. **Verify:** web files. **Rules:** NBP → metadata API, no client code.
#### W17 — Checkout locale and return paths
- **Serves:** AC-37, AC-41, EC-17. **Do:** `stores/pass.ts:115-118,160,185`: `siteLocale()` returns `SITE_LOCALE` in full-site builds (keep the prelaunch path through `defaultTimeLocale()`); `returnPath`/`success_url` source keeps the `/<l>` prefix (`window.location.pathname` includes `basePath`; `usePathname()` does not — use the former or `withBasePath`). Google sign-in return (`lib/auth/paths.ts` and the auth start hook — to confirm) keeps the prefix. Read (do not edit) `server/src/domain/payments/returnPath.ts` and the auth return validation: if `/es/pass/?order=` or `/fr/pass/` would be rejected → STOP the item and report (server change = new opus + security-reviewer item). Unit tests: start body `locale` equals the build locale for each of 4 values (mock env), `returnPath` for `/es/pass/` keeps the prefix.
- **Files:** `stores/pass.ts`, `lib/auth/paths.ts` (to confirm), `tests/unit/stores/pass-locale.test.ts`. **Done means:** tests green; existing `pass`, `order-return`, `payment-resume` unit tests green. **Verify:** web files. **Rules:** SEC → return paths stay same-origin; FUA → store, no UI.

### P4 — In-code strings in 4 languages (A, sonnet — values by glossary, typed)
#### W18 — `inSiteLocale` requires es/fr
- **Serves:** AC-24, NFR-3 (code strings). **Do:** `inSiteLocale(text: Record<Locale, string>)`; add es (tú) and fr (tu) to every call site (131 hits in `app/(live)/layout.tsx`, `components/chat/parts/TranslateGate.tsx`, `components/pass/{PassBuy,PassPageParts}.tsx`, `components/player/Facade.tsx`, `components/primitives/a11y/SkipLinks.tsx`, `components/primitives/{Panel,Sheet}.tsx`, `components/room/parts/RoomInfoBar.tsx`, `lib/api/sim/{chat,chatTestReply}.ts`, `lib/auth/sim.ts`, `lib/emoji/brand.ts` (32 accessible emoji names), `lib/engine/metPhrase.ts`, `lib/prefest/model.ts`); terms from the refreshed glossary (W26). uk and en values untouched. Static unit test `tests/unit/i18n/in-site-locale.test.ts`: every `inSiteLocale({…})` literal in the repo has 4 non-empty keys and no Cyrillic in en/es/fr.
- **Files:** the 16 files above, `lib/i18n/siteLocale.ts`, the test. **Done means:** `tsc` green (the type forces completeness); test green; existing unit tests of those files green. **Verify:** web files.
#### W19 — Locale defaults
- **Serves:** AC-7, AC-10 (selected state), AC-24. **Do:** `stores/guest.ts:48` default `locale` = `SITE_LOCALE`; `components/legal/LegalPage.tsx:37` default `locale` = `SITE_LOCALE` (to confirm path); `components/shell/Menu.tsx:158` fallback `SITE_LOCALE` (Menu touched after P3 — same lane, sequential).
- **Files:** `stores/guest.ts`, `components/legal/LegalPage.tsx`, `components/shell/Menu.tsx`. **Done means:** uk build behaviour unchanged (unit tests of guest store green). **Verify:** web files.

### P5 — Formatting, search, chat, notifications (A, sonnet — locale plumbing with pinned uk outputs)
#### W20 — Time phrases, dates and numbers
- **Serves:** AC-25, AC-26. **Do:** `lib/i18n/time.ts:11-28`: `PHRASES` gain es/fr («a tu hora», «la medianoche fue…» per glossary; fr likewise); 12/24 h default per locale = the rule the prelaunch tree uses for that locale (find it in `lib/i18n/time.ts` / `components/prelaunch/SiteProvider.tsx:60`), overridden by the profile `hour12`; replace `'uk-UA'` literals (`components/pass/PassBuy.tsx`, `components/dev/TimeMachinePanel*.tsx`) and ad-hoc `Intl` locales (`RatingPage`, `MapTooltip`, `HomeLive`, `CountriesView`, `lib/prefest/format` — to confirm paths) with a tag from `lib/i18n/localeTag.ts` (`uk→uk-UA, en→en-US, es→es-ES, fr→fr-FR` — reuse an existing map if one exists). Unit tests: one instant and one number × 4 locales; `hour12: true`.
- **Files:** `lib/i18n/{time,localeTag}.ts`, listed components, `tests/unit/i18n/time.test.ts` (extend), `tests/unit/i18n/locale-format.test.ts`. **Done means:** tests green; uk strings identical to before (existing time tests unchanged). **Verify:** web files.
#### W21 — Country sort and search
- **Serves:** AC-27. **Do:** `lib/search/countrySearch.ts` (2 `'uk'` literals), `lib/prefest/model.ts:175` (`localeCompare 'uk'`), `CountriesView` → collator/normalizer of `SITE_LOCALE`, same rule as the prelaunch countries page for that locale (to confirm in `components/prelaunch/**`). Unit: «Alem» on es finds «Alemania»; es order by `Intl.Collator('es')`.
- **Files:** `lib/search/countrySearch.ts`, `lib/prefest/model.ts`, `CountriesView` (to confirm path), `tests/unit/search/country-search-locale.test.ts`. **Done means:** tests green. **Verify:** web files.
#### W22 — Chat, notifications, remaining `'uk'` literals
- **Serves:** AC-28, AC-33. **Do:** chat translate target = `SITE_LOCALE` (`lib/chat/translate` — to confirm) and repeat counter `Intl.NumberFormat(localeTag)` in `components/chat/parts/Message.tsx`; `lib/notifications/itemText.ts` (2 `'uk'`) builds text with the page locale; other locale-tag `'uk'` literals in `PassportPage` (3), `RatingPage`, `RatePanel`, `TvStampCard`, `Stamp`, `Share`, `BigPostcard`, `lib/rating/rating.ts`, `lib/passport/passport.ts` → `SITE_LOCALE` — **only** where the literal is a language tag/selector; `name.uk` data accessors stay (data is localized in P6). Unit tests: translate target on fr; counter formatted `fr`; same notification on es and uk.
- **Files:** the listed files (to confirm each with Grep), `tests/unit/chat/translate-locale.test.ts`, `tests/unit/notifications/item-text-locale.test.ts`. **Done means:** tests green. **Verify:** web files.

### P6 — Data in page language (A, sonnet — generalize the demo localization; after T3)
#### W23 — Catalog names and stories
- **Serves:** AC-16 (country name), AC-30. **Do:** generalize `lib/data/demoLocale.ts` (`englishSchedule/englishCountries/englishStreams`) into `localizeCatalog(data, locale)` reading `data/prelaunch/names/<l>.json` and `data/prelaunch/content/<l>.json` (same files as the prelaunch site); `lib/data/load.ts`: demo → `en` exactly as today; non-demo `SITE_LOCALE ≠ uk` → localized; uk → untouched. Unit: es → «Japón», «Tokio»; demo output deep-equals the pre-change function's output (snapshot taken in the test from the old helper before removal, or kept as a wrapper).
- **Files:** `lib/data/{demoLocale,load}.ts`, `tests/unit/data/localize-catalog.test.ts`. **Done means:** tests green. **Verify:** web files.
#### W24 — Stream titles
- **Serves:** AC-31, EC-6. **Do:** `lib/live/streamTitle.ts` pure `localStreamTitle(source, locale, dict)`: uk → `title.uk` unchanged; other locales → `<localized city> · <localized landmark>`; landmark missing/untranslated → `<localized city> · <kind label>` (main / webcam / TV — existing catalog keys if present, else a new key via `NOTES/i18n/new-keys.P6.json`); never the raw `title.uk`. Landmark dictionary from `data/demo/<l>.json` landmarks + names `places` (to confirm shape). Wire into the components rendering source titles (Grep `title.uk`, `.title?.uk`). Untrusted server text still rendered as text (no HTML). Unit: «Лондон · Еббі-Роуд» on fr → «Londres · Abbey Road»; no landmark → «Londres · webcam».
- **Files:** `lib/live/streamTitle.ts`, the rendering components (to confirm), `tests/unit/live/stream-title.test.ts`. **Done means:** tests green. **Verify:** web files. **Rules:** SEC/untrusted → text only.
#### W25 — Chat sim script per locale
- **Serves:** AC-31 (demo chat script data), AC-32 (consumption). **Do:** `englishChatScript` → `chatScriptFor(locale)` over `data/demo/{en,es,fr}.json` (uk → original script) in `lib/chat-sim/script.ts`/`simulator.ts`; demo path unchanged.
- **Files:** `lib/chat-sim/{script,simulator}.ts` (to confirm), `lib/data/demoLocale.ts`. **Done means:** existing chat-sim tests green; es build picks es lines (unit). **Verify:** web files.

### T1 — Glossary, §6.6, catalog tests and merge tool (B, sonnet — documents and validators by spec rules)
#### W26 — Glossary refresh
- **Serves:** AC-20, AC-53. **Do:** `D:/Work/Pets/Time2Fest/docs/site/prelaunch-content/glossary.md`: remove toasts, PayPro, prices $2/$5/$10; add «досягнення» → achievement / logro / succès, «позначка» → badge / insignia / badge (as already used in `notif.settings.goal.title`, `prefest.pass.i1`), «Мій графік» variants (My Schedule / Mi programa / Mon programme), rule «zona horaria», never «huso»; tone rows unchanged (tú/tu; docs and consent usted/vous).
- **Files:** docs-patch.md (glossary section). **Root docs are orchestrator-only (wave-orchestration §3):** write the change as a ready-to-apply patch section in `C:/Users/ADMIN/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_359ad0f2-bcef-4e10-835b-0930d88a93eb/spec-25/docs-patch.md`; do NOT edit the root file. Translators and the term lint read the patched glossary text from that patch. **Done means:** the four [А10] changes present (`grep`). **Verify:** grep lines quoted in report.
#### W27 — §6.6 «Мова»
- **Serves:** AC-53. **Do:** rewrite `D:/Work/Pets/Time2Fest/docs/site/00-overview.md:326-331` (Ukrainian): addresses (en unprefixed, `/uk/`, `/es/`, `/fr/`, country urlSlug), switcher (pills EN · ES · FR · УКР + cabinet setting, same page/query/hash, `t2f:lang`, no auto-redirect), canonical/hreflang, fallback en→uk, demo English-only without switcher, mail language rules (Referer / order / latest order).
- **Files:** docs-patch.md (§6.6 section). **Root docs are orchestrator-only (wave-orchestration §3):** write the change as a ready-to-apply patch section in `C:/Users/ADMIN/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_359ad0f2-bcef-4e10-835b-0930d88a93eb/spec-25/docs-patch.md`; do NOT edit the root file. Translators and the term lint read the patched glossary text from that patch. **Done means:** each of AC-1, AC-10, AC-11 and [А10] reflected (orchestrator checks). **Verify:** manual.
#### W28 — Catalog tests (red until T4 by design)
- **Serves:** AC-17…AC-22, NFR-3. **Do:** `tests/unit/i18n/catalog-parity.test.ts` (every uk key except `prelaunch.overrides.*` non-empty in en/es/fr; orphans `prelaunch.overrides.pass.page.metaTitle` (en), `prefest.faq.q5…a6` (es/fr) printed, not failed); `catalog-icu.test.ts` (same `{var}`, `<tag>`, plural/select argument names and categories present per value; parse with the ICU parser next-intl already depends on — to confirm the package, no new dependency, else a small tokenizer); `catalog-same-values.test.ts` + `same-value-allowlist.json` (`{locale: {key: reason}}`); `catalog-terms.test.ts` (es «huso», «vosotros», «usted»; fr «vous», «votre» — word-boundary, case-insensitive; exempt `legal.*`/document keys and `pass.buy.consent*`); `catalog-frozen.test.ts` + `uk-base.sha.json` (sha1 of every uk value at base `da02dc2d`, and of `pass.buy.consentAge`/`consentImmediate` in all 4 files) — AC-21/AC-22. Run once; record the red counts (expected: 419 missing es/fr, ~34 «husos», same-value findings) in the report.
- **Files:** the 5 tests + 2 JSON fixtures in `tests/unit/i18n/`. **Done means:** tests execute; frozen test green; others red only with the expected findings. **Verify:** `npx vitest run --maxWorkers=2 tests/unit/i18n/catalog-*.test.ts` (red expected except frozen).
#### W29 — Merge tool
- **Serves:** AC-17, AC-18, AC-21, AC-22. **Do:** `scripts/i18n/merge.mjs --from NOTES/i18n [--dry-run]`: reads `<l>/<ns>.json` (nested or flat) and `new-keys.*.json`; rejects: keys not in uk (except new-keys with 4 values), any uk value change, `pass.buy.consent*`, `prelaunch.overrides.*` for en/es/fr, ICU mismatch; writes `messages/<l>.json` with keys in uk order, 2-space indent, trailing newline (first asserts the current files round-trip byte-identically through `JSON.stringify(…, null, 2) + '\n'`; if not, mirrors their format); prints counts per locale/namespace. Unit test on fixtures.
- **Files:** `scripts/i18n/merge.mjs`, `tests/unit/i18n/merge.test.ts`. **Done means:** test green; `--dry-run` on an empty scratch dir changes nothing. **Verify:** web files.

### T2 — es/fr: `chat` and `room` (B, sonnet — translation into scratch)
#### W30 — 167 + 93 keys × es, fr
- **Serves:** AC-17, AC-18, AC-20. **Do:** translate from `en` (meaning check against `uk`) per the refreshed glossary, tú/tu, short labels for buttons/pills (≤ uk/en length where they are buttons); write `NOTES/i18n/{es,fr}/{chat,room}.json`; run `node scripts/i18n/merge.mjs --from NOTES/i18n --dry-run` (0 rejections). Key list: `NOTES/missing-{es,fr}.json`.
- **Files:** scratch only. **Done means:** dry-run accepts 520 values, 0 rejections. **Verify:** the dry-run.

### T3 — es/fr: remaining namespaces and demo data (B, sonnet — translation into scratch and data files)
#### W30a — `timeMachine` (44), `windows` (34), `siteMeta` (16), `demoTime` (15), `pay` (3), `reduceMotion` (1)
- **Serves:** AC-17 ([А6]), AC-16 (`siteMeta`). **Do:** as W30 → `NOTES/i18n/{es,fr}/<ns>.json`. `siteMeta` titles/descriptions without Cyrillic, country placeholders kept.
- **Files:** scratch only. **Done means:** dry-run accepts 226 values. **Verify:** dry-run.
#### W30b — Demo data es/fr
- **Serves:** AC-32. **Do:** `data/demo/es.json`, `data/demo/fr.json` mirroring `data/demo/en.json` (19 landmarks, 54 stream titles, 30 chat-script lines); `tests/unit/data/demo-locale-parity.test.ts` (same keys, 0 empty, no Cyrillic).
- **Files:** `data/demo/{es,fr}.json`, the test. **Done means:** test green. **Verify:** web files.

### S — Mail and order-language proofs (B, sonnet — tests and a render script only; no server source change)
#### W31 — Sign-in and change-email letters by Referer
- **Serves:** AC-34, AC-35, AC-36, EC-3. **Do:** `server/test/integration/mail-locale-auth.int.test.ts`: real `POST /api/auth/…` code request (path as `auth-code.int.test.ts`) with `Referer` `https://time2fest.com/`, `/uk/`, `/es/pass/`, `/fr/account/` → fake SMTP subject + `lang` per locale; change-email with `Referer` `/account/`, `/uk/account/`, `/es/account/`, `/fr/account/`; no `Referer` + `Accept-Language: fr-CA` → fr, `de` → en; `Referer`/`Accept-Language` carrying `<b>x</b>` never appear in subject/text/html.
- **Files:** that test. **Done means:** green. **Verify:** one int file.
#### W32 — Consent, auto-refund, reminder letters and Creem body
- **Serves:** AC-38, AC-39, AC-40, AC-42, EC-4, EC-5. **Do:** extend `payments-consent-mail.int.test.ts` (`:128-132` covers en/es/fr/de) with `uk` and assert the order row `locale` and one letter per locale; read the fake Creem request log (`GET /_control/requests`): one `product_id` across 4 starts, `customer` has only `email`, no locale/name fields; extend `payments-refunds.int.test.ts`: second pass on the same email per locale → auto-refund letter in that locale; extend `reminder-mail.int.test.ts`: subject with orders `es` then `fr` → French reminder; pass without order → English.
- **Files:** the three tests. **Done means:** green. **Verify:** one int file × 3. **Risk:** a red caused by server code → STOP the item, report (conductor escalates: opus + security-reviewer).
#### W33m — 20 mail samples
- **Serves:** AC-43. **Do:** `server/scripts/mail-samples.ts` (run `cd server && npx tsx scripts/mail-samples.ts --out <NOTES>/mail-samples`): renders `signInCodeMail`, `changeEmailCodeMail`, `passPurchaseConsentMail`, `passRefundAutoMail`, `reminderMail` × uk/en/es/fr with synthetic data (`example.com` addresses, fake code `123456`) into `<letter>.<locale>.html` (+ `.txt`); self-check: 20 files, `lang` equals the locale, no Cyrillic in en/es/fr; exit 1 otherwise.
- **Files:** `server/scripts/mail-samples.ts`. **Done means:** run prints 20 files, check OK. **Verify:** server files (tsc/eslint on the script) + the run. **Rules:** SEC → writes only under `--out`; no real data.

### V1 — Re-address tests and fidelity tooling (B, sonnet — mechanical)
#### W37 — e2e addresses
- **Serves:** AC-52 ([А1]). **Do:** every `page.goto`, URL expectation and link fixture in `tests/e2e/**` (34 files, 92 `goto`, 22 `country/` hits) → `/uk/…`; catalog country slugs → urlSlug (use `scripts/boards/readdress.mjs`'s mapping function, exported); `tests/e2e/server-clock/prelaunch-*.spec.ts` stay on prelaunch addresses (unchanged scheme); `playwright.config.ts` prod project command `pnpm build && npx --yes serve@14 out -l 3100` keeps working (prod output is assembled into `out`; expectations of `us8-production.prod.spec.ts` re-addressed). Run a smoke subset on `pnpm dev:test` (us2-country, us3-room, us9-auth, us14-legal).
- **Files:** `tests/e2e/**` (except `tests/e2e/i18n/**`), `playwright.config.ts`, `playwright.http.config.ts`. **Done means:** the smoke subset green on dev. **Verify:** dev e2e on those 4 specs.
#### W38 — layout-fidelity skill steps
- **Serves:** AC-50. **Do:** `.claude/skills/layout-fidelity/SKILL.md` §4 step 2 → `node scripts/site/build.mjs --flavor int --locales uk --out out-fid`; step 3 → manifests from `node scripts/boards/readdress.mjs --in BT/manifests --out <tmp>/manifests` (until the orchestrator re-addresses `BT/manifests` after merge, then drop the step); everything else unchanged.
- **Files:** that skill file. **Done means:** the two steps updated. **Verify:** read-through by the conductor.

### V2 — New e2e and shots tooling (B, sonnet — specs by AC wording)
#### W39 — Language e2e on the assembled int build
- **Serves:** AC-4, AC-7, AC-9, AC-10, AC-11, AC-29, NFR-2. **Do:** `tests/e2e/i18n/` under `playwright.http.config.ts` (new project `i18n` with viewports 375×812 and 1440×900): `switcher.spec.ts` (`/uk/country/japan/?zone=…` → ES → `/es/country/japan/?zone=…`; `/account/#settings` → FR → `/fr/account/#settings`; `localStorage['t2f:lang']`; new context with `locale: 'es-ES'` on `/` stays on `/`); `not-found.spec.ts` (`/es/nema/` Spanish 404, `/nema/` English); `country-zone.spec.ts` (`/es/country/united-arab-emirates/?zone=…` opens that zone); `links.spec.ts` (every [А2] page from each locale root: all same-origin `a[href]` except switcher and legal-other-language links start with the page prefix (en none), each target exists — HEAD 200 via the served dir); `overflow.spec.ts` (buttons, pills, tabs, labels: `scrollWidth > clientWidth + 1` → finding; 375 and 1440 × 4 × [А2]); extend `tests/e2e/a11y-all.spec.ts` to run over 4 prefixes (serious/critical = 0). Smoke on a `--locales uk,es` int build.
- **Files:** `tests/e2e/i18n/*.spec.ts`, `tests/e2e/a11y-all.spec.ts`, `playwright.http.config.ts` (project only). **Done means:** specs run; on the uk,es smoke build they pass for uk/es. **Verify:** http e2e on `tests/e2e/i18n`.
#### W40 — Purchase and return language
- **Serves:** AC-37, AC-41, AC-47. **Do:** `tests/e2e/server-clock/pass-http.spec.ts`: parametrize `/pass/`, `/uk/pass/`, `/es/pass/`, `/fr/pass/` → intercept `POST /api/checkout/start` body `locale`; fake Creem redirect lands on `/<l>/pass/?order=` (en: `/pass/?order=`); Google sign-in from `/fr/pass/` returns to `/fr/pass/` (mock OAuth of the stack — to confirm; else record follow-up 7). `prelaunch-pass.spec.ts`: 4 languages start → fake Creem → return → consent letter language (fake SMTP).
- **Files:** those two specs. **Done means:** green on the respective builds (int all-4 in V3; prelaunch build). **Verify:** http e2e on each spec.
#### W41 — Shots script
- **Serves:** AC-51. **Do:** `scripts/site/shots.mjs --base <url> --out <NOTES>/shots [--locales] [--widths 375,1440]`: [А2] pages (one representative country: japan) × 4 locales × widths, full page, file `<page>.<locale>.<width>.png`, plus an `index.html` contact sheet placing en/es/fr beside uk.
- **Files:** `scripts/site/shots.mjs`. **Done means:** a run on a uk,es smoke build writes files. **Verify:** the run (≤20 shots smoke).

### T4 — Shared fixes and the merge (B, sonnet — serialized catalog writer; after P2–P6)
#### W33 — Shared-value fixes
- **Serves:** AC-19, AC-20, В6. **Do:** from the T1 red findings: replace «huso(s)» with «zona(s) horaria(s)» (34) and any other glossary violation; fr English leftovers; every es/fr value equal to en and every en value equal to uk → translate or add to `same-value-allowlist.json` with a reason (brand, «Pass», numbers, formats); write as scratch `NOTES/i18n/<l>/_fixes.json`.
- **Files:** scratch, `tests/unit/i18n/same-value-allowlist.json`. **Done means:** dry-run accepts all. **Verify:** dry-run.
#### W34 — Merge
- **Serves:** AC-17…AC-22, NFR-3. **Do:** `node scripts/i18n/merge.mjs --from NOTES/i18n` (T2, T3, W33 and every `new-keys.*.json` from lane A); then all `tests/unit/i18n/*.test.ts` green, `server/test/unit/mail-pass-purchase-consent.test.ts` green, `node scripts/prelaunch/messages.mjs --strict en,es,fr` exit 0.
- **Files:** `messages/{uk,en,es,fr}.json`. **Done means:** listed checks green; `git diff --stat messages/uk.json` shows only additions (new keys, if any). **Verify:** web files on `messages/*.json` + the named tests.
#### W35 — Changed shared keys list
- **Serves:** AC-46 (manual part), EC-15. **Do:** list of en/es/fr keys whose **existing** value changed and that belong to the prelaunch subset (`lib/prelaunch/messageSet.mjs` NAMESPACES/SUBTREES) → `NOTES/changed-shared-keys.json` with the prelaunch pages that render them (best effort by namespace).
- **Files:** NOTES only. **Done means:** file exists. **Verify:** —.

### T5 — Independent translation check (B, **opus** — independent judgment on pass, consent, payment and sign-in wording in two languages; must not be the translator's context)
#### W36 — Back-translation and term lint
- **Serves:** AC-54, AC-20. **Do:** fresh agent: back-translate to English every es/fr value of `pass.*`, `pay.*`, checkout/order notices, `auth.*`, `account.*` (email change, delete), legal-page UI strings (`legal.*` UI, not the markdown documents), cookie/consent UI; compare with en meaning; check tone (tú/tu, except documents and `pass.buy.consent*` which are frozen and only reviewed), glossary terms, placeholders. Report `NOTES/translation-check.md`: key, locale, finding, decision (fixed / accepted with reason). Fixes go to `messages/{es,fr}.json` directly (single writer now), never uk, never consent keys; re-run catalog tests.
- **Files:** `messages/{es,fr}.json`, NOTES report. **Done means:** every finding has a decision; catalog tests green. **Verify:** `npx vitest run --maxWorkers=2 tests/unit/i18n`.

### V3 — Evidence builds (A, sonnet — heavy runs, alone on the machine)
#### W42 — Full int build, checker, language e2e
- **Serves:** AC-1, AC-2, AC-3, AC-5, AC-6, AC-8, AC-13…AC-16, AC-24, AC-29, AC-30, NFR-1, NFR-2, AC-4, AC-7, AC-9…AC-11. **Do:** disk check; `site build --flavor int` (4 locales); `pnpm build:prelaunch:domain` (for `--prelaunch`); `node scripts/site/check.mjs out-int --prelaunch out-prelaunch` green; stack up; http e2e `tests/e2e/i18n` + `a11y-all`. Overflow findings → shorten en/es/fr values in `messages/*.json` (never uk, never layout/CSS) and re-run the failing spec only.
- **Files:** `messages/{en,es,fr}.json` (overflow fixes only). **Done means:** checker exit 0; i18n specs and a11y green. **Verify:** those commands.
#### W43 — Prelaunch unchanged
- **Serves:** AC-44, AC-45, AC-46, AC-47. **Do:** `pnpm build:prelaunch:domain` + `pnpm check:prelaunch` exit 0; `cmp` of `sitemap.xml`, `robots.txt`, `_redirects` vs `out-base/prelaunch/`; shots via `scripts/prelaunch/shots.mjs` → `scripts/prelaunch/compare.mjs` (to confirm args) vs `out-base/prelaunch-shots`: uk pages and pages without changed keys ≤0.1 %, horizontal scroll 0 in `report.json`; pages listed in `NOTES/changed-shared-keys.json` → put side-by-side pairs into `NOTES/prelaunch-changed/` for the orchestrator's eyes; `prelaunch-pass.spec.ts` (W40) green.
- **Files:** none. **Done means:** all green; pairs saved. **Verify:** those commands.
#### W44 — Demo unchanged
- **Serves:** AC-49. **Do:** `pnpm build:demo`; paths and fingerprint equal `out-base/demo/*`; demo sample shots vs `out-base/demo-shots` ≤0.1 %; English, no switcher (pills absent).
- **Files:** none. **Done means:** equal + ≤0.1 %. **Verify:** fingerprint compare + `compare-live.mjs`.
#### W45 — Shots for the owner; status check
- **Serves:** AC-51, AC-55. **Do:** `node scripts/site/shots.mjs --base http://localhost:4011 --out NOTES/shots` over `out-int`; `npx vitest run --maxWorkers=2 tests/unit/prelaunch/locales.test.ts` and confirm `scripts/prelaunch/routes.mjs:13` values unchanged.
- **Files:** none. **Done means:** shots + contact sheet exist; test green. **Verify:** listing + test.

## Execution
| Lane / phase | Executor | Model | Work items | Files (disjoint) | Depends on | Parallel with | Isolation |
|---|---|---|---|---|---|---|---|
| P0 — baselines (A) | implementer | sonnet | W1–W4 | `scripts/site/css-fingerprint.mjs`, its test, (`scripts/prelaunch/shots.mjs` width flag only if missing); `out-base/**` | — | T1 | builds HEAVY (one at a time); must finish before any lane-A source edit |
| T1 — glossary, §6.6, catalog tests, merge tool (B) | implementer | sonnet | W26–W29 | glossary, `00-overview.md` §6.6, `tests/unit/i18n/catalog-*.test.ts`, `uk-base.sha.json`, `same-value-allowlist.json`, `scripts/i18n/merge.mjs`, `tests/unit/i18n/merge.test.ts` | — | P0 | unit only (light) |
| P1 — spike, GO/NO-GO (A) | implementer | **opus** — build architecture under the Turbopack CSS-order constraint; decides whether the plan proceeds | W5–W8 | `lib/i18n/{siteLocale,messages}.ts`, `i18n/request.ts`, `next.config.ts`, `package.json`, `scripts/site/{assemble,build}.mjs`, `scripts/boards/readdress.mjs`, tests `tests/unit/i18n/{messages-fallback,site-locale}`, `tests/unit/next-config`, `tests/unit/site/{assemble,readdress}` | P0 | T2 | builds + stack + capture HEAVY; NO-GO → lane A stops |
| T2 — es/fr chat, room (B) | implementer | sonnet | W30 | `NOTES/i18n/{es,fr}/{chat,room}.json` | T1 | P1 | scratch only |
| P2 — addresses (A) | implementer | sonnet | W9–W13 | `lib/i18n/{countrySlug,basePath}.ts`, `app/(live)/country/[slug]/page.tsx`, `lib/live/countryHref.ts`, `lib/legal/{siteLinks.ts,sitePages.tsx}`, audit fixes (listed in report), `next.config.ts` (dev rewrite only), `server/scripts/serve-int.mjs`, `scripts/site/check.mjs`, tests `country-slug`, `base-path`, `site-links`, serve-int 404, `site/check` | P1 GO | T3 | unit only |
| T3 — es/fr rest + demo data (B) | implementer | sonnet | W30a, W30b | `NOTES/i18n/{es,fr}/{timeMachine,windows,siteMeta,demoTime,pay,reduceMotion}.json`, `data/demo/{es,fr}.json`, `tests/unit/data/demo-locale-parity.test.ts` | T2 | P2 | unit only |
| P3 — switcher, SEO, return paths (A) | implementer | **opus** — open-redirect guard, checkout/auth return paths, SEO byte parity | W14–W17 | `lib/i18n/{switchTarget,fullSiteMeta}.ts`, `components/shell/Menu.tsx`, `components/account/AccountSettings.tsx`, metadata in `app/**/page.tsx` (list in W16), `lib/legal/sitePages.tsx` (metadata fn), `app/not-found.tsx`, `stores/pass.ts`, `lib/auth/paths.ts`, tests `switch-target`, `lang-switch`, `full-site-meta`, `pass-locale` | P2 | S | unit only |
| S — mail and order proofs (B) | implementer | sonnet | W31, W32, W33m | `server/test/integration/{mail-locale-auth,payments-consent-mail,payments-refunds,reminder-mail}.int.test.ts`, `server/scripts/mail-samples.ts` | T3 | P3 | shared lock, slot 1 DB; server red → STOP item |
| P4 — in-code strings (A) | implementer | sonnet | W18, W19 | 16 `inSiteLocale` files (W18), `lib/i18n/siteLocale.ts`, `stores/guest.ts`, `components/legal/LegalPage.tsx`, `components/shell/Menu.tsx`, `tests/unit/i18n/in-site-locale.test.ts` | P3 | V1 | unit only |
| V1 — re-address tests, fidelity skill (B) | implementer | sonnet | W37, W38 | `tests/e2e/**` except `tests/e2e/i18n/**`, `a11y-all.spec.ts`, `pass-http.spec.ts`, `prelaunch-pass.spec.ts` (re-address only — V2 extends them later); `playwright.config.ts`, `playwright.http.config.ts`, `.claude/skills/layout-fidelity/SKILL.md` | S, P2 | P4 | dev server :3000 for the smoke (one Playwright run) |
| P5 — formatting, search, chat, notifications (A) | implementer | sonnet | W20–W22 | `lib/i18n/{time,localeTag}.ts`, `lib/search/countrySearch.ts`, `lib/prefest/model.ts` (after P4), chat translate + `components/chat/parts/Message.tsx`, `lib/notifications/itemText.ts`, listed components with `'uk'`/`'uk-UA'`/`Intl`, tests W20–W22 | P4 | V2 | unit only |
| V2 — language e2e, purchase e2e, shots tool (B) | implementer | sonnet | W39–W41 | `tests/e2e/i18n/**`, `tests/e2e/a11y-all.spec.ts`, `tests/e2e/server-clock/{pass-http,prelaunch-pass}.spec.ts`, `playwright.http.config.ts` (project), `scripts/site/shots.mjs` | V1, P3 | P5 | smoke int build (`--locales uk,es`) HEAVY — not while P5 runs a build (P5 is unit only) |
| P6 — data in page language (A) | implementer | sonnet | W23–W25 | `lib/data/{demoLocale,load}.ts`, `lib/live/streamTitle.ts`, title-rendering components, `lib/chat-sim/{script,simulator}.ts`, tests W23–W24 | P5, T3 | — | unit only |
| T4 — fixes and merge (B) | implementer | sonnet | W33–W35 | `messages/{uk,en,es,fr}.json`, `tests/unit/i18n/same-value-allowlist.json`, `NOTES/i18n/*/_fixes.json`, `NOTES/changed-shared-keys.json` | P6, V2 | — | sole catalog writer |
| T5 — independent check (B) | implementer (fresh) | **opus** — independent judgment on pass/consent/payment/auth wording in es/fr | W36 | `messages/{es,fr}.json`, `NOTES/translation-check.md` | T4 | — | must not reuse T2/T3/T4 context |
| V3 — evidence builds (A) | implementer | sonnet | W42–W45 | `messages/{en,es,fr}.json` (overflow fixes only); outputs in `out-*`, `NOTES/**` | T5 | — | builds + stack + capture HEAVY, alone |
| L — integration pass | conductor | — | — | none | V3 | — | see below |

**L (conductor, not a phase):** rebase on `master` → **layout-fidelity gate** (skill `layout-fidelity` with W38's steps: all boards of the re-addressed manifests on `--flavor int --locales uk`; `fidelity-triager` for 0.1–0.5 %; 0 `layout`) = AC-50 → `scripts/site/check.mjs` on a `--flavor prod` output (AC-1 prod) → **one** full verify equal to `.github/workflows/verify.yml` (web, contracts incl. `contract-surface --check` = AC-48, server incl. `pnpm test:int`, edge, infra, prelaunch build) + the re-addressed e2e suites (dev and http configs, `--workers=2`) = AC-52 → **one combined review** on the whole diff: `security-reviewer` (Opus; return paths, switcher target, serve-int, scripts) + `architecture-reviewer` (Sonnet) → one fix round (HIGH, MEDIUM) → targeted re-runs → merge into `master`, push → orchestrator: apply `node scripts/boards/readdress.mjs --in BT/manifests --out BT/manifests` equivalent in place (D7; a copy of the old manifests kept in `BT/manifests/_pre-spec25/`), then drop W38's temporary step; docs patch (spec `:468-475`: `waves.md` §10b/SPEC-24/SPEC-22b urlSlug, `frontend-seam.md` §3.5, `backlog.md`); hand the orchestrator `NOTES/mail-samples/` (AC-43), `NOTES/shots/` (AC-51), `NOTES/translation-check.md` (AC-54), `NOTES/prelaunch-changed/` (AC-46 eyes), `NOTES/spike.md`.

## Verification plan
| Command | Directory | Passing means |
|---|---|---|
| web files on each phase's files | repo root | typecheck, lint, related tests green |
| server files on S/W12 files | `server` | typecheck, lint, related unit tests green |
| one int file (W31, W32 × 3) | `server` | each named integration file green under the shared lock |
| `npx vitest run --maxWorkers=2 tests/unit/i18n` | repo root | catalog tests green (after T4/T5) — AC-17…AC-23, NFR-3 |
| `node scripts/i18n/merge.mjs --from NOTES/i18n --dry-run` | repo root | 0 rejections (T2, T3, T4) |
| `node scripts/site/build.mjs --flavor int [--locales …]` | repo root | assembled output (P1, V2 smoke, V3) |
| `node scripts/site/css-fingerprint.mjs … --compare …` | repo root | uk int and demo CSS order identical to baseline (P1, V3) |
| `BT/snapshot.mjs` + `node scripts/boards/compare-live.mjs` | repo root | sample (P1), demo (V3), full uk gate (L) ≤0.1 % after triage |
| `node scripts/site/check.mjs out-int --prelaunch out-prelaunch` | repo root | AC-1…AC-3, AC-5, AC-6, AC-8, AC-13…AC-16, AC-24, AC-30, NFR-1 |
| http e2e `tests/e2e/i18n`, `a11y-all`, `pass-http`, `prelaunch-pass` | repo root | AC-4, AC-7, AC-9…AC-11, AC-29, AC-37, AC-41, AC-47, NFR-2 |
| `pnpm build:prelaunch:domain && pnpm check:prelaunch` + `cmp` × 3 + prelaunch shots compare | repo root | AC-44, AC-45, AC-46 |
| `pnpm build:demo` + paths/fingerprint/shots compare | repo root | AC-49 |
| `cd server && npx tsx scripts/mail-samples.ts --out NOTES/mail-samples` | `server` | 20 files, self-check OK (AC-43) |
| L: full verify per `verify.yml` + re-addressed e2e | each package | the only full-suite run (AC-48, AC-52) |
| manual: §6.6 + glossary, mail samples, shots, translation report, prelaunch changed pages | — | AC-43, AC-46 (eyes), AC-51, AC-53, AC-54 |

## Assumptions
- Next 16 static export with `basePath` writes the export at the root of `distDir` (not under `/<basePath>/`), prefixes `_next` asset URLs and `next/link`/router navigation, and does not prefix raw `<a>`/`<img>`/`fetch` paths. **Not established — P1 (W6/W8) verifies it before anything depends on it.**
- Turbopack CSS chunk grouping depends on the page set and imports, not on `basePath` or `NEXT_PUBLIC_*` values (D1). **Measured in P1 (W8 step 1, 2, 5).**
- `fetch('/api/…')` in the http client stays at the origin root under `basePath` (client base URL `''`, `lib/api/http/checkout.ts`), so API calls and `Referer` paths (`/uk/…`) reach `/api/*` unchanged; `server/src/mail/requestLocale.ts:11-29` already maps unprefixed → en and `/uk|es|fr/` → that locale, so no server change is planned (S proves it).
- Server return-path validation accepts `/<l>/pass/…` (to confirm in W17; if not, the item stops).
- Pages show only one locale's catalog, so passing `prelaunch.*` (non-override) keys to en/es/fr builds is harmless; `prelaunch.overrides` are stripped (W5) to keep Cyrillic out of en/es/fr payloads (AC-24).
- `/about/` kept in every output (D4); `app/{en,es,fr}/[doc]` pruned from non-demo outputs (D3).
- Board manifests re-addressed by copy during the wave, in place by the orchestrator after merge (D7).
- Demo board sample = one board per distinct URL path × 2 breakpoints (Spec follow-up 2).

## Open questions
None blocking. OQ-1 (`/pricing/` in festive mode) and OQ-2 (edge Worker for `/uk/…`, `/en/…` redirects) are deferred by the spec and block no AC. P1 is a technical gate, not an open question: its NO-GO path is defined (D1 fallback → re-plan).

## Research used
- Planner reads: spec (whole); `NOTES/research-routing.md`, `NOTES/research-texts-mail.md` (both whole); `docs/backend/sdd-routing.md`; `.claude/sdd-engineering.json`; `.claude/skills/run-plan-auto/SKILL.md`; `.claude/skills/layout-fidelity/SKILL.md` (§1–§7); SPEC-17 plan (header, contract block, execution, tail) as format template; `docs/knowledge/gotchas.md` (grep build/Windows lines: `:13`, `:57`, `:93`).
- Code read: `next.config.ts` (whole), `i18n/request.ts`, `lib/i18n/siteLocale.ts`, `lib/env.ts:1-30`, `lib/prelaunch/seo.ts:1-140`, `lib/prelaunch/href.ts:30-50`, `lib/prelaunch/countryHref.ts`, `lib/live/countryHref.ts`, `scripts/prelaunch/build.mjs` (whole), `server/scripts/lib/worktree.mjs` (slot rules), `server/scripts/serve-int.mjs` (404 lines), `package.json` scripts, `playwright*.config.ts` (projects, webServer), `.github/workflows/verify.yml` (build steps), `.gitignore`; listings of `app/`, `app/(live)`, `app/[locale]`, `tests/e2e`, `server/test/integration`, `data/demo`, `BT/manifests` (URL path histogram), `BT/snapshot.mjs` (options); greps for `inSiteLocale` files, raw `href="/`, `window.location`, `/about/` links.
- Routed stack skills (`engineering-paved-path:*`) were not loadable in this planning session; rules are cited by skill name from the routing table and are loaded by each implementer per `sdd-routing.md` §1.
- No planner researchers dispatched: the two prior research notes cover the code; the one external fact (Next `basePath` + static export behaviour) is verified empirically by the P1 spike, which is cheaper and more reliable than a doc summary.

## Rollback / blast radius
- Revert the branch: no migration, no contract change, no server source change; catalogs revert with the branch.
- The live time2fest.com is the prelaunch build, deployed separately by the owner; this wave does not deploy anything. AC-44…AC-46 prove the prelaunch output unchanged except the owner-accepted shared texts (В6) — and those reach time2fest.com only when the owner re-deploys.
- The demo on Vercel builds with `pnpm build:demo`, unchanged script and config branch; AC-49 proves identical addresses and visuals.
- Worst case after merge: a full-site build breaks or uk shifts → `build`/`build:int` fall back by reverting the `package.json` scripts and `basePath` (P1 files) — the rest (catalogs, helpers, tests) is inert without them, except re-addressed e2e (revert with them).
- Output size: four `_next` copies per full-site output — reported in `NOTES/spike.md` for SPEC-22b's hosting decision (asset count limits).
