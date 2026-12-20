# Plan: SPEC-22a — Night rules, page alarms, runbook, failure matrix, off-season

Spec: `docs/specs/SPEC-22a-night-rules.md` (31 AC). Branch `spec-22a` from `origin/master` 97e9c4c0.
Mode: conductor session + fresh-context implementers per phase; targeted tests only locally; one full `verify.yml` run on GitHub Actions on the rebased wave branch at the end.

Context budget for every implementer: read only own phase rows below and the AC it names; code by grep + ranges ≤150 lines; output `| tail -40`.

## Execution

| Phase | AC | Model | Why opus | Depends |
|---|---|---|---|---|
| P1 Registry: night list, realtime domain, ack→unattended e2e | AC-8…AC-14, AC-16 | sonnet | — | — |
| P2 Edge origin check (Worker cron → R2 → Telegram; server metric) | AC-1…AC-7 | opus | Worker + secret handling + new cron surface (security) | — |
| P3 Deploy freeze guard | AC-25…AC-27 | sonnet | — | — |
| P4 Off-season + season transition | AC-28…AC-31 | opus | may expose domain gaps across rights/presence/rating/catalog; judgment on fixes | — |
| P5 NFR-14 matrix test + fault-drill script | AC-20…AC-24 | sonnet | — | P1 (realtime probe) |
| P6 Docs: alarms.md page table, night-runbook sections, owner-sleeps table | AC-15, AC-17…AC-19 | sonnet | — | P1, P2 (codes final) |
| R Reviews: security-reviewer (P2, P3, P5 script) 1+1; architecture-reviewer ≤2 | — | opus / sonnet | — | P1–P5 |
| V Rebase, commit, orchestrator pushes `spec-22a`, CI full run (incl. exclusive) | — | conductor | — | R |

P1, P2, P3 run in parallel (disjoint files; ≤2 heavy at once). P4 after P3. P5 after P1. P6 last.

## Affected surface

- P1: `server/src/registries/ops.ts` (domain `realtime`, `NIGHT_PAGE_KINDS`, `ops/emergency-deploy` log row), `server/src/registries/__scan` test, `server/src/ops/realtimeProbe.ts` (new, lease `ops-realtime`, 30 s, 3 fails), `server/src/opsWiring.ts`, `server/src/adapters/overviewSources.ts` (metric `realtime.check`), tests `server/test/integration/night-alarms.int.test.ts` (loop over list via `alarm` door + `expectAlarmInTestChannel`; ack + 15 min virtual clock → unattended `alarm` cause → strict chat), `server/test/exclusive/realtime-alarm.exclusive.test.ts`, `server/test/integration/unattended-rules.int.test.ts` (AC-16 summary).
- P2: `workers/edge/src/originCheck.ts` (new), `workers/edge/src/index.ts` (`scheduled` handler), `workers/edge/src/env.ts`, `workers/edge/wrangler.json` (`triggers.crons` for rehearsal/prelaunch/production, not test), `workers/edge/test/origin-check.test.ts`, `config.test.ts`; server: `server/src/ops/edgeOriginCheck.ts` (read `<p>ops/origin-check.json` via existing R2 adapter, stale >5 min → no data), registry `edge` un-reserve, overview block. Secrets by name only; token never logged. Telegram call format mirrors `server/src/ops` sender (domain title, code, meaning).
- P3: `infra/ops/freeze.mjs` (pure `freezeState(now, cfg)` + CLI), `infra/ops/test/freeze.test.mjs`, `.github/workflows/deploy.yml` (first step; inputs `reason`, `emergency`; job summary), defaults per spec Q1 in `infra/ops/freeze.config.json`.
- P4: `server/test/integration/off-season.int.test.ts`, `season-transition.int.test.ts`; `server/src/cli/season.ts` (`ops season:new --key --dry-run`, refuses while previous window open), fixes in `server/src/{rights,presence,rating,catalog}` only where tests fail. Migration only if a "current season" flag proves necessary (then `migration-safety`).
- P5: `server/test/exclusive/nfr14-matrix.exclusive.test.ts` (rows reference existing `deps-down`, `realtime-recovery`, `r2-down`, `mail-failover`, `ai-*`; add Redis full row, YouTube via `noYoutubeNetwork`, Creem via `payments-config` door), `server/scripts/fault-drill.mjs` + unit test (refuses class `production`).
- P6: root `docs/backend/alarms.md`, `docs/backend/night-runbook.md`, link from `red-button.md` (root docs, outside git `web`).

## Verification

- Per phase: `npx tsc --noEmit -p server`, targeted vitest `--maxWorkers=2` on new/changed tests; Worker tests in `workers/edge`.
- Final: GitHub Actions `verify.yml` on `spec-22a` (includes exclusive suite).
- Manual at P-MR (owner + orchestrator): each runbook section, owner-sleeps drill, `fault-drill.mjs` per NFR-14 row on rehearsal (needs owner "yes" for the rehearsal node), cron alert from the rehearsal Worker to the test channel.

## Estimate

P1 2–3 h, P2 3 h, P3 1 h, P4 3–4 h (risk: domain gaps), P5 2–3 h, P6 2 h, reviews + CI 2 h → ~15–18 h of agent time, ~2 days wall clock with parallel phases.
