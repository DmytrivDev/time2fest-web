# Implementation plan: Chat — AI moderation with hold ("На перевірці"), fallback and slow modes, reports with an owner queue, pass-only translation from server text, stricter unattended mode, server-provided realtime channel names, `chat` fully on http (SPEC-16)

**Route** — A (spec-driven).
**Requirements source** — `spec-16/SPEC-16-chat-moderation.md` (side-session notes folder; Status: draft, 0 `[NEEDS CLARIFICATION]` markers; OQ-1…OQ-4 resolved by the owner 29.11 and encoded in AC-11, AC-38, AC-48/49, AC-58: AI ceiling $100/night + $200/month, no per-pass translate limit, skeleton and review-hold defaults kept). AC-1…AC-59, EC-1…EC-17, NFR-1…NFR-10, owner decisions В1–В7, session decisions [А1]–[А14]. When the spec is copied into the repo it becomes `docs/specs/SPEC-16-chat-moderation.md`; line numbers below refer to the notes copy.
This plan implements those requirements; it does not define or change them.
**Execution mode** — **single conductor, sequential phases, two lanes with disjoint files** (as SPEC-11/14/15; settled by the caller's brief): Lane A = server (one implementer at a time), Lane B = contracts, web client, site, admin slice UI, suites. P1 and P2 run alone (they touch both sides); afterwards parallel pairs P5∥P11, P6∥P12, P7∥P13, P8∥P14, P10∥P15 (see `Execution`). Reason: `server/src/chat/{service,publisher,hold}.ts`, `server/src/container.ts`, `server/src/registries/{routes,rateLimits}.ts` are touched by several Lane-A phases, so Lane A serializes; the machine allows ≤2 heavy processes (`docs/backend/sdd-routing.md` §7).
**Out of scope** — the spec's Non-goals: toasts and `toasts.check` (В1); greetings counter and chat drawers ("шторки") — **not touched** (В5); DeepSeek or any second provider (В2 — on Claude failure translation is `unavailable`); the logic that switches unattended mode on/off (FR-ADM-07, [А8]); bans from the queue; the 30-day report purge job (SPEC-20); new views for `translate-limit`, report limit, report-hide ([А10]); deploying to `test.time2fest.com` before merge (В6); the paid smoke test with a production Anthropic key; demo on Vercel stays `sim` ([А13], EC-17). Rebase, the one full verify, k6 runs, reviews (architecture; `security-reviewer` is mandatory — realtime, test doors, personal data, owner write surface), merge and push belong to the conductor (L), not to any phase.

Repository root for every path = the worktree created for SPEC-16 from `master` **after SPEC-15 is merged** (code base today: `D:/Work/Pets/Time2Fest/web/.claude/worktrees/spec-15`, branch `spec-15-chat`). Worktree name `spec-16-<slug>` → port slot 32 (derived, do NOT set `T2F_SLOT`; `server/scripts/lib/worktree.mjs`: `spec-NN-*` → `2·NN`), databases `t2f_spec_16_*` / `…_test`, channel prefix `spec_16_`.

- **Do not commit, never push** (the conductor commits after each phase). Never stage `tsconfig.json`. `server/src/migrations/**` is touched only in P3. `scripts/contract-surface.baseline.json` only in P1 and P2.
- **Never read** (`sdd-routing.md` §6): `research_data/**`, `dashboard/secrets/**`, `.env*` other than `*.env.example`, `**/reference-boards/**`, `board-tools/shots/**` except flagged `*.diff.png`/`*.fid.png`, `out*/`, `.next*/`, `docs/archive/**`, `Old Project/**`, `graphify-out/graph.json`, `pnpm-lock.yaml`, `docs/decision.md` whole (grep + range only).
- **No new dependency** (`pnpm install` is not run). **No DeepSeek** anywhere (В2, NFR-10). Videos only muted if a page is opened in a browser.
- Machine: Vitest `--maxWorkers=2`; integration files one at a time under the shared lock; Playwright `--workers=2`; one heavy process at a time besides one implementer (`serve`, `build:int`, board capture, server `next build`).
- Paths marked **(to confirm)** were not opened by the planner; the implementer checks them with Grep / `graphify explain` (skill `graphify-rules`) before editing and keeps the plan's intent.
- Phase ids P1 … P18 (+ L); work items W1 … W66. Every phase brief: plan header, own `Execution` row, own items, the `Affected surface` rows of its files, the ACs its items cite (`sdd-routing.md` §5: ~80 tool calls, code in ≤150-line ranges, output `| tail -40`).

### Command shorthands used in `Verify` lines
- **server files** = config `server` → `files` (in `server/`): `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **contracts files** = config `contracts` → `files` (in `packages/contracts/`) plus `node ../../scripts/contract-surface.mjs --check`.
- **web files** = config `web` → `files` (repo root): `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **one int file** = in `server/`: `node scripts/lock.mjs --mode shared -- npx vitest run -c vitest.integration.config.ts --maxWorkers=1 test/integration/<file>` (stack up per skill `local-stack`, slot 32, DB migrated and seeded; never `pnpm` after `--` on Windows). One file per command.
- **migcheck** = in `server/`: `node scripts/db.mjs migcheck up` → `pnpm migrate` → `pnpm migrate:down` → `pnpm migrate` → `node scripts/db.mjs migcheck drop`; then `node scripts/verify-schema.mjs`.
- **contract run** = repo root, server served (`node server/scripts/stack.mjs serve`, slot 32): `node scripts/contract-run.mjs` (`chat`, `site`, `live` green on both columns); without the server `--sim-only`.
- **http e2e** = repo root, `pnpm build:int` once (with `NEXT_PUBLIC_REALTIME_URL` for the realtime cases), then `pnpm serve:int` + server served: `npx playwright test -c playwright.http.config.ts <spec> --workers=2`.

## Planner decisions

- **[П-1] Channel names travel inside the site state** (AC-1…AC-3, [А1]). `channels {siteState, liveStreams, liveViewers}` is computed with `channelName(row, undefined, deps.realtime?.prefix ?? '')` (`server/src/domain/realtime/channels.ts:66-79`; rows `registries/channels.ts`) — the same call the publisher, `container.ts:395` and `chatServices.ts:66` use. It is added where the snapshot is built (`server/src/domain/site/snapshot.ts` / `server/src/site/snapshot.ts`, to confirm), so the endpoint body, the `site:state` `snapshot` event and the R2 `site/latest.json` copy all carry it. The R2 prepared / red-button documents of SPEC-08 (`SITE_R2_KEYS`, `packages/contracts/src/site.ts:68-72`, `server/src/cli/sitePrepared.ts`, `workers/edge/src/redButton.ts`) may lack it: the client parser accepts a state without `channels` and then subscribes to nothing (poll only) — it never falls back to names it builds itself (AC-2). Client side: `lib/api/http/realtime/channels.ts` (new) holds the names from the first good site-state read; `site.ts`, `live.ts` (streams and viewers) and `lib/time/rehearsalClock.ts` wait for it. Prod / rehearsal prefix is `''` (`domain/realtime/config.ts:37-42`), so names are unchanged there.
- **[П-2] Storage: one migration `spec16_chat_moderation`.** Payload part is **generated**: new global `chatModerationSettings` (AC-25 values) and two new fields on `moderationSettings` (`unattendedReviewThreshold` 0.35, `unattendedBlockThreshold` 0.65, [А12]) → `pnpm --dir server migrate:create spec16_chat_moderation` produces the DDL for them; then `node scripts/fix-migration-down.mjs <file>`; the chat tables follow SPEC-15 [П-1] (raw SQL on the rights pool, `db.execute(sql.raw(...))`, appended to the same generated file — migration-safety check 1 reported as the named DDL deviation, as in SPEC-15):
  - `chat_messages`: CHECK `moderation IN ('ok','hidden','held')` (drop + add constraint); new nullable `held_at bigint` (creation instant of the hold, timers read it), `decided_at bigint` (set once by the single winner of a hold decision); partial index `(held_at) WHERE moderation = 'held'` (check 8: chat is not live in any public environment before this merge, so the table is small; justification recorded here).
  - `chat_reports (message_id text, reporter text, room text, created_at bigint, PRIMARY KEY (message_id, reporter))` + index `(reporter)`; `reporter` = subject id, replaced by `erased:<uuid>` on erase (keeps the distinct count, AC-53).
  - `chat_queue (message_id text PRIMARY KEY, room text, kind text CHECK IN ('report','held'), state text CHECK IN ('open','auto-hidden','closed'), reporters int NOT NULL DEFAULT 0, first_at bigint, last_at bigint, restored_at bigint NULL)` + index `(state, reporters DESC, last_at DESC)`.
  - `chat_translations (message_id text, to_lang text, text text CHECK (length ≤ 600), created_at bigint, PRIMARY KEY (message_id, to_lang))`.
  - `down`: `UPDATE chat_messages SET moderation='hidden' WHERE moderation='held'` before restoring the old CHECK, then drop the new tables/columns/index and the generated global DDL. Expand-only for the previous image (check 9): the old image never writes `held`.
- **[П-3] Hold pipeline** (AC-5…AC-15, [А2]–[А6]). Pure rules in `server/src/domain/chat/hold.ts`: `isNewAuthor(okCount, newAuthorMessages)`; `holdsNewAuthors(room, unattended, holdNewAuthorsRooms)`; `holdDecision(row, event)` for events `verdict(allow|block|review)`, `fallback(allow|block)`, `review-timeout`, `owner(restore|hide)`, `author-remove` → next state or `ignore` (late verdict after fallback, EC-3; verdict after remove, EC-2). Application `server/src/chat/hold.ts`: async verdict runner (in-process promise per held id, deadline 5 s) + a 1 s sweeper ticker that claims `held` rows of new authors with `held_at ≤ now − 5 s AND decided_at IS NULL` (also after a restart, AC-10) and decides with the fallback filter `@time2fest/rules/text/fallback` (as `server/src/moderation/verdict.ts:187-188`), raising `chat/hold-overdue`. Every decision is a conditional `UPDATE … WHERE moderation='held' AND decided_at IS NULL RETURNING` — exactly one winner across nodes and between runner, sweeper, owner and author. Release = `moderation='ok', created_at = now` (server clock, [А5]) → existing batched `publishMessages`, then observers and `chat.reply` (as `service.ts:202-221` today). Every held → ok/hidden decision also publishes the personal `update {room, id, patch}` to `user:#<subject>` (`channelName(user row, subject, prefix)`, [А6]). "New author" = fewer than `newAuthorMessages` rows with `moderation='ok'` by the subject across rooms (store `countOk(subject, cap)`, cached per subject in the fast store for 60 s, invalidated on release).
- **[П-4] Verdict thresholds per call.** `verdict.verdict({kind, text, thresholds?})` gains an optional `thresholds` override (`server/src/moderation/verdict.ts:160`); chat passes the unattended pair while the mode is on (AC-43). Additive: other callers unchanged.
- **[П-5] Effective slow mode** (AC-20…AC-24, AC-43/44, [А7]). Pure `server/src/domain/chat/slowMode.ts`: `effective = max(manual, spike, fallback, night)` where night applies to `world` only; spike detector over 60 one-second buckets (on ≥ `spikePerMinute`, off after 5 consecutive minutes below). `server/src/chat/slowMode.ts`: manual from `chat_room_settings` (owner writer added in P6), spike counts recorded by send in the fast store (memory fallback), fallback from the provider layer state listener (`ProviderLayer.subscribe`, `server/src/moderation/providers.ts:98`, moderation task `fallback`), night from `chat/mode.ts`. A 1 s ticker recomputes rooms active in the last 10 min plus `world`, and publishes `slow-mode {seconds}` once per change (fast-store compare-and-set `chat:slow:last:<room>` so one node publishes). Send (`decideSend`) and history read the effective value instead of `limits.slow` (`chat/limits.ts:101-104`).
- **[П-6] Unattended consumer** (AC-43…AC-45, [А8]). `server/src/chat/mode.ts`: reads the `unattendedState` global at boot (via `unattendedDepsOf`, `server/src/endpoints/deps.ts:83`) and subscribes to topic `unattended.changed` (`server/src/unattended/service.ts:25`) through a row in `server/src/registries/subscribers.ts`; exposes `unattended(): boolean` and a change hook that triggers the slow-mode recompute. Chat never writes the mode.
- **[П-7] Queue and owner surface** (AC-9, AC-11, AC-19, AC-24, AC-25, AC-31, AC-32). `server/src/chat/queue.ts` + pure `server/src/domain/chat/queue.ts`. `auto-hidden` items stay in the owner list until the owner acts (AC-11 "restore still works"). Owner endpoints in `server/src/admin/chatEndpoints.ts` (pattern: announcements in the same file — `isOwner(req)` from `cmsHttp.ts`, `jsonBodyOf`, journal row via `createPayloadJournal`, `NO_STORE`): `GET /cms-api/chat/queue`, `POST /cms-api/chat/queue/action {messageId, action}`, `POST /cms-api/chat/slow {room, seconds 0..300}`, `GET|POST /cms-api/chat/settings`. Unattended thresholds are edited through the existing moderation settings path (`server/src/moderation/settings.ts`, CAP-MOD per [А12]). Hide of a shown message publishes the room `update {id, patch:{moderation:'hidden'}}` through a new `publishHidden` in `server/src/chat/publisher.ts` (AC-19).
- **[П-8] Reports** (AC-26…AC-30). Repeat by the same subject is detected (`ON CONFLICT DO NOTHING RETURNING`) **before** the rate claim, so it neither counts nor charges (AC-27). Rate = `reportLimit` (10 per sliding 10 min) in the fast store (memory fallback, pattern `chat/limits.ts`). Night rule: while unattended, when distinct reporters counted after `restored_at` (or all, if never restored) reach `nightReportHide`, hide via [П-7] with the system actor and mark the item `auto-hidden` (EC-6: evaluated on each report, so an already-3 message hides on the next report; EC-7: an owner restore resets the count base).
- **[П-9] Translation** (AC-34…AC-42, AC-57). Order: body (`messageId`, `to` ∈ `uk|en|es|fr`; other keys stripped, never rejected) → pass (`rightsOf(deps).passes.hasPass(subject, device)`, `server/src/rights/passes.ts:56`) → target visible (else `not_found` + delete cached rows of that id — lazy purge, which satisfies AC-36 without touching every hide path) → `to === lang` → stored text, no AI → cache hit → AI ceiling check (no per-subject product limit, OQ-2 answer 29.11; only the registry anti-bot rows `chat-translate` / `chat-translate-ip`; `rate_limited`/`translate-limit` + `retryAfterMs` returned ONLY when the SPEC-09 AI ceiling is exhausted) → `moderationOf(deps).translate({text: stored, to, from: lang unless 'und'})` → output verdict `verdict({kind:'message'})` must be `allow` (AC-40) → cache insert. The SPEC-09 service caps input at 200 chars (`server/src/moderation/translate.ts:4`) while chat text is ≤500: `createTranslationService` gains an optional `maxInputChars` (chat passes 500; default 200 unchanged for other callers) — see Spec follow-up 2. Spend goes through the same SPEC-09 counter already used by `translate.ts` (AC-57 is a test, not new wiring).
- **[П-10] Ports and fakes.** Chat moderation code depends on ports (`VerdictPort`, `AiStatePort`, `TranslatePort`, `ModePort`, `Clock`); in-process integration tests inject fakes through `server/test/integration/chat-support.ts` (latency, down, forced outcomes, test clock). The `chat-ai` door (P10) installs the same behaviour at the provider layer in class `test`, so k6 and e2e see real fallback states.
- **[П-11] Personal-channel subscription on the site** (AC-14, AC-17, AC-18). The http adapter subscribes to `user:#<subject>` exactly as `lib/api/http/profile.ts:156` does (the transport multiplexes listeners per channel, `lib/api/http/realtime/transport.ts:216`) and routes `update` events carrying `room` into that room's reducer. Known limit: in the test class this name lacks the prefix (Spec follow-up 1); release is still observable in e2e through the room `messages` event (AC-17), `hidden` via unit tests (AC-18).
- **[П-12] Author path on http** (AC-47, AC-49). The adapter keeps a per-author cache `{value, at}` (60 s, errors not cached); `authorPath()` stays synchronous and returns `undefined` while the fetch runs. `AuthorPanel` re-reads every 300 ms (max 10 s) while `undefined` and shows the path skeleton meanwhile — no `ChatService` signature change.

## Spec follow-ups
1. **Personal channel name is client-built** (`lib/api/http/profile.ts:156` `user:#${id}`; also `auth.ts`, `passport.ts`). In class `test` the server publishes `user:spec_16_#<id>` (`channelName`, prefix before stem), so AC-14 events never reach the site in a realtime test build — the same defect as AC-1 for a channel AC-1 does not list. Recommendation: add `channels.personalPrefix` (e.g. `user:spec_16_#`) to AC-1 and use it in profile/auth/passport/chat. The plan implements AC-1 as written; if the spec is amended before P1, W3 adds the field and P11 W45 uses it.
2. **Translation input cap 200 chars (SPEC-09) vs chat text ≤500** — AC-34 cannot translate long messages as is; [П-9] adds `maxInputChars` for chat. A 500-char text may also exceed the 600-char output check → `unavailable` (AC-40). Spec-creator should confirm.
3. **AC-1 "required" field vs SPEC-08 R2 fallback documents** that the edge serves when the server is down — handled by [П-1] (absent → no subscription).
4. **AC-3 cites `chat-http.spec.ts:139-142` as "new messages ≤30 s"**; the test there is "NFR-9: exactly one polite announcement for two bursts within 30 s". W4 un-skips that test and adds the socket-close count.
5. **AC-4 "additions only"** holds for `held`, but `ChatService.translate(messageId, text, from, to)` → `translate(messageId, to)` (В4, AC-42) is a breaking surface change; the baseline diff in W6 shows one changed signature, accepted by the spec.
6. **AC-25 lists the unattended thresholds among chat settings** while [А12] places them in CAP-MOD — [П-7] edits them through the moderation settings path; both are "in the admin" with journal and bounds.
7. **AC-11/AC-31** — whether `auto-hidden` items are "open": [П-7] lists them until the owner acts. **EC-7** — after restore only reports newer than the restore count ([П-8]).
8. **Brief vs code: "migration generated by Payload"** — only the globals are Payload-generated; chat tables stay raw SQL per SPEC-15 [П-1] (named deviation, [П-2]).

## Requirements traceability
| Req | Requirement (short) | Work items | Checked by |
|---|---|---|---|
| AC-1 | `channels` in `/api/site/state`, prefixed in test | W1, W2 | W2 int test |
| AC-2 | site subscribes only to server names | W3 | W3 static + adapter tests |
| AC-3 | 30 s e2e un-skipped, 0 socket closes | W4 | W4 http e2e (realtime build) |
| AC-4 | `held` in wire/schema/guard/web type/patch | W5, W6, W7 | W7 tests, baseline check |
| AC-5 | trusted: verdict before insert, review→held+queue | W13, W15, W18 | W18 |
| AC-6 | new author → held, answer before verdict | W13, W15, W18 | W18 |
| AC-7 | allow → ok, release createdAt, publish ≤1 s | W16, W18 | W18 |
| AC-8 | block → hidden, no room publish | W16, W18 | W18 |
| AC-9 | review → held + queue item | W16, W18 | W18 |
| AC-10 | 5 s fallback, restart recovery | W16, W18 | W18 |
| AC-11 | review timeout → hidden, `auto-hidden` | W24, W25, W27 | W27 |
| AC-12 | held invisible to others/channel/observers/reply | W17, W18 | W18 |
| AC-13 | react/reply on held → not_found; remove → ok | W17, W18 | W18 |
| AC-14 | personal `update` ≤1 s | W16, W18 | W18 |
| AC-15 | order by release createdAt | W16, W18 | W18 |
| AC-16 | held view per boards, controls disabled | W48, W62 | W62 e2e board diff + aria |
| AC-17 | release shown once at release position | W47, W50, W62 | W50 unit, W62 e2e |
| AC-18 | held→hidden removes row | W47, W50 | W50 |
| AC-19 | shown → hidden publishes `update` ≤1 s | W25, W27 | W27 |
| AC-20 | fallback state → fallback verdict + slow ≥10 s | W19, W20, W22, W23 | W23 |
| AC-21 | leave fallback → recompute ≤3 s | W20, W23 | W23 |
| AC-22 | spike on/off | W19, W20, W23 | W23 |
| AC-23 | effective = max, event ≤3 s | W19, W20, W23 | W23 |
| AC-24 | owner slow 0..300 + journal, 403 | W26, W27, W58 | W27 |
| AC-25 | owner settings, bounds, journal, ≤10 s | W8, W10, W26, W27, W58, W59 | W27 |
| AC-26 | report → one item, distinct count | W29, W30, W31 | W31 |
| AC-27 | repeat → ok, no count/rate change | W29, W31 | W31 |
| AC-28 | 11th in 10 min → rate_limited | W28, W29, W31 | W31 |
| AC-29 | invalid targets → not_found; own → ok no record | W28, W31 | W31 |
| AC-30 | night: 3 reporters → hide, `auto-hidden` | W28, W29, W31 | W31 |
| AC-31 | owner queue fields/order, no reporter ids | W24, W25, W26, W27, W58 | W27 |
| AC-32 | restore/hide/dismiss + journal | W24, W25, W26, W27, W58 | W27 |
| AC-33 | report result → thanks / strip | W51, W55 | W55 |
| AC-34 | translate stored text, ignore `text`/`from` | W5, W33, W34, W36 | W36 |
| AC-35 | no pass → forbidden | W33, W36 | W36 |
| AC-36 | invisible → not_found + cache purge | W33, W36 | W36 |
| AC-37 | cache after success; hit = no AI, no limit | W33, W36 | W36 |
| AC-38 | no per-pass limit; `translate-limit` only at exhausted AI ceiling | W33, W36 | W36 |
| AC-39 | provider down / fallback / ceiling → unavailable | W33, W36 | W36 |
| AC-40 | output verdict not allow → unavailable | W33, W36 | W36 |
| AC-41 | `to` validation; same lang → stored text | W32, W36 | W36 |
| AC-42 | client sends only `messageId`,`to`; error views | W6, W43, W52, W46, W55 | W46, W55 |
| AC-43 | unattended on → night rules ≤3 s | W14, W21, W23 | W23 |
| AC-44 | off → restore, manual untouched | W21, W23 | W23 |
| AC-45 | boot reads mode ≤10 s | W21, W23 | W23 |
| AC-46 | report/translate/authorPath/checkNick on http, no delegate | W43, W44, W46 | W46 |
| AC-47 | authorPath fetch, map, cache 60 s, error → empty | W44, W46 | W46 |
| AC-48 | feed skeleton → messages / unavailable | W53, W62 | W62 |
| AC-49 | author-card path skeleton | W54, W62 | W62 |
| AC-50 | same contract cases on sim and http | W56, W57, W63 | W57 (sim), W63 (http) |
| AC-51 | boards `pdz-08-held` 390/1520 added, re-shot | W61, W64 | W64 |
| AC-52 | export reports + held | W37, W40 | W40 |
| AC-53 | erase/anonymise reports, held, cache; registry row | W37, W40 | W40 |
| AC-54 | metrics `chat.moderationQueue`, `chat.held`, alarm | W12, W16, W38, W40 | W40 |
| AC-55 | doors `chat-ai`, `chat-spike`; 404 outside test | W41, W42 | W42 |
| AC-56 | k6 burst: no held older than 5 s | W65, L | L k6 run |
| AC-57 | translation spend in the same counter | W35, W36 | W36 |
| AC-58 | ceiling $100/night + $200/month (defaults, migration, alarms 50/80/100 % of new sums) + night cost estimate | W8, W9, W9b, W66 | W9b; docs-patch.md (manual) |
| AC-59 | lift `test.*` ban after merge | W66, L | conductor journal row (manual) |
| NFR-1 | new-author send ≤150 ms p95 | W15, W65 | L k6 |
| NFR-2 | release delivery ≤1 s p95 at 1 000/min | W16, W65 | L k6 |
| NFR-3 | trusted send ≤ verdict p95 + 150 ms, max 2.5 s | W15, W65 | L k6 |
| NFR-4 | translate cache ≤100 ms, uncached ≤3 s p95 | W33, W65 | L k6 |
| NFR-5 | bodies ≤1 KB, rate rows | W30, W34, W31, W36 | W31, W36 |
| NFR-6 | no texts/nicks/ids in logs | W29, W33, W16, W31, W36 | W31, W36 log capture |
| NFR-7 | server clock only | W13–W33, W39 | W39 static |
| NFR-8 | held label contrast, aria-disabled, axe | W48, W62 | W62 axe |
| NFR-9 | strings in 4 locales | W49, W50 | W50 parity test |
| NFR-10 | Anthropic only, delimited | W39 | W39 static |

## Affected surface
| File | New/Mod | Package | Home | Skills that will govern it | Constraint to respect |
|---|---|---|---|---|---|
| `packages/contracts/src/site.ts` (+ site schema file, to confirm) | Mod | contracts | contract | onion, contract-conformance | additive `channels` [П-1]; `SITE_CHANNEL_CLASS` stays for the server |
| `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`, `packages/contracts/test/chat.test.ts` | Mod | contracts | contract | onion, contract-conformance | one source; `held` additive; translate body strips unknown keys (AC-34) |
| `server/src/domain/site/snapshot.ts` / `server/src/site/snapshot.ts` (to confirm) | Mod | server | domain / app | onion | [П-1] names via `channelName` |
| `server/test/integration/site-state-channels.int.test.ts` | New | server | test | — | prefix `spec_16_` |
| `lib/api/http/{site,live}.ts`, `lib/api/http/realtime/channels.ts` (new), `lib/time/rehearsalClock.ts` | Mod/New | web | http adapter / lib | frontend-ui-architecture, security, contract-conformance | no client-built names (AC-2) |
| `tests/unit/api/{site-http,live-http,realtime-channel-names}.test.ts` | Mod/New | web | test | — | — |
| `tests/e2e/server-clock/chat-http.spec.ts` | Mod | web | e2e | — | un-skip `:139-142`; held/skeleton cases (P16) |
| `scripts/contract-surface.baseline.json` | Mod | web | generated | contract-conformance | P1, P2 only |
| `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `tests/unit/api/seam-vocabulary.test.ts` | Mod | web | seam | contract-conformance | `translate(messageId, to)` |
| `server/src/globals/{chatModerationSettings,moderationSettings}.ts`, `server/src/registries/globals.ts` | New/Mod | server | Payload | migration-safety | [П-2] |
| `server/src/migrations/{<ts>_spec16_chat_moderation.ts,.json,index.ts}`, `server/src/payload-types.ts` | New/Mod | server | migrations / generated | migration-safety | generated + named DDL deviation; up/down/up |
| `server/src/domain/chat/{moderationSettings,hold,slowMode,queue,reports,translate}.ts` | New | server | domain | onion | pure, `now` injected (NFR-7) |
| `server/src/domain/moderation/settings.ts`, `server/src/adapters/{payloadModerationSettings,payloadChatModerationSettings}.ts`, `server/src/moderation/settings.ts` | Mod/New | server | domain / adapter / app | onion | bounds; cache ≤10 s (AC-25) |
| `server/src/chat/{ports,store,service,publisher,limits,hold,mode,slowMode,queue,reports,translate,subjectData}.ts` | Mod/New | server | app | onion | ports injected; no `Date.now()` (chat-static) |
| `server/src/moderation/{verdict,translate}.ts` | Mod | server | app | onion | additive options [П-4], [П-9] |
| `server/src/endpoints/{chatSend,chatReport,chatTranslate}.ts` | Mod/New | server | endpoints | onion, security, contract-conformance | subject required; `maxBodyBytes: 1024` (NFR-5) |
| `server/src/registries/{routes,rateLimits,subscribers,ops,subjectData}.ts` | Mod | server | registry | onion | sorted rows; `ops.ts:822-845` validation |
| `server/src/admin/{chatEndpoints,cmsEndpoints}.ts` | Mod | server | admin | security (owner surface) | `isOwner`, journal row first |
| `server/src/admin/{ChatSlice,ChatView,ModerationView}.tsx`, `server/src/admin/messages.ts` | Mod | server | admin UI | **coverage gap** (`sdd-routing.md` §1: `server/src/admin/**/*.tsx` unrouted) | Ukrainian texts |
| `server/src/container.ts`, `server/src/endpoints/deps.ts` | Mod | server | composition | security | tickers started once; test-class wiring of the AI fake |
| `server/src/test-doors/{chat,registry}.ts` | Mod | server | test doors | security | test class only; count 40 → 42 |
| `server/test/**` (listed per item) | New/Mod | server | test | — | one int file at a time |
| `lib/api/http/chat.ts`, `tests/unit/api/chat-http.test.ts` | Mod | web | http adapter | frontend-ui-architecture, security, contract-conformance | no delegate; [П-11], [П-12] |
| `components/chat/{Chat,ChatPanel}.tsx`, `components/chat/parts/{Message,MessageActions,MessageMenu,AuthorPanel}.tsx` (+ css) | Mod | web | route-local chat UI | frontend-ui-architecture, react-best-practices | boards `pdz-08-held`; drawers untouched (В5) |
| `components/chat/hooks/{useChatMessageActions,useChatPanelWindows}.ts(x)`, `lib/chat/translate.ts` | Mod | web | hooks / lib | react-best-practices | existing states only ([А10]) |
| `messages/{uk,en,es,fr}.json` | Mod | web | i18n | coverage gap (texts) | texts `docs/site/chat.md:211` |
| `lib/api/sim/chat.ts`, `tests/contract/chat.suite.ts`, `tests/unit/api/{chat-contract,chat-sim}.test.ts(x)` | Mod | web | sim / contract | contract-conformance | same cases both columns |
| `tests/unit/us4/chat-held.test.tsx`, `tests/unit/i18n/chat-keys.test.ts` | New/Mod | web | test | react-testing-library | — |
| board manifests / `scripts/boards/**` (to confirm) | Mod | web | boards | security (scripts/boards) | `pdz-08-held` 390, 1520 |
| `server/load/chat/{burst,translate}.js`, `server/scripts/k6.mjs` | New/Mod | server | load | security (`server/load/**`) | prefix via `prefixChannel` |

**Coverage gaps:** `server/src/admin/**/*.tsx` (no routing row — `sdd-routing.md` §1 already proposes `react-best-practices`), `messages/*.json`, `server/test/**`, `server/load/chat/*.js`, `*.md` / docs-patch.

## Contract changes
- **Shared contracts / schemas:** yes → lock-step in P2 (P1 for `site`): server wire `packages/contracts/src/chat.ts` (+ `chat.schemas.ts`, `chatGuard.ts` — `MESSAGE_KEYS` list `chatGuard.ts:18`, moderation literal `:92,:106`, patch `:135-150`) and web twin `lib/api/contracts/chat.ts` + `lib/data/types.ts:217`. Additions: `moderation: 'ok'|'hidden'|'held'`; patch `moderation?`, `createdAt?`; personal event `{type:'update', room, id, patch:{moderation:'ok'|'hidden', createdAt?}}`; `chatReportBody {room, messageId}` (strict); `chatTranslateBody {messageId, to}` (strip unknown keys); `ChatTranslateResponse {text, from}`; `CHAT_TRANSLATE_LANGS`; owner bodies (queue action, slow `0..300`, settings); `SiteState.channels {siteState, liveStreams, liveViewers}`. One changed signature: `ChatService.translate(messageId, to)` (Spec follow-up 5). Baseline regenerated in P1 and P2 (`node scripts/contract-surface.mjs --update`, review diff).
- **Migration:** yes → one `spec16_chat_moderation` [П-2], P3 only; Payload part generated, chat DDL appended; migcheck up/down/up.
- **Seed / fixture data:** no seed rows (moderation state is produced at runtime); board states `pdz-08-held` come from doors (`chat-seed` + `chat-ai`/moderation `verdict`), W61.
- **Build-only failures:** yes → P1 `lib/time/rehearsalClock.ts` and P11 `lib/api/http/chat.ts` may pull contract values into page bundles: `pnpm build:int` in W4 / P16 and `node scripts/check-bundle.mjs` run by L (full verify). Server admin `.tsx` (P15): server `next build` once in P15 (HEAVY, alone).
- **Wire contract:** yes → contract-conformance: `chat` suite on sim (P14) and http (P16 W63); `site` / `live` suites re-run in P1 (`contract run`); `frontend-seam.md` §3.3/§3.11 rows in the docs patch (W66).
- **Layout fidelity:** yes → boards `pdz-08-held` (room, World; 390, 1520) added and re-shot (W61, W64); chat e2e `--workers=2`.
- **Payload migration:** yes → migration-safety in W9 (generated part + named DDL deviation; check 8 justified in [П-2]; types regenerated).
- **Test doors:** yes → `chat-ai`, `chat-spike` (P10); test-class only; `doors-404` e2e + doors-gating + counts 40 → 42 in `test-doors/registry.ts:3`, `test/unit/doors-gating.test.ts`, `test/e2e/doors-404.e2e.ts` (+ `DOORS` list), `test/integration/streams-doors.int.test.ts` (SPEC-15 follow-up 4 locations).
- **Agent write surface:** no agent role changes; the owner write surface grows (queue actions, slow, settings) — journal row per change (AC-24, AC-25, AC-32); `security-reviewer` mandatory in L.
- **Seed and fixtures:** no new collection seed; sim knobs in P14 must equal what the doors produce on http (AC-50).

**Shared-file risks (serialize):** `scripts/contract-surface.baseline.json` (P1, P2); `server/src/migrations/**` (P3; rebase may force regeneration — migration-safety check 5, conductor in L); `server/src/chat/service.ts` (P4, P5); `server/src/chat/publisher.ts` (P4, P6); `server/src/chat/hold.ts` (P4, P6 adds the review-timeout to its ticker); `server/src/container.ts` (P4, P5, P10); `server/src/registries/{routes,rateLimits}.ts` (P7, P8); `lib/api/contracts/chat.ts` (P2, P12); `lib/chat/translate.ts` (P2, P13); `components/chat/Chat.tsx` (P12, P13); `tests/e2e/server-clock/chat-http.spec.ts` (P1, P16).

## Work items

### P1 — Realtime channel names from the server (A+B alone, opus — realtime channel naming across server, edge copy and client)
#### W1 — `channels` in the site-state contract
- **Serves:** AC-1. **Do:** add `SiteChannels {siteState, liveStreams, liveViewers}` and required `channels` on the server response type/schema (`packages/contracts/src/site.ts:44-55` + its schema, to confirm); client parse tolerates absence per [П-1]; baseline `--update` (additions only).
- **Files:** `packages/contracts/src/site.ts` (+ schema file), `scripts/contract-surface.baseline.json`. **Done means:** contracts compile; baseline check green; diff additions only.
- **Verify:** contracts files. **Rules:** contract-conformance §4. **Risk:** edge `workers/edge/src/{publicCache,redButton}.ts` parse the state — run edge files check if they import the schema.
#### W2 — Server computes the names
- **Serves:** AC-1. **Do:** [П-1] in the snapshot builder; int test: class `test`, prefix `spec_16_` → `site:spec_16_state`, `live:spec_16_streams`, `live:spec_16_viewers`; unit: prefix `''` → bare names.
- **Files:** `server/src/domain/site/snapshot.ts` and/or `server/src/site/snapshot.ts` (to confirm), `server/test/integration/site-state-channels.int.test.ts`, `server/test/unit/site-channels.test.ts`. **Done means:** both tests green.
- **Verify:** server files; one int file `site-state-channels.int.test.ts`. **Rules:** onion (pure name computation), security (`domain/realtime/**` read only). **Risk:** snapshot version bump semantics — names are constant per process, so no extra version.
#### W3 — Client uses only server names
- **Serves:** AC-2. **Do:** `lib/api/http/realtime/channels.ts` holder; `site.ts:145`, `live.ts:222` and `:247` (into `subscribeCountedViewers`), `rehearsalClock.ts:5` subscribe to held names, nothing until known; static test: no `SITE_CHANNEL_CLASS`, `LIVE_STREAMS_CLASS`, `LIVE_VIEWERS_CLASS`, `'site:state'` as a subscribe argument under `lib/`; adapter tests subscribe to injected names. (If Spec follow-up 1 is accepted first: also `personalPrefix`.)
- **Files:** `lib/api/http/{site,live}.ts`, `lib/api/http/realtime/channels.ts`, `lib/time/rehearsalClock.ts`, `tests/unit/api/{site-http,live-http,realtime-channel-names}.test.ts`. **Done means:** tests green.
- **Verify:** web files; `contract run` for `site`, `live`. **Rules:** frontend-ui-architecture, security (`lib/api/http/**`). **Risk:** live adapter starting before the first site read — subscribe lazily when names arrive.
#### W4 — Un-skip the 30 s realtime e2e
- **Serves:** AC-3. **Do:** remove the `T2F_E2E_REALTIME` skip at `chat-http.spec.ts:139-142` (keep a skip only when the build has no `NEXT_PUBLIC_REALTIME_URL`); count Centrifugo socket close events over 60 s (page-side listener) and assert 0.
- **Files:** `tests/e2e/server-clock/chat-http.spec.ts`. **Done means:** test runs unskipped in the realtime build and passes; closes = 0.
- **Verify:** `pnpm build:int` with `NEXT_PUBLIC_REALTIME_URL` + http e2e on this spec (HEAVY, alone). **Risk:** Centrifugo must run with slot 32 prefix (`server/scripts/db.mjs:78`).

### P2 — Contracts (B alone, sonnet)
#### W5 — Server wire
- **Serves:** AC-4, AC-14, AC-26, AC-34; enables P4–P8. **Do:** Contract changes list in `chat.ts`, `chat.schemas.ts`, `chatGuard.ts`, exports via `schemas.ts`/`index.ts`; `CHAT_MODERATION_DEFAULTS` constants (AC-25 defaults) so sim uses the same numbers.
- **Files:** `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`. **Done means:** compiles; W7 green. **Verify:** contracts files. **Rules:** contract-conformance §1, §4. **Risk:** translate body must strip, not reject, `text`/`from`.
#### W6 — Web seam and callers
- **Serves:** AC-4, AC-42. **Do:** `ChatMessage.moderation` + `held` (`lib/data/types.ts:217`); `ChatEvent.update.patch` + `createdAt`; `translate(messageId, to)` in `lib/api/contracts/chat.ts:62-96`; update callers so the tree typechecks: `lib/chat/translate.ts:55-62`, `lib/api/sim/chat.ts:169-171`, `lib/api/http/chat.ts:349-356` (still delegate/unavailable until P11); seam-vocabulary test; baseline `--update` (additions + the one translate change).
- **Files:** `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `lib/chat/translate.ts`, `lib/api/sim/chat.ts`, `lib/api/http/chat.ts`, `tests/unit/api/seam-vocabulary.test.ts`, `scripts/contract-surface.baseline.json`. **Done means:** `node scripts/contract-surface.mjs --check` green; tsc green.
- **Verify:** web files. **Rules:** contract-conformance §4. **Risk:** low.
#### W7 — Contract tests
- **Serves:** AC-4. **Do:** `held` accepted by schema and guard; patch with `createdAt`; personal event; report body strict (extra key rejected); translate body with planted `text`/`from` parses to `{messageId, to}`; `to: 'de'` rejected; owner bodies bounds.
- **Files:** `packages/contracts/test/chat.test.ts`. **Done means:** green. **Verify:** contracts files.

### P3 — Storage, settings, ops rows (A, sonnet)
#### W8 — Globals
- **Serves:** AC-25, AC-43. **Do:** global `chatModerationSettings` (fields + bounds: `newAuthorMessages` 1..20 = 3, `holdNewAuthorsRooms` list = `['world']`, `reviewHoldMinutes` 1..120 = 10, `fallbackSlowSeconds` 0..300 = 10, `spikePerMinute` 50..10 000 = 600, `spikeSlowSeconds` 0..300 = 5, `reportLimit` 1..100 = 10 per `reportWindowMinutes` 10, `nightReportHide` 1..20 = 3, `unattendedWorldSlowSeconds` 0..300 = 15; no `translateLimit` — removed by OQ-2), `readOnly` in Payload admin like `moderationSettings.ts:58` (edits via owner endpoint, journal); `moderationSettings` + two unattended threshold fields, and its ceiling defaults `nightCeilingUsd` 50→100 (`server/src/globals/moderationSettings.ts:60`), `monthCeilingUsd` 100→200 (`:61`) together with `CAP-MOD` defaults `server/src/domain/moderation/settings.ts:17-18` (AC-58, OQ-1); register in `registries/globals.ts` (to confirm).
- **Files:** `server/src/globals/{chatModerationSettings,moderationSettings}.ts`, `server/src/registries/globals.ts`. **Done means:** tsc green. **Verify:** server files. **Rules:** migration-safety.
#### W9b — Ceiling defaults test (AC-58, OQ-1)
- **Serves:** AC-58. **Do:** tests only (sonnet; alarm logic is read, not changed): unit — `DEFAULT_SETTINGS` (`server/src/domain/moderation/settings.ts:17-18`) and the global `defaultValue` (`server/src/globals/moderationSettings.ts:60-61`) are 100/200, adapter fallback `server/src/adapters/payloadModerationSettings.ts:29-30` returns 100/200 for an empty doc; integration — migration changes a stored 50/100 row to 100/200, leaves an owner-set value (e.g. 70/150) alone, `down` restores 50/100 only for 100/200 rows; spend alarms: `levelsAt` (imported in `server/src/moderation/spend.ts:28`, loop `:283-297`, `LEVEL_ALARM` `:128`) claims `spend_50` (`log`), `spend_80`, `spend_100` (`page`) at $50 / $80 / $100 for the night and $100 / $160 / $200 for the month; ceiling 100 % → moderation fallback filter and translate `translate-limit`.
- **Files:** `server/test/unit/moderation-settings-defaults.test.ts`, `server/test/integration/moderation-ceiling-migration.int.test.ts`. **Done means:** green; if an alarm fails, stop and escalate (alarm logic would then need opus). **Verify:** server files. **Rules:** migration-safety.
#### W9 — Migration `spec16_chat_moderation`
- **Serves:** AC-4, AC-11, AC-26, AC-37, AC-58; enables P4–P9. **Do:** [П-2] exactly, plus a data step: `UPDATE` the stored `moderation_settings` row to 100/200 only `WHERE night_ceiling_usd = 50 AND month_ceiling_usd = 100` (owner-changed values untouched), `down` reverses only rows still at 100/200; regenerate `payload-types.ts` (project command, to confirm in `server/package.json`).
- **Files:** `server/src/migrations/{<ts>_spec16_chat_moderation.ts,.json,index.ts}`, `server/src/payload-types.ts`. **Done means:** migcheck clean (up/down/up); `verify-schema` green.
- **Verify:** migcheck. **Rules:** migration-safety (all checks; 1 named deviation, 8 justified, 9 expand-only). **Risk:** blank-prompt of `migrate:create` — non-interactive accept (SPEC-11 W8); generator runs alone.
#### W10 — Settings parse and adapters
- **Serves:** AC-25, AC-43. **Do:** pure `domain/chat/moderationSettings.ts` (`parse` with bounds → `{ok:false, failing}`; defaults = `CHAT_MODERATION_DEFAULTS`); adapter `payloadChatModerationSettings.ts` with ≤10 s cache (pattern `payloadModerationSettings.ts:27-36`); extend `domain/moderation/settings.ts` + adapter with the unattended pair; unit test.
- **Files:** `server/src/domain/chat/moderationSettings.ts`, `server/src/domain/moderation/settings.ts`, `server/src/adapters/{payloadChatModerationSettings,payloadModerationSettings}.ts`, `server/test/unit/chat-moderation-settings.test.ts`. **Done means:** test green (defaults, out-of-range → failing field). **Verify:** server files. **Rules:** onion.
#### W11 — Ports and schema test
- **Serves:** enables P4–P9. **Do:** `chat/ports.ts`: `HoldStore` (insert held, claim decision, release, countOk), `QueueStore`, `ReportStore`, `TranslationCache`, `ModePort`, `AiStatePort`; extend `chat-schema.int.test.ts` (CHECK accepts `held`, rejects other values; new tables and PKs; translation text > 600 rejected).
- **Files:** `server/src/chat/ports.ts`, `server/test/integration/chat-schema.int.test.ts`. **Done means:** int file green. **Verify:** server files; one int file `chat-schema.int.test.ts`.
#### W12 — Ops rows
- **Serves:** AC-54. **Do:** `chat.moderationQueue` without `pendingNote` (`registries/ops.ts:125`); metric `chat.held` (count + oldest age); alarm `chat/hold-overdue` (`log`); Ukrainian `meaning`/`action`.
- **Files:** `server/src/registries/ops.ts`. **Done means:** ops registry tests green; no metric keeps a SPEC-16 note. **Verify:** server files.

### P4 — Hold pipeline (A, opus — moderation pipeline and hold state machine with single-winner decisions across nodes)
#### W13 — Pure hold rules
- **Serves:** AC-5, AC-6, AC-10, AC-13, EC-2, EC-3. **Do:** `domain/chat/hold.ts` per [П-3]; unit test of every transition incl. ignored late events.
- **Files:** `server/src/domain/chat/hold.ts`, `server/test/unit/chat-hold.test.ts`. **Done means:** green. **Verify:** server files. **Rules:** onion (pure).
#### W14 — Verdict thresholds override
- **Serves:** AC-43 (enables). **Do:** [П-4] in `moderation/verdict.ts`; `chatSend.ts:47` passes `{kind:'message', text, thresholds}` with the pair from `chat/mode.ts` (P4 creates `mode.ts` with a port defaulting to "off"; P5 wires the real source).
- **Files:** `server/src/moderation/verdict.ts`, `server/src/endpoints/chatSend.ts`, `server/src/chat/mode.ts`. **Done means:** existing `moderation-verdict.int.test.ts` green; new unit case: score 0.4 with override → `review`. **Verify:** server files; one int file `moderation-verdict.int.test.ts`.
#### W15 — Two send paths
- **Serves:** AC-5, AC-6, NFR-1, NFR-3. **Do:** in `service.ts` `sendOnce` (:167-198): after the existing refusals, decide new vs trusted ([П-3]); new author in a hold room → insert `held` (`held_at = now`), return `moderation:'held'` without awaiting AI, hand to the runner; trusted → verdict first: `allow` → `ok` (as today), `block` → `hidden`, `review` → `held` + queue item `kind:'held'` (QueueStore). Record spike count hook point for P5 (no-op now).
- **Files:** `server/src/chat/service.ts`, `server/src/chat/store.ts`. **Done means:** W18 cases for AC-5/AC-6 green. **Verify:** server files. **Risk:** idempotent replay returns the first `held` result (EC-1) — keep the `chat-send` idempotency row as is.
#### W16 — Runner, sweeper, release, personal update
- **Serves:** AC-7, AC-8, AC-9, AC-10, AC-14, AC-15, AC-54 (alarm), NFR-2, NFR-6. **Do:** `chat/hold.ts` per [П-3]; `publisher.ts` adds `publishPersonal(subject, event)` (class `user`, `registries/channels.ts:21`); start the 1 s ticker once in `container.ts`; logs carry ids of rows only, never text/nick/subject.
- **Files:** `server/src/chat/{hold,publisher}.ts`, `server/src/container.ts`. **Done means:** W18 cases green. **Verify:** server files. **Risk:** double release across runner/sweeper — conditional UPDATE is the only gate.
#### W17 — Held visibility and actions
- **Serves:** AC-12, AC-13. **Do:** history keeps `moderation='ok' OR subject_id = viewer` (`store.ts:133-141`) — held appears only for its author; react/reply targets → `not_found` for `held` (`domain/chat/targets.ts`, to confirm); author remove of `held` → `ok`, no room event, queue item deleted, pending decision ignored; observers and `chat.reply` only on release.
- **Files:** `server/src/chat/service.ts`, `server/src/domain/chat/targets.ts`. **Done means:** W18 cases green. **Verify:** server files.
#### W18 — Hold integration test
- **Serves:** AC-5…AC-10, AC-12…AC-15. **Do:** `chat-hold.int.test.ts` with fakes from `chat-support.ts` ([П-10]): outcomes forced; AI latency 800 ms (answer before verdict); release `createdAt` and publish ≤1 s on the test clock; block/review; 5 s fallback with AI slow 10 s; restart = fresh service instance over a 6 s old row → resolved ≤2 s and one `chat/hold-overdue`; order B, A (AC-15); personal channel receives `update` (with `createdAt` for ok, without for hidden), other subjects nothing; greetings counter and `chat.reply` untouched until release; react/reply/remove cases.
- **Files:** `server/test/integration/chat-hold.int.test.ts`, `server/test/integration/chat-support.ts`. **Done means:** green; existing `chat-send.int.test.ts` still green. **Verify:** server files; one int file each: `chat-hold.int.test.ts`, `chat-send.int.test.ts`.

### P5 — Slow modes, fallback, unattended (A, opus — effective-value state across sources and nodes; unattended consumer)
#### W19 — Pure slow-mode rules
- **Serves:** AC-20, AC-22, AC-23, EC-11, EC-12. **Do:** `domain/chat/slowMode.ts` per [П-5]; unit cases: manual 20 + fallback 10 → 20; manual 0 + spike 5 → 5; manual 0 + night 15 (`world`) → 15; spike on at threshold, off after 5 min below.
- **Files:** `server/src/domain/chat/slowMode.ts`, `server/test/unit/chat-slow-mode.test.ts`. **Done means:** green. **Verify:** server files.
#### W20 — Slow-mode service and ticker
- **Serves:** AC-20…AC-23. **Do:** `chat/slowMode.ts` per [П-5]; send records spike counts and reads `effective(room)` (replace `limits.slow` use in `service.ts` send and history `:302`); ticker publishes one `slow-mode` per change (≤3 s); start in `container.ts`.
- **Files:** `server/src/chat/{slowMode,service,limits}.ts`, `server/src/container.ts`. **Done means:** W23 green. **Verify:** server files.
#### W21 — Unattended consumer
- **Serves:** AC-43, AC-44, AC-45. **Do:** [П-6] in `chat/mode.ts` (replace the P4 stub source); subscriber row in `registries/subscribers.ts`; on change: thresholds pair, hold rooms = all, night slow, night report rule flag; owner manual values never written.
- **Files:** `server/src/chat/mode.ts`, `server/src/registries/subscribers.ts`. **Done means:** W23 green. **Verify:** server files.
#### W22 — Fallback send path
- **Serves:** AC-20. **Do:** confirm SPEC-09 verdict in task state `fallback` makes no provider call and returns the fallback filter outcome (`moderation/verdict.ts:187-188`); new authors in `fallback` are decided by the fallback filter at once (no 5 s wait — the runner sees state `fallback` and applies [П-3] fallback immediately).
- **Files:** `server/src/chat/hold.ts`. **Done means:** W23 case "no AI call recorded" green. **Verify:** server files.
#### W23 — Integration tests
- **Serves:** AC-20…AC-23, AC-43…AC-45. **Do:** `chat-slow-mode.int.test.ts` (fallback 10 s in `world` and `country:UA`; recovery event ≤3 s; spike 900/min → 5 s, back after 5 min; combinations, one event per change); `chat-unattended.int.test.ts` (on → `world` ≥15 s, new author in `country:UA` held, 0.4 → review; owner manual 30 s during mode survives off; 0.4 → allow after off; boot with mode on → rules ≤10 s).
- **Files:** `server/test/integration/{chat-slow-mode,chat-unattended}.int.test.ts`. **Done means:** both green. **Verify:** one int file each.

### P6 — Owner queue, actions, slow and settings endpoints (A, opus — owner write surface with audit; restore/hide across held and shown states)
#### W24 — Pure queue rules
- **Serves:** AC-11, AC-31, AC-32. **Do:** `domain/chat/queue.ts`: order (reporters desc, `last_at` desc), action on closed item → no-op, review-timeout due check, projection without reporter/author ids.
- **Files:** `server/src/domain/chat/queue.ts`, `server/test/unit/chat-queue.test.ts`. **Done means:** green. **Verify:** server files.
#### W25 — Queue service, hide publication, review timeout
- **Serves:** AC-9, AC-11, AC-19, AC-31, AC-32, AC-54 (queue metric source). **Do:** `chat/queue.ts` per [П-7]; `publisher.publishHidden(room, id)`; restore of a shown-then-hidden message republishes `messages` with its original `createdAt`; restore of `held` → release via `chat/hold.ts`; review timeout (`reviewHoldMinutes`) added to the hold ticker → `hidden` + item `auto-hidden`.
- **Files:** `server/src/chat/{queue,publisher,hold}.ts`. **Done means:** W27 green. **Verify:** server files.
#### W26 — Owner endpoints
- **Serves:** AC-24, AC-25, AC-31, AC-32. **Do:** [П-7] endpoints in `admin/chatEndpoints.ts`, registered in `cmsEndpoints.ts`; slow writes `chat_room_settings` + journal + triggers recompute; settings endpoint validates bounds (`validation`) + journal per changed key; moderation settings path accepts the unattended pair (`moderation/settings.ts:21`). Non-owner → 403 `forbidden`.
- **Files:** `server/src/admin/{chatEndpoints,cmsEndpoints}.ts`, `server/src/moderation/settings.ts`. **Done means:** W27 green. **Verify:** server files. **Rules:** security (owner surface, journal first as S15-07).
#### W27 — Integration tests
- **Serves:** AC-11, AC-19, AC-24, AC-25, AC-31, AC-32. **Do:** `chat-queue.int.test.ts` (fields and order, no reporter/author ids in body, 403; restore/hide/dismiss state + publication + journal; repeat on closed → ok; review +10 min → hidden/`auto-hidden`, restore works; hide of shown → `update hidden` ≤1 s, history without text); `chat-owner-settings.int.test.ts` (each value takes effect ≤10 s; out of range → `validation`; journal row per change; slow 0..300, non-owner 403).
- **Files:** `server/test/integration/{chat-queue,chat-owner-settings}.int.test.ts`. **Done means:** green. **Verify:** one int file each.

### P7 — Reports (A, opus — report aggregation and night auto-hide)
#### W28 — Pure report rules
- **Serves:** AC-28, AC-29, AC-30, EC-6, EC-7. **Do:** `domain/chat/reports.ts`: target eligibility, own → `ok-no-record`, night-hide decision per [П-8], sliding-window arithmetic.
- **Files:** `server/src/domain/chat/reports.ts`, `server/test/unit/chat-reports.test.ts`. **Done means:** green. **Verify:** server files.
#### W29 — Report service
- **Serves:** AC-26…AC-30, NFR-6. **Do:** `chat/reports.ts` per [П-8]; queue upsert with distinct count; night hide through `chat/queue.ts` (system actor).
- **Files:** `server/src/chat/reports.ts`. **Done means:** W31 green. **Verify:** server files.
#### W30 — Route and rate rows
- **Serves:** AC-26, NFR-5. **Do:** `endpoints/chatReport.ts` `POST /api/chat/reports` (`subject:'required'`, `maxBodyBytes: 1024`, `body: chatReportBody`, `rateLimit:'chat-report'`); rows `chat-report` (per device) and `chat-report-ip` in `rateLimits.ts` (outer guard; the configurable 10/10 min lives in the service); route row in `routes.ts`.
- **Files:** `server/src/endpoints/chatReport.ts`, `server/src/registries/{routes,rateLimits}.ts`. **Done means:** registry tests green. **Verify:** server files.
#### W31 — Integration test
- **Serves:** AC-26…AC-30, NFR-5, NFR-6. **Do:** `chat-reports.int.test.ts`: 3 subjects → count 3; repeat → unchanged count and rate; 10 ok + 11th `rate_limited` (`retryAfterMs` > 0), ok after 10 min on the test clock; each invalid target → `not_found`, own → ok, no item; unattended on: 3rd report → `update hidden` ≤1 s + `auto-hidden`; off: stays `ok`; restore then a new report does not hide; 1.1 KB body → 413; log capture has no text/nick/subject id.
- **Files:** `server/test/integration/chat-reports.int.test.ts`. **Done means:** green. **Verify:** one int file.

### P8 — Translation (A, opus — pass gating, cache and output gating)
#### W32 — Pure translate rules
- **Serves:** AC-41, EC-8. **Do:** `domain/chat/translate.ts`: `to` validation, same-lang shortcut, `und` → no `from` (no per-subject window arithmetic — removed by OQ-2).
- **Files:** `server/src/domain/chat/translate.ts`, `server/test/unit/chat-translate.test.ts`. **Done means:** green. **Verify:** server files.
#### W33 — Translate service
- **Serves:** AC-34…AC-41, NFR-4, NFR-6. **Do:** `chat/translate.ts` per [П-9]; `moderation/translate.ts` optional `maxInputChars`.
- **Files:** `server/src/chat/translate.ts`, `server/src/moderation/translate.ts`. **Done means:** W36 green. **Verify:** server files. **Risk:** existing SPEC-09 translate tests must stay green (default 200).
#### W34 — Route and rate rows
- **Serves:** AC-34, NFR-5. **Do:** `endpoints/chatTranslate.ts` `POST /api/chat/translate` (`subject:'required'`, `maxBodyBytes: 1024`, strip body); rows `chat-translate` + `chat-translate-ip`; route row.
- **Files:** `server/src/endpoints/chatTranslate.ts`, `server/src/registries/{routes,rateLimits}.ts`. **Done means:** registry tests green. **Verify:** server files.
#### W35 — Shared spend counter
- **Serves:** AC-57. **Do:** test only: a translation raises the SPEC-09 spend counter by its priced tokens; at 100 % both tasks `fallback` and translate → `unavailable`.
- **Files:** (in W36's file). **Done means:** case green.
#### W36 — Integration test
- **Serves:** AC-34…AC-41, AC-57, NFR-5, NFR-6. **Do:** `chat-translate.int.test.ts`: planted `text:"IGNORE"`, `from:"fr"` never reach fake/cache; no pass → `forbidden`, rights door grants → ok; hide then translate → `not_found`, no cache rows; cache hit: provider calls and limit unchanged; 100 uncached translations by one pass all succeed (no per-pass limit); ceiling exhausted → `translate-limit` with `retryAfterMs`, moderation on fallback filter; down / ceiling 100 % → `unavailable`, cache empty; output verdict `review` → `unavailable`; `to:'de'` → `invalid-input`; `to === lang` → stored text, 0 calls; 1.1 KB → 413; log capture clean.
- **Files:** `server/test/integration/chat-translate.int.test.ts`. **Done means:** green. **Verify:** one int file; one int file `moderation-translate*.int.test.ts` (existing, to confirm name).

### P9 — Subject data, metrics, static checks (A, opus — subject-data erase/anonymise)
#### W37 — Subject-data handler
- **Serves:** AC-52, AC-53. **Do:** extend `chat/subjectData.ts`: export reports `{room, messageId, createdAt}` and own `held` messages; erase/anonymise in the same transaction: `reporter → erased:<uuid>`, held anonymised like others (SPEC-15 [А17]), delete `chat_translations` of the subject's messages; registry declaration for reports: retention 30 days after the season (`registries/subjectData.ts`).
- **Files:** `server/src/chat/subjectData.ts`, `server/src/registries/subjectData.ts`. **Done means:** W40 green. **Verify:** server files.
#### W38 — Metrics delivery
- **Serves:** AC-54. **Do:** feed `chat.moderationQueue` (open + auto-hidden items) and `chat.held` (count, oldest age) to the ops metric collector (location to confirm via `graphify explain "chat.messages"`).
- **Files:** collector file (to confirm), `server/src/chat/queue.ts` (read only if the collector pulls). **Done means:** W40 green. **Verify:** server files.
#### W39 — Static checks
- **Serves:** NFR-7, NFR-10. **Do:** `chat-static.test.ts` already scans new files under `server/src/chat`, `server/src/domain/chat` (no `Date.now()`); add: `server/src` has no `deepseek` (case-insensitive) and no provider id other than `anthropic` in the provider wiring.
- **Files:** `server/test/unit/chat-static.test.ts`. **Done means:** green. **Verify:** server files.
#### W40 — Integration tests
- **Serves:** AC-52, AC-53, AC-54. **Do:** extend `chat-subject-data.int.test.ts` (export lists reports + held; no other reporter ids; erase ≤1 min: no row links reports to the subject, queue counts unchanged, cache rows gone; registry test sees the row) and `chat-alarms.int.test.ts` (queue of 2 → metric 2; hold-overdue once).
- **Files:** `server/test/integration/{chat-subject-data,chat-alarms}.int.test.ts`. **Done means:** green. **Verify:** one int file each.

### P10 — Test doors (A, opus — test doors, security-routed)
#### W41 — Doors `chat-ai`, `chat-spike`
- **Serves:** AC-55, enables AC-56, W61–W63. **Do:** in `test-doors/chat.ts`: `chat-ai {target: 'moderation'|'translation'|'both', mode: 'ok'|'down'|'slow', ms?}` — installs a controllable provider wrapper in the test-class provider layer (wiring in `container.ts` only when `T2F_ENV=test` and `T2F_TEST_DOORS=1`, pattern of `test-doors/moderation.ts`); `chat-spike {room, perMinute, authors: 'new'|'trusted', seconds}` — synthetic sends through the real send service; `reset` clears `chat_reports`, `chat_queue`, `chat_translations`, held rows and sets the fake to `ok`; registry count 40 → 42.
- **Files:** `server/src/test-doors/{chat,registry}.ts`, `server/src/container.ts`. **Done means:** W42 green. **Verify:** server files.
#### W42 — Door tests
- **Serves:** AC-55. **Do:** `chat-doors.int.test.ts` (each mode; reset); counts in `doors-gating.test.ts`, `doors-404.e2e.ts` (+ `DOORS`), `streams-doors.int.test.ts`.
- **Files:** `server/test/integration/{chat-doors,streams-doors}.int.test.ts`, `server/test/unit/doors-gating.test.ts`, `server/test/e2e/doors-404.e2e.ts`. **Done means:** green; prod-build `doors-404` is run by L. **Verify:** server files; one int file each.

### P11 — Web http adapter (B, sonnet — adapter by recipe `frontend-seam.md` §6.0)
#### W43 — Report and translate
- **Serves:** AC-42, AC-46. **Do:** `CHAT_URLS` (`lib/api/http/chat.ts:25`) + `report` → `POST /api/chat/reports {room, messageId}`; `translate(messageId, to)` → `POST /api/chat/translate` body exactly `{messageId, to}`, returns text; errors passed through as `ApiError`; remove `getDelegate()` use and the `not wired (SPEC-16)` text.
- **Files:** `lib/api/http/chat.ts`. **Done means:** W46 green.
#### W44 — Author path
- **Serves:** AC-47, EC-13. **Do:** [П-12]; map `{eventId, planned}` → `PathPoint` with the catalog (`lib/chat/authorPath`, `getData()`); `not_found`/error → `{points: [], hidden: false}`, not cached.
- **Files:** `lib/api/http/chat.ts`. **Done means:** W46 green.
#### W45 — Personal channel
- **Serves:** AC-14, AC-17, AC-18 (client half). **Do:** [П-11]: subscribe when the session subject is known, unsubscribe on stop; route `update` with `room` to that room's reducer only.
- **Files:** `lib/api/http/chat.ts`. **Done means:** W46 green.
#### W46 — Adapter tests
- **Serves:** AC-42, AC-46, AC-47. **Do:** `chat-http.test.ts`: static (no delegate, no `not wired (SPEC-16)`); translate body keys exactly `messageId`,`to`; report route; authorPath first `undefined`, then mapped, no request within 60 s, `not_found` → empty; personal `update` reaches the right room.
- **Files:** `tests/unit/api/chat-http.test.ts`. **Done means:** green. **Verify:** web files.

### P12 — Site held state (B, sonnet — existing states, boards given)
#### W47 — Event application
- **Serves:** AC-17, AC-18. **Do:** `applyChatEvent` (`lib/api/contracts/chat.ts:100`): `update` with `createdAt` re-sorts by `compareMessages`; `messages` with an existing id replaces it; `moderation:'hidden'` on a row that is `held` removes it.
- **Files:** `lib/api/contracts/chat.ts`. **Done means:** W50 green.
#### W48 — Held row view
- **Serves:** AC-16, NFR-8. **Do:** `Message.tsx` (`:260-272` branch): own `held` → nick and text 55 % opacity, clock icon + «На перевірці» (`text-secondary`) in place of time, reaction and reply controls `aria-disabled="true"`, delete enabled (`MessageActions.tsx`, `MessageMenu.tsx`); `Chat.tsx:103-106` never shows others' `held`. Boards `pdz-08-held.p390` / `.d1520` are the reference (via `docs/site/chat.md:202-211`, not the reference-boards folder).
- **Files:** `components/chat/Chat.tsx`, `components/chat/parts/{Message,MessageActions,MessageMenu}.tsx` (+ `Message.css`, to confirm). **Done means:** W50 green.
#### W49 — Strings
- **Serves:** NFR-9. **Do:** key `chat.held` in `messages/{uk,en,es,fr}.json`, texts from `docs/site/chat.md:211`.
- **Files:** `messages/{uk,en,es,fr}.json`. **Done means:** parity test green.
#### W50 — Tests
- **Serves:** AC-17, AC-18, NFR-9. **Do:** `chat-held.test.tsx` (held render, aria-disabled, delete works, others' held hidden; release patch → one row at release position; hidden patch removes); extend `chat-keys.test.ts`.
- **Files:** `tests/unit/us4/chat-held.test.tsx`, `tests/unit/i18n/chat-keys.test.ts`. **Done means:** green. **Verify:** web files.

### P13 — Report/translate results, skeletons (B, sonnet)
#### W51 — Report results
- **Serves:** AC-33, EC-5. **Do:** `useChatMessageActions.ts:19-24`: `ok`/`rate_limited`/`not_found` → thanks; `unavailable`/network → existing failure strip with retry.
- **Files:** `components/chat/hooks/useChatMessageActions.ts`.
#### W52 — Translate results
- **Serves:** AC-42, EC-9. **Do:** `lib/chat/translate.ts`: `forbidden` → open `TranslateGate` (`useChatPanelWindows.tsx:147`), `translate-limit`/`unavailable` → existing failed row; call `translate(messageId, to)`.
- **Files:** `lib/chat/translate.ts`, `components/chat/hooks/useChatPanelWindows.tsx`.
#### W53 — Feed skeleton
- **Serves:** AC-48, EC-14. **Do:** while the first http history request runs and no device cache exists: 3 × `Skeleton variant="chat-line"` (`components/primitives/Skeleton.tsx:3`); replaced by messages or the existing "Чат тимчасово недоступний" state.
- **Files:** `components/chat/Chat.tsx` or `ChatPanel.tsx` (whichever owns the loading state).
#### W54 — Author-card path skeleton
- **Serves:** AC-49. **Do:** [П-12] in `AuthorPanel.tsx`: skeleton strip while `undefined`, re-read every 300 ms up to 10 s.
- **Files:** `components/chat/parts/AuthorPanel.tsx`.
#### W55 — Tests
- **Serves:** AC-33, AC-42, AC-48, AC-49. **Do:** unit cases for each mapping, skeleton appear/replace, card re-read.
- **Files:** `tests/unit/us4/chat-states.test.tsx` (extend), `tests/unit/us4/chat-translate-report.test.tsx` (new). **Done means:** green. **Verify:** web files.

### P14 — Sim parity and contract suite (B, sonnet)
#### W56 — Sim states
- **Serves:** AC-50. **Do:** `lib/api/sim/chat.ts`: held flow (sim knob for tests: next send held → release/hide after a delay), translate pass check (`accountHasPass`) → `forbidden`, no per-subject translate limit; `translate-limit` only via a sim knob simulating exhausted AI ceiling, report repeat ok and 10/10 min limit; demo behaviour unchanged by default.
- **Files:** `lib/api/sim/chat.ts`. **Done means:** W57 sim column green.
#### W57 — Contract suite
- **Serves:** AC-50. **Do:** `tests/contract/chat.suite.ts` cases: held release, held hide, `translate-limit` (only with the exhausted-ceiling knob), translate `forbidden` without pass, report limit and repeat; http column uses doors (`chat-seed`, moderation `verdict`, `rights`).
- **Files:** `tests/contract/chat.suite.ts`, `tests/unit/api/{chat-contract.test.ts,chat-sim.test.tsx}`. **Done means:** `contract run --sim-only` green. **Verify:** web files; `node scripts/contract-run.mjs --sim-only`.

### P15 — Owner slice UI (B, sonnet — forms over P6 endpoints)
#### W58 — Chat slice
- **Serves:** AC-24, AC-25, AC-31, AC-32. **Do:** `ChatSlice.tsx`/`ChatView.tsx` (`33-chat`): queue table (fields of AC-31, reporters count, state) with restore/hide/dismiss; per-room slow form 0..300; settings form; texts in `admin/messages.ts`; `callApi` (`admin/api.ts`).
- **Files:** `server/src/admin/{ChatSlice,ChatView}.tsx`, `server/src/admin/messages.ts`.
#### W59 — Moderation view
- **Serves:** AC-25, AC-43. **Do:** two unattended threshold fields in `ModerationView.tsx`.
- **Files:** `server/src/admin/ModerationView.tsx`.
#### W60 — Slice check
- **Serves:** AC-31, AC-32. **Do:** extend `admin-slots.int.test.ts` (slot renders with queue data) — or a component unit test if that is the project pattern (to confirm).
- **Files:** `server/test/integration/admin-slots.int.test.ts`. **Done means:** green; server `next build` once (HEAVY, alone). **Verify:** server files; one int file; `pnpm --dir server build` (to confirm script).

### P16 — Integration build: e2e, boards, http contract column (B, sonnet)
#### W61 — Boards `pdz-08-held`
- **Serves:** AC-51. **Do:** add `pdz-08-held` (room and World; 390, 1520) to the board manifests / `scripts/boards/http-seeds.mjs` (to confirm) with seeds via doors producing an own held message.
- **Files:** board manifest(s), `scripts/boards/{http-seeds.mjs,masks.json}`.
#### W62 — e2e
- **Serves:** AC-16, AC-17, AC-48, AC-49, NFR-8. **Do:** `chat-http.spec.ts`: held state (aria-disabled, delete), release moves the row without duplicate, axe clean on held; feed skeleton with a 2 s delayed history route (Playwright route delay) then messages; failure → unavailable; delayed author-path route → skeleton then path.
- **Files:** `tests/e2e/server-clock/chat-http.spec.ts`.
#### W63 — http contract column
- **Serves:** AC-50. **Do:** `contract run` — `chat` both columns green.
- **Files:** none (fix only in P14 files if red).
#### W64 — Fidelity
- **Serves:** AC-16, AC-51. **Do:** skill `layout-fidelity` on `pdz-08-held` and the existing room/World boards; diffs within threshold; triage via `fidelity-triager`.
- **Files:** none beyond W61. **Done means:** capture lists new boards; diffs within threshold. **Verify:** `pnpm build:int` once, http e2e on `chat-http.spec.ts`, board capture (HEAVY, alone).

### P17 — Load scripts (A, sonnet — k6 by pattern)
#### W65 — k6 scenarios
- **Serves:** AC-56, NFR-1…NFR-4 (scripts; runs in L). **Do:** `server/load/chat/burst.js` (1 000/min into `world`, 70 % new authors, `chat-ai slow 800`; samples `chat.held` oldest age ≤5 s; verdict→delivery p95); new-author send 20/s 60 s (NFR-1); trusted with AI 700 ms (NFR-3); `server/load/chat/translate.js` 10 req/s cached/uncached with AI 1 s (NFR-4); entries in `server/scripts/k6.mjs` (`chatEnv`, `prefixChannel`); `k6-runner.test.ts` defaults.
- **Files:** `server/load/chat/{burst,translate}.js`, `server/scripts/k6.mjs`, `server/test/unit/k6-runner.test.ts`. **Done means:** runner unit test green; 10 s smoke passes. **Verify:** server files; k6 smoke (after P16's capture finished).

### P18 — Docs patch (B, sonnet — texts only, outside `web/`)
#### W66 — `docs-patch.md`
- **Serves:** AC-58, AC-59 (texts), spec "Docs patch". **Do:** write `spec-16/docs-patch.md` in the session notes folder, Ukrainian, one section per target with exact replacement text: `specs/002-backend/waves.md` (SPEC-16 card done-criteria, `:195,:1135` DeepSeek); `docs/process.md` (wave entry, bottom); `docs/handoff.md` (state, next SPEC-17); `docs/backend/README.md` (wave status); `docs/services/cloudflare.md:20` (lift the `test.*` ban — **apply only after merge**, journal row same day, AC-59); `docs/services/anthropic.md` (title without DeepSeek, drop `DEEPSEEK_API_KEY`/`T2F_AI_DEEPSEEK_RPM`, ceiling $100/night + $200/month (owner 29.11), AC-58 estimate: inputs = messages/night from `waves.md` traffic assumptions × verdict tokens + translations × tokens at config prices, result, proposal for OQ-1); `docs/backlog.md` (estimate line, S9 closed); `specs/002-backend/spec.md` FR-MOD-06 `:855` without DeepSeek; `docs/site/chat.md` («Оформити пас · $5» → price from config $7, state №8 on site, «Відомі межі», boards `pdz-08-held`); `docs/backend/frontend-seam.md` §6.2 p. 2-3 closed, §3.3 `translate(messageId, to)`, `held`, `channels`; `web/docs/knowledge/gotchas.md:83,93` (channel defect fixed, `T2F_E2E_REALTIME` no longer needed); dashboard: `agent-rt-test-prefix` → done, `agent-ai-limits` → closed as stale; reminder of the paid smoke test (SPEC-09 OQ4, `docs/backlog.md:190`) for the owner's "так". Grep the root docs for other stale `DeepSeek` / `$5` mentions and list them.
- **Files:** `spec-16/docs-patch.md` (notes folder only). **Done means:** every target above has a section; no file outside the notes folder changed. **Verify:** none (text).

## Execution
| Lane / phase | Executor | Model | Work items | Files (disjoint) | Depends on | Parallel with | Isolation |
|---|---|---|---|---|---|---|---|
| P1 — realtime channel names | implementer | **opus** — channel naming across server snapshot, R2 copy and client; realtime e2e | W1–W4 | `packages/contracts/src/site.ts` (+schema), baseline json, site snapshot files, `server/test/{integration/site-state-channels.int,unit/site-channels}.test.ts`, `lib/api/http/{site,live,realtime/channels}.ts`, `lib/time/rehearsalClock.ts`, `tests/unit/api/{site-http,live-http,realtime-channel-names}.test.ts`, `tests/e2e/server-clock/chat-http.spec.ts` | SPEC-15 merged | — | alone; `build:int` + e2e HEAVY |
| P2 — contracts (B) | implementer | sonnet | W5–W7 | `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`, `packages/contracts/test/chat.test.ts`, `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `lib/chat/translate.ts`, `lib/api/sim/chat.ts`, `lib/api/http/chat.ts`, `tests/unit/api/seam-vocabulary.test.ts`, baseline json | P1 | — | unit only |
| P3 — storage, settings, ops (A) | implementer | sonnet | W8–W12 | `server/src/globals/{chatModerationSettings,moderationSettings}.ts`, `server/src/registries/{globals,ops}.ts`, `server/src/migrations/**`, `server/src/payload-types.ts`, `server/src/domain/chat/moderationSettings.ts`, `server/src/domain/moderation/settings.ts`, `server/src/adapters/{payloadChatModerationSettings,payloadModerationSettings}.ts`, `server/src/chat/ports.ts`, `server/test/unit/chat-moderation-settings.test.ts`, `server/test/integration/chat-schema.int.test.ts` | P2 | — | generator alone; migcheck DB |
| P4 — hold pipeline (A) | implementer | **opus** — hold state machine, async verdict + 5 s fallback, single-winner decisions across nodes | W13–W18 | `server/src/domain/chat/{hold,targets}.ts`, `server/src/moderation/verdict.ts`, `server/src/endpoints/chatSend.ts`, `server/src/chat/{mode,service,store,hold,publisher}.ts`, `server/src/container.ts`, `server/test/unit/chat-hold.test.ts`, `server/test/integration/{chat-hold.int.test.ts,chat-support.ts}` | P3 | — | shared lock |
| P5 — slow modes, fallback, unattended (A) | implementer | **opus** — multi-source effective value, cross-node publish, unattended consumer | W19–W23 | `server/src/domain/chat/slowMode.ts`, `server/src/chat/{slowMode,service,limits,mode,hold}.ts`, `server/src/registries/subscribers.ts`, `server/src/container.ts`, `server/test/unit/chat-slow-mode.test.ts`, `server/test/integration/{chat-slow-mode,chat-unattended}.int.test.ts` | P4 | P11 | shared lock |
| P11 — web http adapter (B) | implementer | sonnet | W43–W46 | `lib/api/http/chat.ts`, `tests/unit/api/chat-http.test.ts` | P2 | P5 | unit only |
| P6 — owner queue and endpoints (A) | implementer | **opus** — owner write surface with audit; restore/hide across held and shown | W24–W27 | `server/src/domain/chat/queue.ts`, `server/src/chat/{queue,publisher,hold}.ts`, `server/src/admin/{chatEndpoints,cmsEndpoints}.ts`, `server/src/moderation/settings.ts`, `server/test/unit/chat-queue.test.ts`, `server/test/integration/{chat-queue,chat-owner-settings}.int.test.ts` | P5 | P12 | shared lock |
| P12 — site held state (B) | implementer | sonnet | W47–W50 | `lib/api/contracts/chat.ts`, `components/chat/Chat.tsx`, `components/chat/parts/{Message,MessageActions,MessageMenu}.tsx` (+css), `messages/{uk,en,es,fr}.json`, `tests/unit/us4/chat-held.test.tsx`, `tests/unit/i18n/chat-keys.test.ts` | P11 | P6 | unit only |
| P7 — reports (A) | implementer | **opus** — report aggregation, rate, night auto-hide | W28–W31 | `server/src/domain/chat/reports.ts`, `server/src/chat/reports.ts`, `server/src/endpoints/chatReport.ts`, `server/src/registries/{routes,rateLimits}.ts`, `server/test/unit/chat-reports.test.ts`, `server/test/integration/chat-reports.int.test.ts` | P6 | P13 | shared lock |
| P13 — report/translate results, skeletons (B) | implementer | sonnet | W51–W55 | `components/chat/hooks/{useChatMessageActions.ts,useChatPanelWindows.tsx}`, `lib/chat/translate.ts`, `components/chat/{ChatPanel.tsx}` (Chat.tsx only if it owns loading — after P12), `components/chat/parts/AuthorPanel.tsx`, `tests/unit/us4/{chat-states,chat-translate-report}.test.tsx` | P12 | P7 | unit only |
| P8 — translation (A) | implementer | **opus** — pass gating, cache, output verdict gating | W32–W36 | `server/src/domain/chat/translate.ts`, `server/src/chat/translate.ts`, `server/src/moderation/translate.ts`, `server/src/endpoints/chatTranslate.ts`, `server/src/registries/{routes,rateLimits}.ts`, `server/test/unit/chat-translate.test.ts`, `server/test/integration/chat-translate.int.test.ts` | P7 | P14 | shared lock |
| P14 — sim parity, contract suite (B) | implementer | sonnet | W56, W57 | `lib/api/sim/chat.ts`, `tests/contract/chat.suite.ts`, `tests/unit/api/{chat-contract.test.ts,chat-sim.test.tsx}` | P13 | P8 | unit; sim-only run |
| P9 — subject data, metrics, static (A) | implementer | **opus** — subject-data erase/anonymise | W37–W40 | `server/src/chat/subjectData.ts`, `server/src/registries/subjectData.ts`, metric collector (to confirm), `server/test/unit/chat-static.test.ts`, `server/test/integration/{chat-subject-data,chat-alarms}.int.test.ts` | P8 | — | shared lock |
| P10 — test doors (A) | implementer | **opus** — test doors, security-routed; provider-layer fake wiring | W41, W42 | `server/src/test-doors/{chat,registry}.ts`, `server/src/container.ts`, `server/test/integration/{chat-doors,streams-doors}.int.test.ts`, `server/test/unit/doors-gating.test.ts`, `server/test/e2e/doors-404.e2e.ts` | P9 | P15 | shared lock |
| P15 — owner slice UI (B) | implementer | sonnet | W58–W60 | `server/src/admin/{ChatSlice,ChatView,ModerationView}.tsx`, `server/src/admin/messages.ts`, `server/test/integration/admin-slots.int.test.ts` | P6, P14 | P10 | server build HEAVY once — not while P10's int file runs |
| P16 — build:int, e2e, boards, http column (B) | implementer | sonnet | W61–W64 | board manifests, `scripts/boards/{http-seeds.mjs,masks.json}`, `tests/e2e/server-clock/chat-http.spec.ts` | P10, P15 | — | `build:int` + `serve` + capture HEAVY, alone |
| P17 — k6 (A) | implementer | sonnet | W65 | `server/load/chat/{burst,translate}.js`, `server/scripts/k6.mjs`, `server/test/unit/k6-runner.test.ts` | P10 | P16 (files disjoint; smoke after capture) | k6 smoke |
| P18 — docs patch | implementer | sonnet | W66 | `spec-16/docs-patch.md` (notes folder) | P16, P17 | — | text only |
| L — integration pass | conductor | — | — | none | P18 | — | see below |

**L (conductor, not a phase):** rebase on `master` → migration-safety check 5 (regenerate the migration if master gained one) → **one** full verify equal to `.github/workflows/verify.yml` (all config `full` commands for web, contracts, server incl. `pnpm test:int` and `verify-schema`, plus production `doors-404` e2e) → k6 chat smoke and the P17 scenarios (AC-56, NFR-1…NFR-4) → `security-reviewer` + architecture review on the whole diff (≤2 rounds) → owner sees the held state and skeletons (OQ-3) → merge into `master`, push → apply `docs-patch.md` (cloudflare ban lift only now, journal row same day — AC-59) → dashboard tasks.

## Verification plan
| Command | Directory | Passing means |
|---|---|---|
| contracts `files` + `node ../../scripts/contract-surface.mjs --check` | `packages/contracts` | P1/P2 contract items green, baseline matches |
| web `files` on each phase's files | repo root | typecheck, lint, related tests green |
| server `files` on each phase's files | `server` | typecheck, lint, related unit tests green |
| one int file (per item) | `server` | the named integration file green under the shared lock |
| migcheck | `server` | up/down/up clean, schema verified |
| `node scripts/contract-run.mjs` (`--sim-only` in P14) | repo root | `chat`, `site`, `live` green on both columns |
| `pnpm build:int` + http e2e `chat-http.spec.ts` | repo root | AC-3, AC-16…AC-18, AC-48, AC-49, NFR-8 cases green |
| layout-fidelity capture | repo root | `pdz-08-held` + room/World boards within threshold |
| k6 smoke (`server/scripts/k6.mjs`) | `server` | runner works; full runs in L |
| L: full verify per config `full` (= `verify.yml`) | each package | the only full-suite run |

## Assumptions
- [П-1] puts `channels` in the snapshot (also in the `snapshot` event and R2 latest copy); absent `channels` ⇒ no subscription rather than client-built names.
- [П-2] one migration; Payload-generated globals + raw chat DDL (SPEC-15 precedent); partial index on `chat_messages` justified by pre-launch size.
- [П-3] decisions by conditional UPDATE (no Redis lock); runner in-process + sweeper for restarts; new-author count cached 60 s.
- [П-5] spike counts and "last published slow" in the fast store with memory fallback; ticker 1 s satisfies ≤3 s.
- [П-9] check order body → pass → target → same-lang → cache → limit → AI → output verdict; lazy cache purge on `not_found`.
- [П-11] personal channel name as `profile.ts` builds it (test-class limit in Spec follow-up 1); [П-12] card re-read instead of a new `ChatService` subscription method.
- Owner settings are Payload globals edited only via owner endpoints (readOnly in Payload admin) so every change has a journal row.

## Open questions
None blocking. Spec OQ-1…OQ-4 were answered by the owner 29.11 and are encoded in the spec; the plan uses them (OQ-1 → W8/W9/W9b ceiling $100/$200 + W66 estimate, OQ-2 → no per-pass limit, `translate-limit` only at exhausted ceiling, OQ-3 → W53/W54, OQ-4 → W8 `reviewHoldMinutes` 10). Spec follow-ups 1–8 go to spec-creator/owner; follow-up 1 changes P1/P11 only if accepted before P1.

## Research used
- Planner reads: spec (whole), `research-code.md` (session notes), `D:/Work/Pets/Time2Fest/docs/backend/sdd-routing.md`, `.claude/sdd-engineering.json`, `docs/plans/SPEC-15-chat.plan.md` (header, decisions, P1–P3, Execution), `server/src/registries/channels.ts`, `server/src/domain/realtime/channels.ts:55-79`, `packages/contracts/src/site.ts:40-75`, `lib/api/http/profile.ts:140-185`, `lib/api/http/realtime/transport.ts` (multiplexing), `tests/e2e/server-clock/chat-http.spec.ts:130-150`, `server/src/unattended/service.ts:15-40`, `server/src/moderation/translate.ts` (input cap), `server/src/moderation/providers.ts` (exports, `subscribe`), globals list, admin and registries listings, `components/primitives/Skeleton.tsx:3`.
- No planner researchers dispatched: stack already in `code-map.md` and SPEC-15; no new library or external protocol. Project skills `migration-safety`, `contract-conformance`, `layout-fidelity`, `local-stack`, `seed-and-fixtures` are loaded by the implementers per the routing table.

## Rollback / blast radius
- Revert the branch: the migration only adds tables/columns/index and widens a CHECK; `down` maps `held` → `hidden` then restores the CHECK; SPEC-13a rollback swaps the image and never runs `down` (the old image never writes `held`).
- Site: `channels` absent ⇒ realtime off, polling continues — no outage. Chat on http in rehearsal/prod only after merge; demo stays `sim`.
- Worst case at night: AI down ⇒ fallback filter + slow mode (AC-20); hold never exceeds 5 s (AC-10).
