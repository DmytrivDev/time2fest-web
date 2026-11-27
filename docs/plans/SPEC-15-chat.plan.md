# Implementation plan: Chat — World and country rooms, send with client rules and idempotency, batches with `update` after the message, history with moderation applied, reactions with aggregation, replies, delete own, system messages ("met", greetings counter, announcement, "time to be confirmed"), pass badge, `chat-closed`, subject-data handler, `chat` on http (SPEC-15)

**Route** — A (spec-driven).
**Requirements source** — `docs/specs/SPEC-15-chat.md` (Status: approved; 0 `[NEEDS CLARIFICATION]` markers). AC-1 … AC-56 incl. AC-31a (`:95-273`), EC-1 … EC-22, NFR-1 … NFR-10, owner decisions В1–В8, owner answer [Q1] of 2026-11-27 (`:29`, [А9] `:45`, AC-30/31/31a `:188-194`), defaults [Q2] (AC-50) and [Q3] (AC-13), session decisions [А1]–[А21]. Open questions (`:490-495`) block nothing (hand-offs to SPEC-16/23/privacy wave and the orchestrator).
This plan implements those requirements; it does not define or change them.
**Execution mode** — **single conductor, sequential phases, two lanes with disjoint files** (as SPEC-11/14; settled by the caller's brief): Lane A = server (one implementer at a time), Lane B = contracts, web client, site rendering, suites, docs. Parallel pairs: P7∥P11, P8∥P12 (see `Execution`). Reason: `server/src/registries/{routes,rateLimits,ops}.ts`, `server/src/endpoints/deps.ts` and `server/src/chat/service.ts` are touched by several Lane-A phases, so Lane A serializes; the machine allows ≤2 heavy processes (`docs/backend/sdd-routing.md` §7).
**Out of scope** — the spec's Non-goals (`:67-76`): AI hide ≤1 s, hold, reports, translate, unattended mode, slow-mode admin (SPEC-16); toasts (В1 — no `toast`/`toast-midnight` producer, no toasts publisher, types stay); **chat drawers ("шторки") layout — not touched** (В3); `authorPath` wiring into the card (SPEC-16, [А18]); polls, per-stream rooms, region rooms (В5); 30 k scale (SPEC-23); 30-day purge job (privacy wave); a "chat paused" state; announcements in country rooms; `rating-leader` producer (SPEC-19 uses AC-32). DeepSeek is not referenced anywhere (В4). Public demo and prod builds stay on `sim` for `chat` until SPEC-16 (owner-side [Q2]). The final full verify, reviews (architecture, `security-reviewer` — mandatory: realtime, test doors, personal data, owner slice), rebase, merge and push belong to the conductor (L), not to any phase.

Repository root for every path = the worktree `D:/Work/Pets/Time2Fest/web/.claude/worktrees/spec-15` (branch `spec-15-chat`, base = spec commit `cae71a89` + the Q1 spec update).

- **Port slot: 30** — derived, do NOT set `T2F_SLOT` (`server/scripts/lib/worktree.mjs`: `spec-NN-*` → `2·NN`; server 4300, web 4301); databases `t2f_spec_15_chat` / `…_test`, Redis DB 30. Shared compose services are reused; this wave adds none.
- **Do not commit, never push** (the conductor commits after each phase). Never stage `tsconfig.json`. `server/src/migrations/**` is touched only in P2.
- **Never read** (`sdd-routing.md` §6): `research_data/**`, `dashboard/secrets/**`, `.env*` other than `*.env.example`, `**/reference-boards/**`, `board-tools/shots/**` except flagged `*.diff.png`/`*.fid.png`, `out*/`, `.next*/`, `docs/archive/**`, `Old Project/**`, `graphify-out/graph.json`, `pnpm-lock.yaml`, `docs/decision.md` whole.
- **No new dependency in this wave** (`pnpm install` is not run).
- **Videos only muted** if any page is opened in a browser (root `CLAUDE.md`).
- Machine: Vitest `--maxWorkers=2`; integration files one at a time under the shared lock; Playwright `--workers=2`; one heavy process at a time besides one implementer (`serve`, `build:int`, board capture, server `next build`).
- Paths marked **(to confirm)** were not opened by the planner; the implementer checks them with Grep / `graphify explain` (skill `graphify-rules`) before editing and keeps the plan's intent.
- Phase ids P1 … P17 (+ L); work items W1 … W60. Every phase brief: plan header, own `Execution` row, own items, the `Affected surface` rows of its files, the ACs its items cite (`sdd-routing.md` §5: ~80 tool calls, code read in ≤150-line ranges, command output `| tail -40`).

### Command shorthands used in `Verify` lines
- **server files** = config `server` → `files` (in `server/`): `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **contracts files** = config `contracts` → `files` (in `packages/contracts/`) plus `node ../../scripts/contract-surface.mjs --check`.
- **web files** = config `web` → `files` (repo root): `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **one int file** = in `server/`: `node scripts/lock.mjs --mode shared -- npx vitest run -c vitest.integration.config.ts --maxWorkers=1 test/integration/<file>` (stack up per skill `local-stack`, slot 30, DB migrated and seeded; never `pnpm` after `--` on Windows). One file per command; never two int files at once.
- **migcheck** = in `server/`: `node scripts/db.mjs migcheck up` → `pnpm migrate` → `pnpm migrate:down` → `pnpm migrate` → `node scripts/db.mjs migcheck drop`; then `node scripts/verify-schema.mjs`.
- **contract run** = repo root, worktree server served (`node server/scripts/stack.mjs serve`, slot 30): `node scripts/contract-run.mjs` (`chat` green on both columns). Without the server: `node scripts/contract-run.mjs --sim-only`.
- **http e2e** = repo root, `pnpm build:int` once, then `pnpm serve:int` + server served: `npx playwright test -c playwright.http.config.ts <spec> --workers=2`.

## Planner decisions

- **Deviation accepted by the orchestrator 2026-11-27 (P4):** dirty reaction marks live in memory of the node that accepted the reaction (not a Redis set — `FastStore` has no set commands). The reaction row is written to `chat_reactions` BEFORE `markDirty`, and every `update` reads the full counts from the database, so a node crash/restart between accept and batch loses only that interval's realtime `update`: history is correct, and the next reaction on the same message publishes the correct total. P6 adds the test "node restarted → the next reaction on the same message gives the correct total" (fresh `createChatUpdates` instance after a reaction whose update was never flushed).

- **[П-1] Storage: raw SQL tables on the rights pool, one migration** (precedent SPEC-11 [П-1], SPEC-14 [П-1], `server/src/migrations/20261126_205719_spec14_presence.ts:1-8`). Messages and reactions are personal data with composite-key invariants and must get no Payload REST surface. Reached through `rightsDbOf(deps)` (`server/src/auth/pool.ts`, `RightsDb` `server/src/rights/ports.ts:1-22`). Tables (times = server-clock ms `bigint`; no IP / fingerprint column — NFR-7):
  - `chat_messages (id text PRIMARY KEY, room text NOT NULL, kind text CHECK IN ('regular','system'), created_at bigint, subject_id text NULL, author_id text NULL, nick text NULL, flag_code text NULL, badges text[] NOT NULL DEFAULT '{}', lang text NULL, text text NULL CHECK (length ≤ 500), reply_to jsonb NULL, reply_to_subject text NULL, system jsonb NULL, moderation text CHECK IN ('ok','hidden'), deleted_at bigint NULL, author_deleted boolean NOT NULL DEFAULT false, published_at bigint NULL)` + index `(room, created_at DESC, id DESC)` + index `(subject_id)`;
  - `chat_reactions (message_id text, subject_id text, reaction text, created_at bigint, PRIMARY KEY (message_id, subject_id, reaction))` + index `(subject_id)`;
  - `chat_room_settings (room text PRIMARY KEY, slow_seconds int NOT NULL DEFAULT 0, updated_at bigint)` (written only by the `chat-slow` door in this wave; SPEC-16 adds the owner slice).
  One migration `<ts>_spec15_chat` (P2): `pnpm --dir server migrate:create spec15_chat` (blank; non-interactive accept as in SPEC-11 W8), `node scripts/fix-migration-down.mjs <file>`, DDL as `db.execute(sql.raw(...))` (pattern `20261125_224924_spec11_rights.ts`). `migration-safety` check 1 reported as the named DDL deviation; check 8: the indexes are created with the tables, which are empty at creation (no lock on a populated table) — justification recorded here; expand-only (check 9).
- **[П-2] Module layout (onion).** Pure rules in `server/src/domain/chat/**` (`text.ts` normalisation [А20], `rooms.ts` RoomId validation, `sendDecision.ts` reason order, `lang.ts` [А13], `ids.ts` deterministic ids, `targets.ts` react/reply/delete targets [А15], `roomWindow.ts` 5-rooms/10-min, `met.ts`, `timePending.ts`, `config.ts`), no I/O, `now` injected. Application in `server/src/chat/**` (`ports.ts`, `store.ts`, `publisher.ts`, `updates.ts`, `limits.ts`, `service.ts` (send/history/react/remove), `system.ts` (system-message interface), `met.ts`, `announcements.ts`, `timePending.ts`, `subjectData.ts`, `observers.ts`, `faults.ts`, `events.ts`). Routes `server/src/endpoints/{chatSend,chatReact,chatRemove,chatHistory}.ts`; getter `chatOf(deps)` in `server/src/endpoints/deps.ts` (pattern `presenceOf`, `deps.ts:265`, cached per deps, lazy; root state shared across `Object.create` door deps like `presenceRootOf`).
- **[П-3] Publication and ordering** (AC-15, AC-16, AC-21, AC-24, [А16]). `messages` events go through the existing batched publisher (`realtime/publisher.ts:52-100` → `batcher.enqueue`, classes `chat:world` / `chat:country` `registries/channels.ts:11-12`). After a batch settles (ok or failed — failed is never retried, [А16]) the chat publisher sets `published_at` on its message rows. `update` events are never published directly by the react path: a reaction marks the message dirty (Redis set `chat:dirty:<room>`, in-memory set when Redis is down); a per-process 250 ms update ticker pops dirty ids (`SPOP`, so one node takes each id), keeps only ids whose row has `published_at IS NOT NULL` (others go back to the set), reads current counts from `chat_reactions` and enqueues ONE `update {id, patch:{reactions}}` per message per tick (AC-24, NFR-3). Same-process order is the batcher's FIFO; cross-node order is the `published_at` gate (AC-16). If `batcher.enqueue` exposes no settle callback, add an optional additive `onSettled(result)` to `ChannelBatcher.enqueue` (`realtime/batcher.ts:42-44,117`) — SPEC-06 tests stay green. Envelope ids: `msg:<id>`, `upd:<id>:<tick>`, `del:<id>` (unique, batched events carry no `version`, research §5).
- **[П-4] Send pipeline** (AC-1…AC-14, [А1], [А6], [А7], [А8]). Route `POST /api/chat/send`: `subject:'required'` (guest created on first write, `registries/middleware.ts:86`), `maxBodyBytes: 4096` (NFR-5), `body: chatSendBody` (strict), `rateLimit: 'chat-send'`, `idempotency: 'chat-send'` (middleware `40-idempotency` `middleware.ts:154-189`; registry `idempotency.ts:292` gains `{method:'chat-send', retention:'chat'}`). Service order = `sendDecision` (`lib/chat/send.ts:96-108` order): switch `isEnabled(switches,{kind:'room',room})` → `bans.isBlocked(subject,{device,subjectKind})` → room window → text rules (`@time2fest/rules/text` `textRulesFor('message')`, after `normaliseText`) → profile nick (`rightsOf(deps).profiles.get`) → slow mode (`chat_room_settings` + config) → per-subject 2 s interval (in-service, Redis with memory fallback, config `sendIntervalMs`) → reply target → `verdict({kind:'message'})` → pass badge (`rightsOf(deps).passes`, [А14]) → `lang` → insert → enqueue if `moderation:'ok'` → observers → reply event. The rate rows are the outer guard (values = `CHAT_DEFAULTS`); the configurable limits of [А7] are enforced in the service from `T2F_CHAT_CONFIG`, so a config change needs no code change (AC-55).
- **[П-5] Config.** Env block `chat` in `registries/env.ts` with `T2F_CHAT_CONFIG` (JSON, optional, pattern `T2F_LIVE_CONFIG` `env.ts:142` + `domain/live/config.ts:218-225`). `domain/chat/config.ts` `parseChatConfig` → `{sendIntervalMs: 2000, roomsPer10Min: 5, roomWindowMs: 600_000, reactionsPerMin: 30, slowModeSeconds: 0, historyLimit: 200, greetingsCounter: {enabled: true, maxLen: 30, threshold: 4, windowMs: 60_000, spanMs: 600_000}}`; any value ≤0 → `{ok:false, failing:[field]}` and the server refuses to start naming the field (AC-55). Defaults come from `CHAT_DEFAULTS` in `packages/contracts/src/chat.ts`, so sim uses the same constants (AC-49). The `greetingsCounter` block is plain data read only by P16.
- **[П-6] Viewer fields and channel name** (AC-18, AC-56, [А4]). History with a session adds `author.isMine`, `reactions[r].mine`, `viewerAuthorId` (= `authorIdOf(subject)`); channel events never carry them. History returns `channel` built by `channelName(row, key, prefix)` (`domain/realtime/channels.ts:66`), so the test class gives `chat:<slug>_country.UA`. The adapter subscribes only to that name; before the first history answer it does not subscribe.
- **[П-7] System-message interface** (AC-32). `chat/system.ts` `publishSystem({room, kind, payload, id, createdAt})` / `removeSystem(id)`; allowed kinds `country-midnight | greetings-counter | slow-mode | rating-leader | announcement | time-pending`; `poll-open | toast | toast-midnight` → throws `SystemKindRefused`. Insert `ON CONFLICT (id) DO NOTHING RETURNING` → enqueue only when this call inserted (idempotent by deterministic id, AC-34, AC-37). System messages ignore the chat switch ([А8], EC-16).
- **[П-8] "Met" row** (AC-33, AC-34, [А10]). One moments-registry row `chat-met` (`capability:'SPEC-15'`, `kinds:['event-stamp']`, `late:'always'`): `event-stamp` fires exactly at m + 15 s (`STAMP_DELAY`, `packages/rules/src/time/constants.ts:7`, `season.ts:91`) and the scheduler groups one call per instant, which gives "one World message with all countries of the moment". The run decides lateness itself: `group.lateMs > 300_000` → journal row + alarm `chat/system-skipped`, no publish (so the skip is recorded, which a scheduler-side late rule would not alarm). The run is light (catalog from the cached schedule, ≤1 insert per room, batched publish) to respect the warning at `registries/moments.ts:10-12`; W27 measures the scheduler group duration in the test.
- **[П-9] Announcement owner slice** (AC-35, AC-36, [А11]). Slot `33-chat` (`registries/adminSlots.ts`, pattern `BansSlice`/`BansView`/`bansEndpoints.ts`), endpoints under `/cms-api/chat/announcements` (owner only via `cmsHttp.ts`), audit via `resolveActor` (`admin/opsEndpoints.ts:18`) into the existing journal; body `announcementBody {text: 1..500}`; publish → World only via [П-7] with id `ann:<uuid>`; remove → `deleted_at` + `deleted` event.
- **[П-10] Time pending** (AC-37, AC-38, [А12]). Subscriber `chat-time-pending` on topic `event-patch.changed` (`registries/subscribers.ts`, pattern `scheduler/recompute.ts`); pure `timePendingDecision({before, after, baseMoment, hidden, at, now})`; id `tp:<eventId>:<version>:<room>`; rooms = `country:<ISO of the event>` and `world`.
- **[П-11] Faults for tests.** `chat/faults.ts` process-local switch `{dbWrite, publish, metFail}`; in-process integration tests inject failing ports (pattern `test/integration/rights-bans.int.test.ts:28-60`); no new door beyond [А21]. e2e faults use Playwright request interception (AC-44).
- **[П-12] Observers (extension point, generic).** `chat/observers.ts` exports `chatObservers: readonly ChatObserver[] = []` with `ChatObserver {key, onAccepted(msg, ctx), tick?(now), flush?(now)}`; the send service calls `onAccepted` after a regular message is published, the chat ticker calls `tick`, the `chat-flush` door calls `flush`. P16 adds its single row; nothing else registers observers. Deleting P16 = removing that row and its files.
- **[П-13] Greetings counter** (AC-30, AC-31, AC-31a, [А9] as answered 2026-11-27). Server: observer `greetings-counter` counts identical short greetings (normalised text ≤30 chars) per (room, minute) in Redis (memory fallback), only within 10 min after the room country's midnight (World: any midnight), pass authors excluded; at minute end publishes `greetings-counter {count, flagCodes ≤5, eventId}` via [П-7] with id `gc:<room>:<minute>` when the 4th+ identical arrived. Regular messages are never hidden. Flag off → observer inert. Site: `lib/chat/quiet.ts` + `components/chat/hooks/useChatPanelRoom.ts` — quiet mode (pass) shows counter rows and hides banal greetings; without pass/quiet, counter rows are filtered out and everything else is shown.

## Spec follow-ups
1. **AC-33 "m + 15 s"** — no moment kind has an offset; [П-8] uses `event-stamp` (exactly m + 15 s). Moments of hidden events are excluded by the season moments; spec-creator may want to name the kind.
2. **AC-34 skip alarm** — the scheduler's late rule skips silently; [П-8] uses `late:'always'` and decides inside the run.
3. **AC-44 "chat routes faulted"** — no door faults routes; W51 uses Playwright interception (network error / 503) and a closed WebSocket.
4. **AC-52 door count** — 36 → 40 in four places: `test-doors/registry.ts:3`, `test/unit/doors-gating.test.ts:105-106`, `test/e2e/doors-404.e2e.ts:72-73` (+ `DOORS` list), `test/integration/streams-doors.int.test.ts:109-111`.
5. **AC-31a changes a visible behaviour in sim/demo** — the counter row from the simulator (`lib/chat-sim/simulator.ts:128`, +16 s) disappears for viewers without pass+quiet; board `14-sys-midnight` may contain it. P16 runs after P14's fidelity re-shoot, so the conductor re-shoots `14-sys-midnight` in L; a diff there is an owner-accepted change (decision 2026-11-27), not a defect.
6. **NFR-1…NFR-4** are load measurements: scripts written in P15, run once by the conductor in L.
7. **NFR-10 key parity** — no repo-wide `messages/*.json` parity test was found (planner grep); W46 adds a chat-scoped one.

## Requirements traceability
| Req | Requirement (cited) | Source | Work items | Checked by |
|---|---|---|---|---|
| AC-1 | send returns normalised `ChatMessage`, opaque author id, guest on first write | `SPEC-15-chat.md:95` | W8, W15, W18 | W18 |
| AC-2 | room validation → `invalid-input` | `:98` | W8, W18 | W18 |
| AC-3 | reason order and codes | `:101` | W9, W15, W18 | W9 unit, W18 |
| AC-4 | text checked only by `@time2fest/rules/text` | `:104` | W8, W19 | W19 |
| AC-5 | ban → `banned`, no row | `:107` | W15, W18 | W18 |
| AC-6 | 6th room in 10 min → `room-forbidden` | `:110` | W10, W16 | W16 |
| AC-7 | slow mode `retryAfterMs` | `:113` | W16 | W16 |
| AC-8 | 2 s interval, memory fallback | `:116` | W16 | W16 |
| AC-9 | idempotent repeat, `in-progress` | `:119` | W17 | W17 |
| AC-10 | switch → `chat-closed` on writes, history open | `:122` | W15, W21, W22 | W18, W23 |
| AC-11 | `pass` badge at send, never recomputed | `:125` | W15 | W18 |
| AC-12 | local `lang` heuristic, no AI | `:128` | W10, W15 | W10, W18 |
| AC-13 | `block`/`review` → hidden, author only | `:131` | W15 | W18 |
| AC-14 | DB down → `unavailable` 5000 | `:134` | W15 | W19 |
| AC-15 | batch ≤1 s | `:139` | W12, W14 | W14 |
| AC-16 | `update` never before `messages` | `:142` | W12, W13, W14 | W14 |
| AC-17 | history 200, applied states | `:145` | W20 | W23 |
| AC-18 | viewer fields only in session history | `:148` | W20 | W23 |
| AC-19 | cache headers | `:151` | W20 | W23 |
| AC-20 | `onResync` → `snapshot` | `:154` | W40 | W42 |
| AC-21 | publish failure: kept, no retry, alarm ≤1/min | `:157` | W12 | W14 |
| AC-22 | react on/off idempotent | `:162` | W21 | W23 |
| AC-23 | targets → `not_found` | `:165` | W9, W15, W21 | W23 |
| AC-24 | ≤1 `update` per message per batch | `:168` | W13 | W14 |
| AC-25 | 31st reaction → `rate_limited` | `:171` | W21 | W23 |
| AC-26 | `replyTo` excerpt ≤60 | `:174` | W15 | W18 |
| AC-27 | one reply event | `:177` | W15 | W18 |
| AC-28 | delete own, repeat `ok` | `:180` | W22 | W23 |
| AC-29 | delete other → `forbidden`, unknown → `not_found` | `:183` | W22 | W23 |
| AC-30 | greetings counter row (flag) | `:188` | W53, W54 | W55 |
| AC-31 | pass authors not counted | `:191` | W53, W54 | W55 |
| AC-31a | site: counter only for pass+quiet | `:194` | W56 | W57 |
| AC-32 | system interface, refused kinds | `:196` | W24 | W24, W27 |
| AC-33 | "met" at m + 15 s, deterministic ids | `:199` | W25, W26 | W27 |
| AC-34 | retry same id; >5 min late → skip, journal, alarm | `:202` | W26 | W27 |
| AC-35 | owner announcement ≤3 s, audit | `:205` | W28, W29 | W29 |
| AC-36 | remove announcement | `:208` | W28 | W29 |
| AC-37 | `time-pending` publication | `:211` | W30, W31 | W31 |
| AC-38 | `time-pending` not published (4 cases) | `:214` | W30 | W31 |
| AC-39 | subject-data export / erase / anonymise | `:219` | W32 | W32 |
| AC-40 | rate rows and idempotency row | `:224` | W17, W20, W21 | W17, W23 |
| AC-41 | ops domain `chat`, alarms, metrics | `:227` | W7, W33 | W33 |
| AC-42 | contracts additive, guards | `:230` | W1, W2, W3 | W3 |
| AC-43 | `chat` in `HTTP_DOMAINS`, adapter methods | `:233` | W39, W40, W41 | W42 |
| AC-44 | unavailable → `onConnection('unavailable')`, video works | `:236` | W40, W51 | W42, W51 |
| AC-45 | switch / `chat-closed` / `banned` / `room-forbidden` states | `:239` | W44, W51 | W45, W51 |
| AC-46 | `announcement` rendering | `:242` | W43, W46 | W45, W50 |
| AC-47 | `time-pending` rendering | `:245` | W43, W46 | W45, W50 |
| AC-48 | deleted author rendering | `:248` | W43, W46 | W45 |
| AC-49 | contract suite `chat` sim + http; sim `room-forbidden`, reaction limit | `:251` | W42a, W47, W48 | W48 |
| AC-50 | transport only via `realtimeLoader`; checks; demo on sim | `:254` | W41 | W42 |
| AC-51 | no toast producer, no DeepSeek | `:257` | W34 | W34 |
| AC-52 | four doors; `reset` clears chat | `:260` | W36, W37 | W38 |
| AC-53 | boards room / World re-shoot | `:263` | W50 | W50 |
| AC-54 | docs patch | `:266` | W60 | W60 (manual) |
| AC-55 | invalid `T2F_CHAT_CONFIG` → refuse start | `:269` | W6 | W6 |
| AC-56 | exact channel name, adapter subscribes to it | `:272` | W20, W40 | W23, W42 |
| NFR-1…4 | send p95, delivery p95, reaction batches, history p95 | `:302-312` | W52 | conductor in L |
| NFR-5 | body ≤4 KB → 413 | `:314` | W18 | W18 |
| NFR-6 | text only, no markup / autolinks | `:317` | W28, W43 | W29, W45 |
| NFR-7 | no IP link, no text/nick/subject in logs | `:320` | W4, W19 | W19 |
| NFR-8 | server clock only | `:323` | W34 | W34 |
| NFR-9 | `role="log"` polite, ≤1 per 30 s, contrast | `:326` | W43, W51 | W51 |
| NFR-10 | 4 locales | `:329` | W46 | W46 |

## Affected surface
| File | New/Mod | Package | Home (ring / radius) | Skills that will govern it | Constraint to respect |
|---|---|---|---|---|---|
| `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`, `packages/contracts/test/chat.test.ts` | New/Mod | contracts | contracts | onion, contract-conformance | additive only; zod only in `*.schemas.ts` (`schemas.ts:1`); guard import-free (pattern `passportGuard.ts`) |
| `scripts/contract-surface.baseline.json` | Mod | web | script data | contract-conformance | additions only (`--update` after review of the diff) |
| `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `tests/unit/api/seam-vocabulary.test.ts` | Mod | web | client contract | contract-conformance | route comments → `/api/chat/...` [А2]; `ChatMessage` += `lang?`, `Author.deleted?: true` (`types.ts:180-221`); no removal |
| `server/src/migrations/{<ts>_spec15_chat.ts,.json,index.ts}` | New/Mod | server | migrations | migration-safety | [П-1]; `fix-migration-down.mjs`; expand-only; up/down/up |
| `server/src/registries/env.ts`, `server/src/domain/chat/config.ts` | Mod/New | server | env / domain | onion, security (`platform/env.ts` adjacent) | pattern `T2F_LIVE_CONFIG` (`env.ts:142`, `domain/live/config.ts:218-225`) |
| `server/src/domain/chat/*.ts` | New | server | domain (pure) | onion | no I/O, injected `now`; text only through `@time2fest/rules/text` (AC-4) |
| `server/src/chat/*.ts` | New | server | application + ports | onion | SQL via `RightsDb`; logs never carry text, nick, subject id (NFR-7); time from `deps.clock` / `group.now` (NFR-8) |
| `server/src/endpoints/{chatSend,chatReact,chatRemove,chatHistory,deps}.ts` | New/Mod | server | driving adapter | onion, security, contract-conformance | strict bodies from contracts; `maxBodyBytes: 4096`; `subject:'required'` on writes; history non-required subject; pattern `endpoints/chatNick.ts:10-24`, `chatAuthors.ts:37-50` |
| `server/src/realtime/batcher.ts` (only if no settle callback) | Mod | server | realtime | security, contract-conformance | additive optional `onSettled`; no retry ([А16]) |
| `server/src/registries/{routes,rateLimits,idempotency,ops,moments,subscribers,subjectData,adminSlots}.ts` | Mod | server | registries | onion | one line per row, sorted, `assertRegistry`; every `raise` code has an ops row (`docs/knowledge/gotchas.md`); ops `meaning`/`action` in Ukrainian (`ops.ts:822-845`) |
| `server/src/container.ts` | Mod | server | composition | onion, security | chat ticker (updates + observers) started in `startProcessBackground` (`:998`), off in `test` (door `chat-flush` drives it) |
| `server/src/admin/{ChatSlice,ChatView}.tsx`, `server/src/admin/{chatEndpoints,cmsEndpoints,messages}.ts` | New/Mod | server | Payload admin glue | gap for `admin/**/*.tsx`; owner-only via `cmsHttp.ts` | pattern `BansSlice`/`BansView`/`bansEndpoints.ts` |
| `server/src/test-doors/{chat,registry}.ts` | New/Mod | server | test doors | security (`server/src/test-doors/**`) | test class + `T2F_TEST_DOORS=1` only; header count 40 |
| `server/load/chat/{send,traffic,history}.js`, `server/scripts/k6.mjs` | New/Mod | server | load scripts | security (`server/load/**`, `server/scripts/**`) | loopback only; `SERVER_SCENARIOS` pattern |
| `lib/api/http/{chat,domains,index}.ts` | New/Mod | web | client adapters | frontend-ui-architecture, security, contract-conformance | recipe `lib/api/http/passport.ts` (`call :57-78`, transport `:40-55`, `onResync :100-154`); zod-free guards; transport only via `realtimeLoader` (`index.ts:18-20`); never mention `/api/_test/` |
| `lib/api/sim/chat.ts`, `lib/chat/send.ts` | Mod | web | sim / pure client rules | gap (`lib/api/sim/**`, `lib/chat/**`) — contract-conformance by suite | sim gains `room-forbidden` and the reaction limit with `CHAT_DEFAULTS` (AC-49); no behaviour change for the demo otherwise |
| `components/chat/parts/Message.tsx`, `components/chat/hooks/useChatSend.ts`, `components/chat/hooks/useChatPanelRoom.ts` (switch read only) | Mod | web | feature components / hooks | frontend-ui-architecture, react-best-practices | existing states only; no layout change, no drawer change; never edit `*.module.css`/tokens to pass fidelity (skill `layout-fidelity` §1) |
| `messages/{uk,en,es,fr}.json` | Mod | web | i18n | gap (`messages/*.json` unrouted) | captions exactly as AC-46/47/48 |
| `tests/unit/api/{chat-http,chat-contract,integration-build}.test.ts(x)`, `tests/unit/api/chat-sim.test.tsx`, `tests/unit/us4/{chat-system-kinds,chat-states}.test.tsx`, `tests/unit/i18n/chat-keys.test.ts` | New/Mod | web | tests | react-testing-library, contract-conformance | one suite, two adapters |
| `tests/contract/{chat.suite,chat.http.test}.ts` | New | web | contract suite | contract-conformance | pattern `passport.suite.ts`, `passport.http.test.ts` |
| `tests/e2e/server-clock/chat-http.spec.ts` | New | web | e2e | gap | runs in project `server-clock` (`playwright.http.config.ts:51-56`) |
| `lib/chat/quiet.ts`, `components/chat/hooks/useChatPanelRoom.ts`, `tests/unit/us4/chat-settings.test.tsx`, `tests/unit/us4/greetings-quiet.test.tsx` (P16) | Mod/New | web | lib / hooks / tests | frontend-ui-architecture (hook) ; gap (`lib/chat/**`) | AC-31a only; P16 is the only phase that touches `quiet.ts` |
| `server/test/unit/chat-*.test.ts`, `server/test/integration/chat-*.int.test.ts`, `admin-slots.int.test.ts`, `streams-doors.int.test.ts`, `server/test/unit/doors-gating.test.ts`, `server/test/e2e/doors-404.e2e.ts` | New/Mod | server | tests | gap (`server/test/**`) | serial integration, one file per command |
| `docs/knowledge/gotchas.md`; side notes `…/spec-15/docs-patch.md` | Mod/New | docs | docs | gap (`**/*.md`); skill `docs-sync` | Ukrainian; root docs changed only by the orchestrator |

**Coverage gaps:** `lib/chat/**`, `lib/api/sim/**`, `messages/*.json`, `server/test/**`, `server/src/admin/**/*.tsx`, `tests/e2e/**`, `docs/**`, side notes — named, not governed by a routed skill.

## Contract changes
- **Shared contracts / schemas:** yes → new `packages/contracts/src/chat.ts` (`CHAT_DEFAULTS`, `CHAT_SEND_REASONS` equal to `ChatSendReason` `lib/api/contracts/chat.ts:15-17`, `CHAT_SYSTEM_KINDS_ALLOWED`, `CHAT_SYSTEM_KINDS_REFUSED`, wire `ChatMessageWire` = `lib/data/types.ts:205-221` without `deleteAt`, with `lang?`, `author.deleted?`), `chat.schemas.ts` (`chatSendBody` strict `{clientId 1..64, room, text, replyToId?}`, `chatReactBody` strict `{room, messageId, reaction: ReactionId enum, on}`, `chatHistoryQuery {limit 1..200}`, `chatHistoryResponse {messages, viewerAuthorId?, channel}`, `chatMessageSchema`, `chatEventSchema` (`messages`, `update`, `deleted`, `slow-mode`), system payload schemas, door bodies `chatSeedDoor`, `chatSlowDoor`, `chatFlushDoor`, `chatTrafficDoor`, admin body `announcementBody {text 1..500}`), zod-free `chatGuard.ts` (`isChatMessage`, `isChatHistory`, `isChatEvent`); exports via `schemas.ts` / `index.ts`. Client `lib/api/contracts/chat.ts` comments only (routes); `lib/data/types.ts` adds two optional fields. Order: P1 lands before any server or web phase imports it. Baseline gains entries only.
- **Migration:** yes → one migration `<ts>_spec15_chat` [П-1] (three new tables, no change to existing tables — expand-only, compatible with the previous image). Commands: `pnpm --dir server migrate:create spec15_chat`, `node scripts/fix-migration-down.mjs <file>`, migcheck.
- **Seed / fixture data:** no seed rows (messages are per subject); demo chat stays in `data/chat-script.json` for sim only; test state comes from doors (`chat-seed`, `chat-slow`, `rights-*`, `moderation`, `site`, `clock`). Skill `seed-and-fixtures` not triggered (no seed source change); if a board manifest seed needs chat rows, W50 maps it in `scripts/boards/http-seeds.mjs` to `chat-seed` with values copied from `data/chat-script.json`.
- **Build-only failures:** yes → (1) `chat` joins `HTTP_DOMAINS` (`lib/api/http/domains.ts:7`, read by `next.config.ts:5,30-31`): `lib/api/http/chat.ts` enters the integration build — zod must not enter the site bundle, centrifuge only through `realtimeLoader`: `build:int` in P14 + `node scripts/check-bundle.mjs` (W41) — **`check-bundle.mjs` realtime allowance is not changed** (`--allow-realtime` stays rehearsal-only); (2) prelaunch build must not pull chat http: `pnpm build:prelaunch:domain` + `pnpm check:prelaunch` in W41; (3) `server/src/admin/*.tsx` enter the server Next build — server build once in W29 (stop `serve` first; HEAVY).
- **Wire contract:** yes → routes `POST /api/chat/send`, `POST /api/chat/react`, `DELETE /api/chat/messages/:id`, `GET /api/chat/rooms/:room/history`, `/cms-api/chat/announcements`; events `messages`/`update`/`deleted`/`slow-mode` on `chat:world`, `chat:country.<ISO>`; reasons of AC-3 now produced by the server. Check: skill contract-conformance — `chat` suite on sim and http (W47–W48); docs patch carries `frontend-seam.md` §3.3/§3.11 rows (W60).
- **Layout fidelity:** yes → `chat` switches to `http` in the integration build and `Message.tsx` renders two new kinds; skill `layout-fidelity` on boards `05-chat-room`, `14-world`, `14-sys-midnight`, `pdz-06-07-chat-announcement` at `d1520`/`p390` (W50), plus `14-sys-midnight` again in L after P16.
- **Payload migration:** yes (DDL migration, no collection change) → skill `migration-safety` in W5 (check 1 = named DDL deviation; check 8 justified in [П-1]).
- **Test doors:** yes → W36–W38; `server/test/e2e/doors-404.e2e.ts` proves 404 outside `test`.
- **Agent write surface:** no.
- **Seed and fixtures:** no → see above.

**Shared-file risks (serialize, never split across a parallel pair):** `packages/contracts/src/{index,schemas}.ts` (P1 only); `scripts/contract-surface.baseline.json` (P1 only; any later contract touch reopens it — avoid); `server/src/migrations/**` (P2 only; rebase on master may force regeneration — migration-safety check 5, conductor in L); `server/src/registries/routes.ts` (P5, P6), `rateLimits.ts` (P5, P6), `ops.ts` (P2 only), `subscribers.ts` (P8), `moments.ts` (P7), `adminSlots.ts` (P8), `subjectData.ts` (P9); `server/src/endpoints/deps.ts` (P4, later phases add to the chat bundle in `server/src/chat/service.ts`, not to `deps.ts`); `lib/api/http/{domains,index}.ts` `HTTP_DOMAINS` (P11 only); `components/chat/hooks/useChatPanelRoom.ts` (P12 switch read, P16 quiet change — sequential); `server/src/chat/observers.ts` (P4 creates empty, P16 adds one row); `scripts/check-bundle.mjs` — not edited.

## Work items

### P1 — Contracts and client vocabulary (Lane B, sonnet)

### W1 — Chat wire contract
- **Serves:** AC-42, AC-1, AC-12, AC-17, AC-22; enables every server and web item.
- **Do:** `packages/contracts/src/chat.ts`, `chat.schemas.ts`, `chatGuard.ts` as in Contract changes; `CHAT_DEFAULTS = {sendIntervalMs:2000, roomsPer10Min:5, roomWindowMs:600_000, reactionsPerMin:30, slowModeSeconds:0, historyLimit:200, historyPerMin:120}`; export through `schemas.ts` / `index.ts`. No toast kinds in the allowed list (AC-51).
- **Files:** `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`.
- **Done means:** compiles; guards accept a server-shaped fixture and reject malformed ones (W3).
- **Verify:** contracts files.
- **Rules that apply:** contract-conformance §1 (one source), §4 (additive only).
- **Risk:** `ReactionId` enum must equal `lib/data/types.ts:152-177` — import the literal list, do not retype.

### W2 — Client seam and types
- **Serves:** AC-42, AC-48 (type), [А2].
- **Do:** fix route comments in `lib/api/contracts/chat.ts` to `/api/chat/...`; add `lang?: string` to `ChatMessage` and `deleted?: true` to `Author` (`lib/data/types.ts`); extend `seam-vocabulary.test.ts` with both fields; `node scripts/contract-surface.mjs --update` and review that the diff only adds.
- **Files:** `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `tests/unit/api/seam-vocabulary.test.ts`, `scripts/contract-surface.baseline.json`.
- **Done means:** `node scripts/contract-surface.mjs --check` green; baseline diff has only additions.
- **Verify:** web files; `node scripts/contract-surface.mjs --check`.
- **Rules that apply:** contract-conformance §4.
- **Risk:** low.

### W3 — Contract tests
- **Serves:** AC-42.
- **Do:** `packages/contracts/test/chat.test.ts`: bodies strict (extra key rejected, `clientId` 65 chars rejected, `limit` 0/201 rejected), message with `lang`/`author.deleted` accepted, channel events accepted, guards equal schemas on fixtures, refused system kinds not in the allowed list.
- **Files:** `packages/contracts/test/chat.test.ts`.
- **Done means:** tests green.
- **Verify:** contracts files.
- **Rules that apply:** contract-conformance.
- **Risk:** low.

### P2 — Tables, ports, config, ops row (Lane A, sonnet)

### W4 — Migration `spec15_chat`
- **Serves:** AC-17, AC-22, AC-39, NFR-7; enables all server ACs.
- **Do:** [П-1] tables exactly; `migrate:create` → `fix-migration-down.mjs` → DDL in `up`, `DROP TABLE IF EXISTS` in `down`; register in `migrations/index.ts`.
- **Files:** `server/src/migrations/{<ts>_spec15_chat.ts,<ts>_spec15_chat.json,index.ts}`.
- **Done means:** migcheck clean.
- **Verify:** migcheck.
- **Rules that apply:** skill `migration-safety` (all checks; 1 = named DDL deviation; 8 = justified).
- **Risk:** blank-migration prompt — non-interactive accept (SPEC-11 W8).

### W5 — Ports and schema test
- **Serves:** NFR-7; enables P4–P9.
- **Do:** `server/src/chat/ports.ts` (row types, `MessageStore`, `ReactionStore`, `RoomSettingsStore`, `ChatFaults` type); `server/test/integration/chat-schema.int.test.ts`: three tables exist, duplicate reaction key → `23505`, `chat_messages` has no IP/fingerprint column, text > 500 rejected.
- **Files:** `server/src/chat/ports.ts`, `server/test/integration/chat-schema.int.test.ts`.
- **Done means:** compiles; int file green.
- **Verify:** server files; one int file `chat-schema.int.test.ts`.
- **Rules that apply:** onion — ports only.
- **Risk:** low.

### W6 — `T2F_CHAT_CONFIG`
- **Serves:** AC-55, [А7]; enables AC-6, AC-7, AC-8, AC-25, AC-30.
- **Do:** env block `chat` in `registries/env.ts`; `domain/chat/config.ts` `parseChatConfig` [П-5]; boot refuses an invalid block naming the field (same path as `T2F_LIVE_CONFIG`, `container.ts:752`). Unit test `server/test/unit/chat-config.test.ts`: defaults equal [А7] and `CHAT_DEFAULTS`; `roomsPer10Min: 0` → failing field; `greetingsCounter.enabled` default `true`.
- **Files:** `server/src/registries/env.ts`, `server/src/domain/chat/config.ts`, `server/test/unit/chat-config.test.ts`.
- **Done means:** test green.
- **Verify:** server files.
- **Rules that apply:** onion (pure parse), security (env).
- **Risk:** low.

### W7 — Ops domain row `chat`
- **Serves:** AC-41 (rows; delivery test in W33); enables W12, W26 (raised codes need rows).
- **Do:** replace the reserved row (`ops.ts:91-100`): no `reserved`; alarms `chat/publish-failed` (`log`), `chat/system-skipped` (`log`), `chat/unavailable` (`page`, share of `unavailable` sends >5 % in 1 min); metrics `chat.messages`, `chat.deliveryP95`, `chat.sendErrors`, `chat.reactions`; `chat.moderationQueue` stays with `pendingNote` SPEC-16; `presence.rooms`, `presence.realtimeConnections` (`ops.ts:597-598`) `pendingNote` → SPEC-23. Ukrainian `meaning`/`action`.
- **Files:** `server/src/registries/ops.ts`.
- **Done means:** ops registry tests green; no metric keeps a SPEC-15 note.
- **Verify:** server files (`server/test/unit/ops-*` related).
- **Rules that apply:** `ops.ts:822-845` validation.
- **Risk:** low.

### P3 — Pure chat rules (Lane A, sonnet)

### W8 — Text and rooms
- **Serves:** AC-1, AC-2, AC-4, [А20], [А3].
- **Do:** `domain/chat/text.ts` `normaliseText` (NFC, trim, newlines → space, collapse spaces) and `checkText` = `textRulesFor('message', normalised)` from `@time2fest/rules/text` (no copy); `domain/chat/rooms.ts` `parseRoom(raw, catalogIsos)` → `RoomId | null` (`world` | `country:<ISO>` of the season catalog; `World`, `region:*`, unknown ISO → null).
- **Files:** `server/src/domain/chat/{text,rooms}.ts`, `server/test/unit/chat-text-rooms.test.ts`.
- **Done means:** `"  Привіт \n світ "` → `"Привіт світ"`; the shared text-rule cases pass unchanged; the text-rule lint (`tests/unit/lint/text-rules-lint.test.ts` rule) passes on `server/`.
- **Verify:** server files.
- **Rules that apply:** onion pure; no rule copy (AC-4).
- **Risk:** low.

### W9 — Send decision and targets
- **Serves:** AC-3, AC-23, [А15].
- **Do:** `domain/chat/sendDecision.ts` — pure ordered checks returning the first `{code, reason, retryAfterMs?}` exactly as `lib/chat/send.ts:96-108` and the seam codes (`chat-closed`→`unavailable`, `banned`/`room-forbidden`→`forbidden`, text/nick→`validation`, `slow-mode`→`rate_limited`); `domain/chat/targets.ts` `targetOk(msg, room)` → false for system, hidden, deleted, unknown, other room.
- **Files:** `server/src/domain/chat/{sendDecision,targets}.ts`, `server/test/unit/chat-send-decision.test.ts`.
- **Done means:** banned subject without nick sending a link → `banned`; each reason alone gives its code; five target cases false.
- **Verify:** server files.
- **Rules that apply:** onion pure.
- **Risk:** low.

### W10 — Language, room window, ids
- **Serves:** AC-12, AC-6, AC-33/37 (ids), [А13].
- **Do:** `domain/chat/lang.ts` script + frequent-word heuristic → BCP 47 or `und` (no network, no AI); `domain/chat/roomWindow.ts` pure `roomAllowed(recent: {room, at}[], room, now, cfg)`; `domain/chat/ids.ts` deterministic ids (`met:<momentAt>:<room>`, `tp:<eventId>:<version>:<room>`, `gc:<room>:<minute>`) and message ids (pattern `lib/chat/message.ts:25-31`, server random part).
- **Files:** `server/src/domain/chat/{lang,roomWindow,ids}.ts`, `server/test/unit/chat-lang-window.test.ts`.
- **Done means:** "З Новим роком, друзі" → `uk`, "Happy new year everyone" → `en`, "🎉🎉" → `und`, RTL-only → `und`; 5 rooms ok, 6th false, 1st again true, 6th after 10 min 1 s true.
- **Verify:** server files.
- **Rules that apply:** onion pure; NFR-8 (no `Date.now()`).
- **Risk:** low.

### P4 — Store, publisher, ordering (Lane A, opus — realtime batching and cross-node ordering)

### W11 — Message and reaction store
- **Serves:** AC-17, AC-22, AC-28; enables P5–P9.
- **Do:** `chat/store.ts` over `RightsDb`: insert message, `ON CONFLICT (id) DO NOTHING RETURNING` for system ids, `history(room, limit, viewer?)` (excludes `moderation='hidden'` unless `subject_id = viewer`, deleted → no text), reaction set/unset `ON CONFLICT DO NOTHING` / `DELETE`, counts per message, `markPublished(ids, at)`, `markDeleted`, subject queries for W32. `chatOf(deps)` getter in `endpoints/deps.ts` (lazy bundle, root shared across door deps).
- **Files:** `server/src/chat/store.ts`, `server/src/endpoints/deps.ts`.
- **Done means:** compiles; covered by W14 and W23.
- **Verify:** server files.
- **Rules that apply:** onion; NFR-7.
- **Risk:** history query plan — index `(room, created_at DESC, id DESC)`.

### W12 — Chat publisher
- **Serves:** AC-15, AC-16, AC-21, [А16].
- **Do:** `chat/publisher.ts`: `publishMessages(room, msgs)` → `publisherOf(deps).publish('chat:world'|'chat:country', key, envelope)` per [П-3]; on settle (ok or failed) `markPublished`; on failure no retry and raise `chat/publish-failed` throttled to once a minute per node; `publishDeleted`, `publishSlowMode`. Add the additive `onSettled` to the batcher only if absent (to confirm, `realtime/batcher.ts:42-44,117`).
- **Files:** `server/src/chat/publisher.ts`, `server/src/realtime/batcher.ts` (conditional), `server/src/chat/faults.ts`.
- **Done means:** covered by W14.
- **Verify:** server files (includes existing batcher unit tests via related).
- **Rules that apply:** security (`realtime/**`); SPEC-06 batch limits (`REALTIME_MAX_BATCH_EVENTS`).
- **Risk:** batcher change affects every batched class — additive optional parameter only.

### W13 — Aggregated updates and ticker
- **Serves:** AC-16, AC-24, NFR-3.
- **Do:** `chat/updates.ts` dirty sets per room (Redis `SADD`/`SPOP`, memory fallback), `tick(now)` publishes one `update` per published dirty message with current counts; `chat/observers.ts` (empty list, [П-12]); chat ticker in `container.ts` `startProcessBackground` (250 ms, off in `test`), calling `updates.tick` and observers' `tick`; `flushNow()` for the door.
- **Files:** `server/src/chat/{updates,observers}.ts`, `server/src/container.ts`.
- **Done means:** covered by W14.
- **Verify:** server files.
- **Rules that apply:** onion; security (`container.ts`).
- **Risk:** ticker must not run in `test` (doors drive it) — mirror `startPresenceSampler` gating (`container.ts:971`).

### W14 — Ordering and batching integration test
- **Serves:** AC-15, AC-16, AC-21, AC-24.
- **Do:** `server/test/integration/chat-publish.int.test.ts` (Centrifugo up): second subscribed client receives within 1 s; a reaction in the same batch window and from a second deps instance (simulated second node) never yields `update` before `messages` for that id over 1 000 runs (in-process loop, fast clock); 500 reactions in 300 ms → one `update` per batch, final counts equal history; publish fault → message in history, one alarm row per minute, no second publish.
- **Files:** `server/test/integration/chat-publish.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file `chat-publish.int.test.ts`.
- **Rules that apply:** local-stack (serial, shared lock).
- **Risk:** flaky timing — assert order from the subscriber log, not wall time, except the ≤1 s case.

### P5 — Send route (Lane A, opus — idempotency, limits, moderation, ban/pass/profile composition)

### W15 — Send service
- **Serves:** AC-1, AC-3, AC-5, AC-10, AC-11, AC-12, AC-13, AC-14, AC-23, AC-26, AC-27, [А1], [А14], [А15].
- **Do:** `chat/service.ts` `send` per [П-4]; author = `authorIdOf(subject)` + nick/flag from profile (nick missing → `nick-required`; flag fallback `detectedFlag`); `badges:['pass']` iff `passes` says so now (stored, never recomputed); `verdict({kind:'message'})` `block`/`review` → `moderation:'hidden'`, returned to author, not enqueued; `replyTo {id, nick, excerpt: excerptOf(text)}` (import `excerptOf` rule — if only in `lib/chat/send.ts:72`, re-implement in `domain/chat/text.ts` with a shared test fixture); internal event `chat.reply` (`chat/events.ts`) once per new reply to another subject's message; DB write failure → `unavailable` `retryAfterMs: 5000`, nothing published; observers `onAccepted` after enqueue; no `toast` field ever.
- **Files:** `server/src/chat/{service,events}.ts`.
- **Done means:** covered by W18–W19.
- **Verify:** server files.
- **Rules that apply:** onion; NFR-7; NFR-8.
- **Risk:** moderation adds up to ~2.2 s (research §6) — NFR-1 measured with the AI fake without delay.

### W16 — Limits
- **Serves:** AC-6, AC-7, AC-8.
- **Do:** `chat/limits.ts`: room window per subject (Redis sorted set `chat:rooms:<subject>`, memory fallback) with `roomWindow` rule; slow mode per room (`chat_room_settings` ∨ config) with `retryAfterMs` to interval end; per-subject interval (Redis `SET NX PX`, memory fallback). `server/test/integration/chat-limits.int.test.ts` (test clock): 5 rooms ok / 6th `room-forbidden` / 1st `ok` / after 10 min 1 s ok; door-free slow setup through the store (door test in W38); 2 sends 1 s apart (guest and account) → `rate_limited` without reason; same with a Redis-down `FastStore`.
- **Files:** `server/src/chat/limits.ts`, `server/test/integration/chat-limits.int.test.ts`.
- **Done means:** int file green.
- **Verify:** server files; one int file `chat-limits.int.test.ts`.
- **Rules that apply:** NFR-8 (time from `deps.clock`).
- **Risk:** low.

### W17 — Route, rate row, idempotency row
- **Serves:** AC-9, AC-40, NFR-5.
- **Do:** `endpoints/chatSend.ts` (route row per [П-4]); rows `chat-send` in `registries/rateLimits.ts` (1 / 2 000 ms, `subject`, `memory`), `{method:'chat-send', retention:'chat'}` in `registries/idempotency.ts`, route in `registries/routes.ts`. `server/test/integration/chat-idempotency.int.test.ts`: same `clientId` twice (second with other text) → identical response, one row, one channel event; two parallel → one `ok`, one `conflict/in-progress`. Confirm the site's `clientId` (`components/chat/hooks/useChatSend.ts` ~65) stays ≤64 chars; if not, note it for P12.
- **Files:** `server/src/endpoints/chatSend.ts`, `server/src/registries/{routes,rateLimits,idempotency}.ts`, `server/test/integration/chat-idempotency.int.test.ts`.
- **Done means:** int file green; registry tests list the rows.
- **Verify:** server files; one int file `chat-idempotency.int.test.ts`.
- **Rules that apply:** security (endpoints), contract-conformance.
- **Risk:** idempotency store needs Redis — Redis down → `unavailable` (spec Module interactions).

### W18 — Send integration test
- **Serves:** AC-1, AC-2, AC-3, AC-5, AC-10, AC-11, AC-12, AC-13, AC-23 (reply half), AC-26, AC-27, NFR-5.
- **Do:** `server/test/integration/chat-send.int.test.ts`: normalisation, `author.id` passes `isAuthorId` and ≠ subject id, guest created without cookie; rooms `country:ZZ`, `region:US-CA`, `World` → `invalid-input`; reason order; ban (door `rights/ban` or in-process) → `banned`, no row; switch `chat:false` and `chatRooms {"country:UA":false}` → `chat-closed` only where closed; pass before/after/revoke → badges as AC-11 in history and channel; `lang` cases, AI fake records no call; moderation `block` then `review` → `hidden`, no event, absent for another viewer; reply excerpt for 150 chars; reply event 1 / repeat 0 / own 0; five `replyToId` not-found cases; 4.1 KB body → 413.
- **Files:** `server/test/integration/chat-send.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file `chat-send.int.test.ts`.
- **Rules that apply:** local-stack.
- **Risk:** long file — split into `chat-send.int.test.ts` and `chat-send-moderation.int.test.ts` if >400 lines.

### W19 — Faults, logs, rule source
- **Serves:** AC-14, AC-4, NFR-7.
- **Do:** `server/test/integration/chat-send-faults.int.test.ts`: DB-write fault → `unavailable`, `retryAfterMs` 5000, no event; log capture during sends contains no text, nick, subject id. `server/test/unit/chat-rule-source.test.ts`: no file under `server/src/{chat,domain/chat}` defines text limits or link regexes (imports `@time2fest/rules/text` only).
- **Files:** `server/test/integration/chat-send-faults.int.test.ts`, `server/test/unit/chat-rule-source.test.ts`.
- **Done means:** both green.
- **Verify:** server files; one int file `chat-send-faults.int.test.ts`.
- **Rules that apply:** NFR-7.
- **Risk:** low.

### P6 — History, react, remove (Lane A, opus — per-viewer fields vs broadcast, channel naming, aggregated reactions)

### W20 — History route
- **Serves:** AC-17, AC-18, AC-19, AC-40, AC-56, [А4], [А5].
- **Do:** `endpoints/chatHistory.ts` `GET /api/chat/rooms/:room/history` (not `subject:'required'`; `rateLimit:'chat-history'` 120/min `device`, `memory`); service `history` returns `{messages, viewerAuthorId?, channel}` [П-6]; headers `public, max-age=2` without session (byte-identical), `private, no-store` with session.
- **Files:** `server/src/endpoints/chatHistory.ts`, `server/src/chat/service.ts`, `server/src/registries/{routes,rateLimits}.ts`.
- **Done means:** covered by W23.
- **Verify:** server files.
- **Rules that apply:** security; contract-conformance.
- **Risk:** the public variant must not depend on the session cookie being present-but-invalid — treat invalid as anonymous.

### W21 — React route
- **Serves:** AC-10, AC-22, AC-23, AC-25, AC-40.
- **Do:** `endpoints/chatReact.ts` `POST /api/chat/react` (`subject:'required'`, `maxBodyBytes: 4096`, `rateLimit:'chat-react'` 30/60 s `subject` `memory`); service `react`: switch → `chat-closed`; target via `targets` → `not_found`; on/off idempotent by content; config `reactionsPerMin` in-service; mark dirty (W13).
- **Files:** `server/src/endpoints/chatReact.ts`, `server/src/chat/service.ts`, `server/src/registries/{routes,rateLimits}.ts`.
- **Done means:** covered by W23.
- **Verify:** server files.
- **Rules that apply:** security; contract-conformance.
- **Risk:** low.

### W22 — Remove route
- **Serves:** AC-10, AC-28, AC-29, AC-40.
- **Do:** `endpoints/chatRemove.ts` `DELETE /api/chat/messages/:id` (`subject:'required'`, `rateLimit:'chat-remove'` 30/60 s `subject` `memory`); own → `deleted_at` + one `deleted` event; repeat `ok`, no event; other's → `forbidden`; unknown → `not_found`; switch closed → `chat-closed`.
- **Files:** `server/src/endpoints/chatRemove.ts`, `server/src/chat/service.ts`, `server/src/registries/{routes,rateLimits}.ts`.
- **Done means:** covered by W23.
- **Verify:** server files.
- **Rules that apply:** security.
- **Risk:** low.

### W23 — History / react / remove integration test
- **Serves:** AC-10, AC-17, AC-18, AC-19, AC-22, AC-23, AC-25, AC-28, AC-29, AC-40, AC-56.
- **Do:** `server/test/integration/chat-history.int.test.ts` (seed 250 incl. hidden and deleted → 200 newest, hidden absent for others, deleted without text, counts current; `isMine`/`mine`; channel payload without viewer fields; headers; 121 calls/min → `rate_limited`; `channel` = `chat:<slug>_country.UA` in test class) and `server/test/integration/chat-react-remove.int.test.ts` (on,on,off → 1,1,0; unknown reaction → `invalid-input`; five not-found cases; 31st reaction `rate_limited` `retryAfterMs` > 0; delete cases; switch closed → three writes `chat-closed`, history `ok`).
- **Files:** `server/test/integration/{chat-history,chat-react-remove}.int.test.ts`.
- **Done means:** both green.
- **Verify:** one int file each, sequentially.
- **Rules that apply:** local-stack.
- **Risk:** low.

### P7 — System messages and "met" (Lane A, opus — moments action, lateness, idempotency by deterministic id)

### W24 — System-message interface
- **Serves:** AC-32, AC-51.
- **Do:** `chat/system.ts` [П-7]; unit test `server/test/unit/chat-system.test.ts` (each allowed kind publishes via a fake store/publisher; three refused kinds throw).
- **Files:** `server/src/chat/system.ts`, `server/test/unit/chat-system.test.ts`.
- **Done means:** test green.
- **Verify:** server files.
- **Rules that apply:** onion.
- **Risk:** low.

### W25 — Pure "met" grouping
- **Serves:** AC-33, EC-6.
- **Do:** `domain/chat/met.ts` `metMessages(group moments, catalog lookups)` → one World message with all countries (`{iso, gender}`, `eventIds`) and one per country room, `createdAt` = group instant, ids from `ids.ts`.
- **Files:** `server/src/domain/chat/met.ts`, `server/test/unit/chat-met.test.ts`.
- **Done means:** two zones with the same midnight → one World message with both sets; ids equal across calls.
- **Verify:** server files.
- **Rules that apply:** onion pure.
- **Risk:** `gender` source — same lookup the sim uses (`lib/chat-sim/simulator.ts:120-131` `fillSystem`) — to confirm the server catalog field.

### W26 — Moments row `chat-met`
- **Serves:** AC-33, AC-34, [А10].
- **Do:** `chat/met.ts` action per [П-8]; row in `registries/moments.ts` (`kinds:['event-stamp']`, `late:'always'`, `capability:'SPEC-15'`, lazy deps like `processRecorderDeps`); lateness >300 000 ms → journal + `chat/system-skipped`; retries publish the same ids (insert `DO NOTHING`).
- **Files:** `server/src/chat/met.ts`, `server/src/registries/moments.ts`.
- **Done means:** covered by W27.
- **Verify:** server files.
- **Rules that apply:** `registries/moments.ts:1-12` (one row, idempotent by `consequenceId`, time only from `group.now`).
- **Risk:** scheduler slowdown warning — keep the run O(rooms) with no per-subject reads.

### W27 — "Met" integration test
- **Serves:** AC-32, AC-33, AC-34.
- **Do:** `server/test/integration/chat-met.int.test.ts` (test clock; UTC+1): at 2026-12-31T23:00:15Z World gets one message with all UTC+1 countries, `country:DE` its own; ids equal across two runs; failure fault on first run then retry → one message per room; scheduler started at m + 6 min → no message, journal row, alarm row; scheduler group duration logged and ≤ the existing scheduler budget; `ChatMessage.toast` never set (grep in W34).
- **Files:** `server/test/integration/chat-met.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file `chat-met.int.test.ts`.
- **Rules that apply:** local-stack.
- **Risk:** low.

### P8 — Announcement slice and "time pending" (Lane A, opus — owner write surface with audit; event-patch subscriber conditions)

### W28 — Announcement service and endpoints
- **Serves:** AC-35, AC-36, NFR-6, [А11].
- **Do:** `chat/announcements.ts` (publish via `system.ts` to World, remove → deleted + event); `admin/chatEndpoints.ts` (owner-only, `announcementBody`, audit via `resolveActor`), registration in `admin/cmsEndpoints.ts`; text stored and published as plain text.
- **Files:** `server/src/chat/announcements.ts`, `server/src/admin/{chatEndpoints,cmsEndpoints}.ts`.
- **Done means:** covered by W29.
- **Verify:** server files.
- **Rules that apply:** owner-only via `cmsHttp.ts`; audit journal.
- **Risk:** low.

### W29 — Slice `33-chat` and test
- **Serves:** AC-35, AC-36.
- **Do:** `admin/{ChatSlice,ChatView}.tsx` (pattern `BansSlice`/`BansView`), strings in `admin/messages.ts`, row `33-chat` in `registries/adminSlots.ts`; `server/test/integration/chat-announcement.int.test.ts`: owner publish → World subscriber ≤3 s, audit row; 501 chars → `validation`; non-owner → `unauthorized`; `<b>x</b> https://a.b` stored literally; remove → `deleted` event, history `deleted: true`, audit row. Update `admin-slots.int.test.ts` slot list. Server build once (stop `serve` first).
- **Files:** `server/src/admin/{ChatSlice,ChatView}.tsx`, `server/src/admin/messages.ts`, `server/src/registries/adminSlots.ts`, `server/test/integration/{chat-announcement,admin-slots}.int.test.ts`.
- **Done means:** both int files green; server `next build` succeeds.
- **Verify:** server files; one int file each; in `server/`: `node scripts/lock.mjs --mode exclusive -- npx next build` (HEAVY, alone).
- **Rules that apply:** layout of admin slices follows existing slices (no new design).
- **Risk:** server build is heavy — never parallel with P12's checks.

### W30 — Time-pending rule and subscriber
- **Serves:** AC-37, AC-38, [А12].
- **Do:** `domain/chat/timePending.ts` pure decision [П-10]; `chat/timePending.ts` subscriber `chat-time-pending` (topic `event-patch.changed`, non-blocking), row in `registries/subscribers.ts`; publishes to the event's country room and World with ids from (event, version).
- **Files:** `server/src/domain/chat/timePending.ts`, `server/src/chat/timePending.ts`, `server/src/registries/subscribers.ts`, `server/test/unit/chat-time-pending.test.ts`.
- **Done means:** unit cases: moved at m − 30 min → publish; same moment, > 2 h before min(old,new), new moment passed, hidden → no publish.
- **Verify:** server files.
- **Rules that apply:** subscriber pattern `scheduler/recompute.ts`.
- **Risk:** low.

### W31 — Time-pending integration test
- **Serves:** AC-37, AC-38.
- **Do:** `server/test/integration/chat-time-pending.int.test.ts` (test clock, correction through `corrections/service.ts`): correction at m − 30 min → two messages; replay → none; second correction → two more; four negative cases → none.
- **Files:** `server/test/integration/chat-time-pending.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file.
- **Rules that apply:** local-stack.
- **Risk:** low.

### P9 — Subject data, ops delivery, static checks (Lane A, opus — subject-data erase/anonymise)

### W32 — Subject-data handler `chat`
- **Serves:** AC-39, [А17].
- **Do:** `chat/subjectData.ts` handler (export messages + reactions by `subject_id`; erase/anonymise → `author_deleted = true`, `author_id`/`nick`/`flag_code`/`badges` cleared, reactions deleted, affected messages marked dirty so counts update), retention text "30 днів після свята"; row in `registries/subjectData.ts` (sorted). `server/test/integration/chat-subject-data.int.test.ts` via `runSubjectDataInScope`: export lists both; after erase history shows `author.deleted`, counts decreased.
- **Files:** `server/src/chat/subjectData.ts`, `server/src/registries/subjectData.ts`, `server/test/integration/chat-subject-data.int.test.ts`.
- **Done means:** int file green; registry row present.
- **Verify:** server files; one int file.
- **Rules that apply:** FR-PLAT-13 pattern `presence/subjectData.ts`.
- **Risk:** EC-18 (Centrifugo history ≤300 s) accepted.

### W33 — Alarm delivery
- **Serves:** AC-41.
- **Do:** `server/test/integration/chat-alarms.int.test.ts`: `expectAlarmInTestChannel` (`server/test/support/expectAlarmInTestChannel.ts`) for `chat/publish-failed`, `chat/system-skipped`, `chat/unavailable` (>5 % `unavailable` sends in 1 min — raise logic in `chat/service.ts` counter).
- **Files:** `server/test/integration/chat-alarms.int.test.ts`, `server/src/chat/service.ts`.
- **Done means:** int file green.
- **Verify:** server files; one int file.
- **Rules that apply:** В6.
- **Risk:** low.

### W34 — Static checks: toasts, DeepSeek, wall clock
- **Serves:** AC-51, NFR-8, AC-32 (no `toast` producer).
- **Do:** `server/test/unit/chat-static.test.ts`: over `server/src/{chat,domain/chat}/**` and `lib/api/http/chat.ts` — no `toast-midnight`, no `kind: 'toast'`, no `.toast =`/`toast:` field writes, no `deepseek` (case-insensitive), no `Date.now()`.
- **Files:** `server/test/unit/chat-static.test.ts`.
- **Done means:** test green.
- **Verify:** server files.
- **Rules that apply:** В1, В4.
- **Risk:** the web file may not exist yet if P11 lags — the test skips a missing file with a note; P11's W41 re-runs it.

### P10 — Test doors (Lane A, opus — test doors, security-routed)

### W36 — Chat doors
- **Serves:** AC-52, [А21].
- **Do:** `test-doors/chat.ts`: `chat-seed {room, messages[{text, nick, flagCode, at, kind?, system?}]}` (inserts and publishes), `chat-slow {room, seconds}` (row + `slow-mode` event), `chat-flush {}` (batch flush, `updates.tick`, observers' `flush`), `chat-traffic {room, messages?, reactions?, messageId?, durationMs}` (scripted traffic for load and AC-24); `clearChatTables` + Redis `chat:*` keys for `reset`. Door bodies from `@time2fest/contracts/schemas`.
- **Files:** `server/src/test-doors/chat.ts`.
- **Done means:** covered by W38.
- **Verify:** server files.
- **Rules that apply:** contractChecks "Test doors": registered only with `T2F_ENV=test` and `T2F_TEST_DOORS=1`.
- **Risk:** door deps via `Object.create` — use the shared chat root (W11).

### W37 — Registry, reset, counts
- **Serves:** AC-52.
- **Do:** import into `test-doors/registry.ts`, `reset` calls `clearChatTables`; header 36 → 40; update `test/unit/doors-gating.test.ts:105-106`, `test/e2e/doors-404.e2e.ts:72-73` (+ `DOORS`), `test/integration/streams-doors.int.test.ts:109-111`.
- **Files:** `server/src/test-doors/registry.ts`, `server/test/unit/doors-gating.test.ts`, `server/test/e2e/doors-404.e2e.ts`, `server/test/integration/streams-doors.int.test.ts`.
- **Done means:** counts 40 in four places.
- **Verify:** server files; one int file `streams-doors.int.test.ts`.
- **Rules that apply:** security (test doors).
- **Risk:** low.

### W38 — Doors test
- **Serves:** AC-52, AC-7 (door half).
- **Do:** `server/test/integration/chat-doors.int.test.ts`: each door works in `test`; after `reset` chat tables empty and `chat:*` keys gone; `chat-slow {room, seconds:15}` + two sends 5 s apart → `slow-mode`, `retryAfterMs` ≈ 10000. 404 outside `test` is proven by the production e2e (conductor in L).
- **Files:** `server/test/integration/chat-doors.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file.
- **Rules that apply:** local-stack.
- **Risk:** low.

### P11 — Web http adapter (Lane B, sonnet — adapter by recipe)

### W39 — `createHttpChat`
- **Serves:** AC-43, AC-56, [А18].
- **Do:** `lib/api/http/chat.ts` by recipe `lib/api/http/passport.ts`: `CHAT_URLS`; `history` (stores `channel` and `viewerAuthorId` per room; marks own by `viewerAuthorId`; keeps own reactions locally from `react` answers), `peekRoom`, `subscribeRoom` (subscribes only to the server's `channel`, guard-filtered `ChatEvent`s, ref-counted), `connection`, `slowModeSeconds` (last `slow-mode` event), `send`, `react`, `remove`, `checkNick` (existing route), `takenNickHints` (`[]`); `report`, `translate`, `authorPath` delegate to the sim implementation in the integration build (`createSimChat()` subset; production http build cuts sim — `simEntry.disabled.ts`, to confirm the delegate is test-build only).
- **Files:** `lib/api/http/chat.ts`.
- **Done means:** covered by W42.
- **Verify:** web files.
- **Rules that apply:** frontend-seam §6.0 recipe; zod-free guards; `credentials:'include'`.
- **Risk:** sim delegate must not pull sim into the prod http bundle — if it would, `report`/`translate` return `unavailable` in prod http and sim only when `NEXT_PUBLIC_ENV=test`.

### W40 — Connection and resync
- **Serves:** AC-20, AC-44.
- **Do:** in `lib/api/http/chat.ts`: `onResync` → re-read history → one `snapshot`; history `unavailable`/`network` or transport disconnected ≥10 s (site clock) → `onConnection('unavailable')`; recovery → `ok`.
- **Files:** `lib/api/http/chat.ts`.
- **Done means:** covered by W42.
- **Verify:** web files.
- **Rules that apply:** time-machine safe (site clock, no raw timers beyond the transport's).
- **Risk:** low.

### W41 — Switch the domain and bundle checks
- **Serves:** AC-43, AC-50.
- **Do:** add `'chat'` to `HTTP_DOMAINS` (`lib/api/http/domains.ts:7`); factory `chat: () => createHttpChat({ transport: realtimeLoader })` in `lib/api/http/index.ts` (full import path like passport if prelaunch aliasing requires); update `tests/unit/api/integration-build.test.tsx` (lists `chat` as http); confirm the demo build (`pnpm build`, sim mode) still serves `chat` from sim; re-run `server/test/unit/chat-static.test.ts`.
- **Files:** `lib/api/http/{domains,index}.ts`, `tests/unit/api/integration-build.test.tsx`.
- **Done means:** `tests/unit/api/realtime-boundary.test.ts` green; `node scripts/check-bundle.mjs out-verify` (after `npx cross-env NEXT_DIST_DIR=out-verify next build`) green without `--allow-realtime`; `pnpm build:prelaunch:domain && pnpm check:prelaunch` green; demo build prints `chat` as sim.
- **Verify:** web files; the three builds/checks above, one at a time (HEAVY).
- **Rules that apply:** AC-50; `check-bundle.mjs` not edited.
- **Risk:** prelaunch alias — if `check:prelaunch` flags the chat adapter, alias `@/lib/api/http/chat` to a no-API stub as done for auth/profile/passport (`next.config.ts:89-93`).

### W42 — Adapter unit tests and sim parity
- **Serves:** AC-20, AC-43, AC-44, AC-49 (sim half), AC-56.
- **Do:** `tests/unit/api/chat-http.test.ts` (fake fetch + fake transport): every method; subscribes to the history `channel` only; `onResync` → one history call, one `snapshot`; unavailable after 10 s; own marking by `viewerAuthorId`. **W42a:** `lib/api/sim/chat.ts` + `lib/chat/send.ts`: sim produces `room-forbidden` (6th room in 10 min) and the reaction limit with `CHAT_DEFAULTS`; extend `tests/unit/api/chat-sim.test.tsx`.
- **Files:** `tests/unit/api/chat-http.test.ts`, `lib/api/sim/chat.ts`, `lib/chat/send.ts`, `tests/unit/api/chat-sim.test.tsx`.
- **Done means:** tests green; demo behaviour unchanged except the two limits.
- **Verify:** web files.
- **Rules that apply:** contract-conformance §2.
- **Risk:** sim room limit counts rooms the user writes to, not watches — no effect on normal demo use.

### P12 — Site rendering and states (Lane B, sonnet — i18n strings and existing states)

### W43 — `announcement`, `time-pending`, deleted author
- **Serves:** AC-46, AC-47, AC-48, NFR-6, NFR-9, DR-4.
- **Do:** `components/chat/parts/Message.tsx` (`:277-358` system branch, regular author `:363-366`): `announcement` — 1 px `highlight` frame, `highlight-tint` background, Time2Fest mark, caption `chat.announcementCaption`, plain text, no author/flag/reactions/menu (per `docs/site/chat.md:180-189`, existing tokens only); `time-pending` — same look as "met", `chat.timePending` with country name via `eventId` → country lookup (as `country-midnight`), unknown event → render nothing; `author.deleted` — word `chat.deletedAuthor`, no flag/badge, nick not clickable. New rows join the existing `role="log"` live region; no new announcer.
- **Files:** `components/chat/parts/Message.tsx`.
- **Done means:** covered by W45.
- **Verify:** web files.
- **Rules that apply:** layout-fidelity §1 (no new tokens, no CSS-module edits beyond using existing classes); react-best-practices.
- **Risk:** look must match board `pdz-06-07-chat-announcement` — compare in W50.

### W44 — Switch and refusal states
- **Serves:** AC-45, DR-5, [А8].
- **Do:** read `isEnabled(useSiteState().switches, {kind:'room', room})` where `available` is computed (`components/chat/hooks/useChatPanelRoom.ts:31`) → existing "Чат тимчасово недоступний" state; `useChatSend.ts:68-90`: `chat-closed` → same state, `banned` and `room-forbidden` → existing "Не надіслано" line, text kept in composer.
- **Files:** `components/chat/hooks/useChatPanelRoom.ts`, `components/chat/hooks/useChatSend.ts`.
- **Done means:** covered by W45.
- **Verify:** web files.
- **Rules that apply:** existing states only (В7); drawers untouched (В3).
- **Risk:** `useChatPanelRoom.ts` is touched again in P16 (quiet) — sequential.

### W45 — Component tests
- **Serves:** AC-45, AC-46, AC-47, AC-48, NFR-6.
- **Do:** `tests/unit/us4/chat-system-kinds.test.tsx` (4 locales: announcement caption, literal `<b>x</b> https://a.b`, time-pending country name, unknown event → nothing, deleted author word, nick click opens nothing); `tests/unit/us4/chat-states.test.tsx` (switch off → unavailable; `chat-closed`; `banned`/`room-forbidden` → "not sent", text kept).
- **Files:** `tests/unit/us4/{chat-system-kinds,chat-states}.test.tsx`.
- **Done means:** tests green.
- **Verify:** web files.
- **Rules that apply:** react-testing-library.
- **Risk:** low.

### W46 — Strings in 4 locales
- **Serves:** NFR-10, AC-46, AC-47, AC-48.
- **Do:** `messages/{uk,en,es,fr}.json` keys `chat.announcementCaption` («Time2Fest · оголошення» / «Time2Fest · announcement» / «Time2Fest · anuncio» / «Time2Fest · annonce»), `chat.timePending` («{country} · час уточнюється» / «{country} · time to be confirmed» / «{country} · hora por confirmar» / «{country} · heure à confirmer»), `chat.deletedAuthor` («видалений» / «deleted» / «eliminado» / «supprimé»); `tests/unit/i18n/chat-keys.test.ts` — the `chat` namespace has the same keys in all four files.
- **Files:** `messages/{uk,en,es,fr}.json`, `tests/unit/i18n/chat-keys.test.ts`.
- **Done means:** test green.
- **Verify:** web files.
- **Rules that apply:** exact captions from AC-46/47/48.
- **Risk:** low.

### P13 — Contract suite (Lane B, sonnet)

### W47 — `chat` suite
- **Serves:** AC-49.
- **Do:** `tests/contract/chat.suite.ts` (`describeDomain('chat', makeService, ctx)`; pattern `passport.suite.ts:5-39`): `history`, `subscribeRoom` (http: via history `channel`; pushes skipped when `transport: null`), `send` with every AC-3 reason and AC-6, idempotency, `react` limit, `remove`; server-only time cases skipped on sim by `ctx` flag; `tests/unit/api/chat-contract.test.ts` (sim half); `tests/contract/chat.http.test.ts` (doors `reset`, `clock`, `rights-*`, `moderation`, `site`, `chat-slow`, `chat-seed`; cookie jar as `passport.http.test.ts:8-37`).
- **Files:** `tests/contract/{chat.suite,chat.http.test}.ts`, `tests/unit/api/chat-contract.test.ts`.
- **Done means:** sim half green.
- **Verify:** web files; `node scripts/contract-run.mjs --sim-only`.
- **Rules that apply:** contract-conformance §2.
- **Risk:** low.

### W48 — Both columns green
- **Serves:** AC-49, AC-42 (behaviour).
- **Do:** serve the worktree server; run the contract run; fix data/adapter mismatches only (never the suite's expectations to fit one side).
- **Files:** none new (fixes go to P11 files or the suite, reported).
- **Done means:** `chat` green in sim and http columns.
- **Verify:** contract run.
- **Rules that apply:** contract-conformance §5.
- **Risk:** `serve` is HEAVY — alone.

### P14 — Integration-build e2e and board re-shoot (Lane B, sonnet)

### W49 — `build:int`
- **Serves:** enables AC-44, AC-45, AC-53.
- **Do:** `pnpm build:int`; confirm it prints `chat` among http domains.
- **Files:** none.
- **Done means:** build succeeds with `chat` = http.
- **Verify:** `pnpm build:int` (HEAVY, alone).
- **Rules that apply:** local-stack.
- **Risk:** disk space on D — check free space first (root `CLAUDE.md`).

### W50 — Layout fidelity
- **Serves:** AC-46, AC-47, AC-53.
- **Do:** skill `layout-fidelity` §4 on `05-chat-room`, `14-world`, `14-sys-midnight`, `pdz-06-07-chat-announcement` (and `pdz-07` time-pending state if its id exists in the manifest) at `d1520` and `p390`; state via doors `chat-seed`, `clock`; fix data/adapter/fixture/mask only; report table per skill §7.
- **Files:** `scripts/boards/{http-seeds.mjs,masks.json}` only if a seed mapping or mask is needed.
- **Done means:** every board ≤0.1 % or triaged non-`layout`.
- **Verify:** `node scripts/boards/snapshot.mjs …` + `node scripts/boards/compare-live.mjs …` per skill (one capture at a time).
- **Rules that apply:** layout-fidelity §1 (never change layout), §6 thresholds.
- **Risk:** the announcement board is a canvas board — if no live shot exists, report "not run (no live reference)" for the conductor.

### W51 — e2e
- **Serves:** AC-44, AC-45, NFR-9.
- **Do:** `tests/e2e/server-clock/chat-http.spec.ts`: chat routes intercepted (`page.route('**/api/chat/**')` → 503 / abort) and WebSocket closed → country page plays video (muted) and counts down, chat shows the unavailable state; release → `ok`; door `site` `chat:false` → unavailable on home and country page without reload; `room-forbidden` after 5 rooms → "not sent", text kept; axe on the chat with announcement and time-pending rows, no violations; at most one polite announcement per 30 s.
- **Files:** `tests/e2e/server-clock/chat-http.spec.ts`.
- **Done means:** spec green.
- **Verify:** http e2e `--project=server-clock`.
- **Rules that apply:** videos muted.
- **Risk:** low.

### P15 — Load scripts (Lane A, sonnet — k6 by pattern)

### W52 — k6 scenarios
- **Serves:** NFR-1, NFR-2, NFR-3, NFR-4 (scripts; measurements by the conductor in L).
- **Do:** `server/load/chat/{send,traffic,history}.js` (20 sends/s 60 s; 1 000 msg/min with 1 000 subscribers via `chat-traffic`; 10 000 reactions/min publication counter; history 50 req/s) and scenario `chat` in `server/scripts/k6.mjs`; one smoke run (10 s).
- **Files:** `server/load/chat/{send,traffic,history}.js`, `server/scripts/k6.mjs`.
- **Done means:** smoke run completes; thresholds encoded per NFR.
- **Verify:** `node scripts/k6.mjs chat --smoke` in `server/` (to confirm flag name in `k6.mjs:34-39`).
- **Rules that apply:** loopback only.
- **Risk:** low.

### P16 — Greetings counter, isolated behind `T2F_CHAT_CONFIG.greetingsCounter.enabled` (Lane A then B, opus — per-minute aggregation with deterministic ids across nodes)

Nothing outside this phase imports its files. Switching it off = `greetingsCounter.enabled: false`; deleting it = remove the `greetings-counter` row from `server/src/chat/observers.ts`, the files below, and revert `lib/chat/quiet.ts` / `useChatPanelRoom.ts` / `chat-settings.test.tsx` to their P15 state.

### W53 — Pure counting rule
- **Serves:** AC-30, AC-31.
- **Do:** `server/src/domain/chat/greetings.ts`: `greetingKey(text)` (lower case, no punctuation and emoji, ≤ `maxLen`), `inSpan(room, at, midnights, cfg)` (country room: 10 min after its country's midnight; World: any midnight), `counterFor(counts, threshold)` → `count` = identical messages from the 4th on, `flagCodes` ≤5, excludes pass authors.
- **Files:** `server/src/domain/chat/greetings.ts`, `server/test/unit/chat-greetings.test.ts`.
- **Done means:** 10 identical in 60 s → `count: 7`; pass author not counted; outside span → nothing.
- **Verify:** server files.
- **Rules that apply:** onion pure; NFR-8.
- **Risk:** low.

### W54 — Observer and minute publication
- **Serves:** AC-30, AC-31.
- **Do:** `server/src/chat/greetings.ts` observer: `onAccepted` increments Redis `chat:gc:<room>:<minute>:<key>` (memory fallback) when enabled and in span; `tick(now)` / `flush(now)` closes finished minutes and publishes `greetings-counter` via `system.ts` with id `gc:<room>:<minute>` (insert `DO NOTHING` → one per room per minute across nodes), `eventId` = last midnight event of the room; flag off → no-op. Add its row to `server/src/chat/observers.ts`. Regular messages are never hidden or delayed.
- **Files:** `server/src/chat/greetings.ts`, `server/src/chat/observers.ts`.
- **Done means:** covered by W55.
- **Verify:** server files.
- **Rules that apply:** [П-12]; one row only.
- **Risk:** minute boundary on the test clock — `chat-flush` door closes the minute.

### W55 — Counter integration test
- **Serves:** AC-30, AC-31.
- **Do:** `server/test/integration/chat-greetings.int.test.ts` (test clock): 10 identical "з новим роком" in 60 s after UA midnight in `country:UA` → 10 regular events and history entries for everyone + one counter `count: 7` after `chat-flush`; outside the 10-min span → 10 regular, no counter; pass holder's identical greeting not counted; `greetingsCounter.enabled: false` → no counter rows.
- **Files:** `server/test/integration/chat-greetings.int.test.ts`.
- **Done means:** int file green.
- **Verify:** one int file.
- **Rules that apply:** local-stack.
- **Risk:** low.

### W56 — Site: counter only for pass + quiet
- **Serves:** AC-31a.
- **Do:** `lib/chat/quiet.ts`: `isQuietHidden` no longer hides `greetings-counter` (quiet mode shows it, still hides banal greetings); add `isCounterRow(m)`; `quietHiddenCount` counts only hidden greetings (adjust its comment). `components/chat/hooks/useChatPanelRoom.ts:42-50`: `quiet` (= `useChatPref('quiet')`, already pass-gated via `effectivePref`) → filter `isQuietHidden`; not quiet → filter out counter rows only. Update `tests/unit/us4/chat-settings.test.tsx:85-87` to the new rule.
- **Files:** `lib/chat/quiet.ts`, `components/chat/hooks/useChatPanelRoom.ts`, `tests/unit/us4/chat-settings.test.tsx`.
- **Done means:** covered by W57.
- **Verify:** web files.
- **Rules that apply:** frontend-ui-architecture (hook); no layout change.
- **Risk:** visible change in demo/sim (counter disappears for non-pass viewers) — Spec follow-up 5; conductor re-shoots `14-sys-midnight` in L.

### W57 — AC-31a unit tests
- **Serves:** AC-31a.
- **Do:** `tests/unit/us4/greetings-quiet.test.tsx`: (1) viewer without pass: 10 identical greetings + one counter row → all 10 visible, no counter; (2) viewer with pass and quiet on → counter visible, banal greetings hidden; (3) pass without quiet → like (1).
- **Files:** `tests/unit/us4/greetings-quiet.test.tsx`.
- **Done means:** tests green.
- **Verify:** web files.
- **Rules that apply:** react-testing-library.
- **Risk:** low.

### P17 — Docs (Lane B, sonnet)

### W59 — Gotchas
- **Serves:** AC-54 (repo part).
- **Do:** `docs/knowledge/gotchas.md` section «Чат (SPEC-15, <date>)» (Ukrainian), only facts met in this wave (e.g. `published_at` gate for `update`, test-class channel prefix comes from history, `event-stamp` row for "met" with in-run lateness, batcher `onSettled` if added, observers extension point).
- **Files:** `docs/knowledge/gotchas.md`.
- **Done means:** entries present, one line fact + remedy each.
- **Verify:** manual (conductor).
- **Rules that apply:** skill `docs-sync`.
- **Risk:** low.

### W60 — Docs patch for root docs
- **Serves:** AC-54.
- **Do:** write `C:/Users/ADMIN/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/side-session-notes/local_359ad0f2-bcef-4e10-835b-0930d88a93eb/spec-15/docs-patch.md` (Ukrainian): `docs/backend/frontend-seam.md` §3.3 and §3.11 (routes [А2], `chat` on http in integration/rehearsal builds only, events, reasons); `docs/site/chat.md` «Код», «Відомі межі», states 6–7 now on site, greetings counter only in quiet mode with pass (AC-31a); `docs/backend/alarms.md` (three `chat/*` codes); `docs/backend/code-map.md` (`server/src/chat/**`, `domain/chat/**`, endpoints, doors, slice `33-chat`); `docs/backend/README.md` command rows (int files `chat-*`, k6 scenario `chat`, `T2F_CHAT_CONFIG`); `specs/002-backend/waves.md` hand-offs — SPEC-16 (`review` → «утримано», reports, translate, `authorPath` wiring, slow-mode slice, public chat build — owner [Q2]; **"chat drawers move up — owner to decide, not done in SPEC-15"**), SPEC-18 (as applicable to chat data/consumers — to confirm the card), SPEC-19 (`rating-leader` via `publishSystem`, `chat.reply` event), SPEC-22 (edge cache of public history `max-age=2`), SPEC-23 (30 k scale, `presence.*` metrics); one `docs/process.md` line; Spec follow-ups 1–7 for the orchestrator.
- **Files:** the side-notes file (outside the repo).
- **Done means:** orchestrator compares with route rows, ops rows and `HTTP_DOMAINS` (manual).
- **Verify:** manual (orchestrator).
- **Rules that apply:** root docs changed only by the orchestrator.
- **Risk:** low.

(W35 and W58 are intentionally unused ids.)

## Execution

Single conductor; each dispatch is `sdd-engineering:implementer` with this plan's path, the phase id and `model` from the table; ~80 tool calls; out of budget → `PARTIAL` with the tree green after the last finished item. The conductor commits after each phase. Every phase ends with its targeted checks only; the full `verify` runs once in L (conductor).

| Lane / phase | Executor | Model | Work items | Files (disjoint across a parallel pair) | Depends on | Parallel with | Isolation |
|---|---|---|---|---|---|---|---|
| P1 — contracts, vocab (B) | implementer | sonnet | W1–W3 | `packages/contracts/src/{chat,chat.schemas,chatGuard,schemas,index}.ts`, `packages/contracts/test/chat.test.ts`, `lib/api/contracts/chat.ts`, `lib/data/types.ts`, `tests/unit/api/seam-vocabulary.test.ts`, `scripts/contract-surface.baseline.json` | — | — | unit only |
| P2 — migration, ports, config, ops row (A) | implementer | sonnet | W4–W7 | `server/src/migrations/**`, `server/src/chat/ports.ts`, `server/src/registries/{env,ops}.ts`, `server/src/domain/chat/config.ts`, `server/test/unit/chat-config.test.ts`, `server/test/integration/chat-schema.int.test.ts` | P1 | — | generator alone; migcheck DB |
| P3 — pure rules (A) | implementer | sonnet | W8–W10 | `server/src/domain/chat/{text,rooms,sendDecision,targets,lang,roomWindow,ids}.ts`, `server/test/unit/chat-{text-rooms,send-decision,lang-window}.test.ts` | P2 | — | unit only |
| P4 — store, publisher, ordering (A) | implementer | **opus** — realtime batching, cross-node `update` ordering | W11–W14 | `server/src/chat/{store,publisher,updates,observers,faults}.ts`, `server/src/endpoints/deps.ts`, `server/src/realtime/batcher.ts` (conditional), `server/src/container.ts`, `server/test/integration/chat-publish.int.test.ts` | P3 | — | shared lock; Centrifugo up |
| P5 — send route (A) | implementer | **opus** — idempotency, limits with Redis-down fallback, moderation/ban/pass composition | W15–W19 | `server/src/chat/{service,events,limits}.ts`, `server/src/endpoints/chatSend.ts`, `server/src/registries/{routes,rateLimits,idempotency}.ts`, `server/test/integration/chat-{limits,idempotency,send,send-faults}.int.test.ts`, `server/test/unit/chat-rule-source.test.ts` | P4 | — | shared lock |
| P6 — history, react, remove (A) | implementer | **opus** — per-viewer fields vs broadcast, channel name, aggregated reactions | W20–W23 | `server/src/endpoints/{chatHistory,chatReact,chatRemove}.ts`, `server/src/chat/service.ts`, `server/src/registries/{routes,rateLimits}.ts`, `server/test/integration/chat-{history,react-remove}.int.test.ts` | P5 | — | shared lock |
| P7 — system interface, "met" (A) | implementer | **opus** — moments action, lateness, idempotent ids | W24–W27 | `server/src/chat/{system,met}.ts`, `server/src/domain/chat/met.ts`, `server/src/registries/moments.ts`, `server/test/unit/chat-{system,met}.test.ts`, `server/test/integration/chat-met.int.test.ts` | P6 | P11 | shared lock |
| P11 — web http adapter (B) | implementer | sonnet | W39–W42 | `lib/api/http/{chat,domains,index}.ts`, `lib/api/sim/chat.ts`, `lib/chat/send.ts`, `tests/unit/api/{chat-http.test.ts,integration-build.test.tsx,chat-sim.test.tsx}` | P1 (+ P6 routes for live checks) | P7 | unit; builds in W41 HEAVY — not while P7's int file runs |
| P8 — announcement slice, time pending (A) | implementer | **opus** — owner write surface with audit; event-patch subscriber conditions | W28–W31 | `server/src/chat/{announcements,timePending}.ts`, `server/src/domain/chat/timePending.ts`, `server/src/admin/{chatEndpoints,cmsEndpoints,messages}.ts`, `server/src/admin/{ChatSlice,ChatView}.tsx`, `server/src/registries/{adminSlots,subscribers}.ts`, `server/test/unit/chat-time-pending.test.ts`, `server/test/integration/{chat-announcement,admin-slots,chat-time-pending}.int.test.ts` | P7 | P12 | shared lock; server build HEAVY once, alone |
| P12 — site rendering, states, i18n (B) | implementer | sonnet | W43–W46 | `components/chat/parts/Message.tsx`, `components/chat/hooks/{useChatPanelRoom,useChatSend}.ts`, `messages/{uk,en,es,fr}.json`, `tests/unit/us4/{chat-system-kinds,chat-states}.test.tsx`, `tests/unit/i18n/chat-keys.test.ts` | P1, P11 | P8 | unit only |
| P9 — subject data, alarms, static (A) | implementer | **opus** — subject-data erase/anonymise | W32–W34 | `server/src/chat/subjectData.ts`, `server/src/registries/subjectData.ts`, `server/src/chat/service.ts`, `server/test/integration/chat-{subject-data,alarms}.int.test.ts`, `server/test/unit/chat-static.test.ts` | P8 | — | shared lock; fake Telegram |
| P10 — test doors (A) | implementer | **opus** — test doors (security-routed) | W36–W38 | `server/src/test-doors/{chat,registry}.ts`, `server/test/unit/doors-gating.test.ts`, `server/test/e2e/doors-404.e2e.ts`, `server/test/integration/{streams-doors,chat-doors}.int.test.ts` | P9 | — | shared lock |
| P13 — contract suite (B) | implementer | sonnet | W47, W48 | `tests/contract/{chat.suite,chat.http.test}.ts`, `tests/unit/api/chat-contract.test.ts` | P10, P11, P12 | — | http column needs `serve` (HEAVY) |
| P14 — build:int, fidelity, e2e (B) | implementer | sonnet | W49–W51 | `tests/e2e/server-clock/chat-http.spec.ts`, `scripts/boards/{http-seeds.mjs,masks.json}` (only if needed) | P13 | — | `build:int` + `serve` + capture HEAVY, alone |
| P15 — load scripts (A) | implementer | sonnet | W52 | `server/load/chat/*.js`, `server/scripts/k6.mjs` | P10 | P14 (files disjoint; k6 smoke only after P14's capture finishes) | k6 smoke |
| P16 — greetings counter (A→B, isolated) | implementer | **opus** — per-minute aggregation, deterministic id across nodes, flag | W53–W57 | `server/src/domain/chat/greetings.ts`, `server/src/chat/{greetings,observers}.ts`, `server/test/unit/chat-greetings.test.ts`, `server/test/integration/chat-greetings.int.test.ts`, `lib/chat/quiet.ts`, `components/chat/hooks/useChatPanelRoom.ts`, `tests/unit/us4/{chat-settings,greetings-quiet}.test.tsx` | P14, P15 | — | shared lock |
| P17 — docs (B) | implementer | sonnet | W59, W60 | `docs/knowledge/gotchas.md`, side-notes `spec-15/docs-patch.md` | P16 | — | text only |
| L — integration pass | conductor | — | — | none | P17 + rebase on master | — | full `verify.yml`-equivalent once; migration-safety check 5 after rebase; production doors-404 e2e; k6 `chat` (NFR-1…4); `layout-fidelity` re-shoot of `14-sys-midnight` after P16; `security-reviewer`, architecture review; merge, push |

Order: P1 → P2 → P3 → P4 → P5 → P6 → (P7 ∥ P11) → (P8 ∥ P12) → P9 → P10 → P13 → (P14 ∥ P15) → P16 → P17 → L. Files touched by several Lane-A phases (`registries/routes.ts`, `rateLimits.ts`: P5, P6; `chat/service.ts`: P5, P6, P9; `chat/observers.ts`: P4, P16; `useChatPanelRoom.ts`: P12, P16) are sequential by construction; no file appears in both members of a parallel pair (P7/P11, P8/P12, P14/P15 checked). 17 phases: 8 opus (P4–P10, P16), 9 sonnet. At most two implementers at once and never two HEAVY processes (builds, `serve`, capture, server `next build`) at once; int files serialize on the shared lock, one file per command.

## Verification plan
| Command | Directory | Passing means |
|---|---|---|
| server files (per item) | `server/` | tsc, eslint, related unit tests green |
| contracts files + `node ../../scripts/contract-surface.mjs --check` | `packages/contracts/` | compiles, tests green, surface additive |
| web files (per item) | repo root | tsc, eslint, related unit tests green |
| one int file (per listed file) | `server/` | green under the shared lock |
| migcheck + `node scripts/verify-schema.mjs` | `server/` | up/down/up clean; schema check green |
| server build (once, W29) | `server/` | `next build` succeeds |
| `npx cross-env NEXT_DIST_DIR=out-verify next build && node scripts/check-bundle.mjs out-verify`; `pnpm build:prelaunch:domain && pnpm check:prelaunch` (W41) | repo root | no centrifuge / `/api/_test/` in the central bundle; prelaunch check green |
| contract run (server served) | repo root | `chat` green on sim and http |
| `pnpm build:int` + layout-fidelity capture/compare (W49–W50) | repo root | boards within thresholds or triaged non-`layout` |
| http e2e `chat-http.spec.ts` `--project=server-clock` (W51) | repo root | green |
| k6 `chat` smoke (W52) | `server/` | completes |
| Full `verify` (config `full` per package) | per config | once, in L only — not in any phase |

## Assumptions
- Raw SQL tables on the rights pool instead of Payload collections [П-1]; indexes created with the empty tables (migration-safety check 8 justified).
- `update` ordering across nodes via the `published_at` gate and a dirty-set ticker [П-3]; same-process order via the batcher FIFO.
- Configurable limits are enforced in the service from `T2F_CHAT_CONFIG`; rate-limit rows (static) are the outer guard at default values [П-4], [П-5].
- "Met" uses the `event-stamp` kind (m + 15 s) with `late:'always'` and in-run lateness [П-8].
- Announcements are journaled through the existing admin audit, no new collection [П-9].
- Fault injection in int tests via ports, no extra door [П-11]; e2e faults via Playwright interception.
- The observers list is the only coupling point of the greetings counter [П-12].
- `report`, `translate`, `authorPath` in the integration build come from sim [А18]; production http builds never include sim.

## Open questions
(none — spec gaps are listed under Spec follow-ups and are planned as written)

## Research used
- `…/side-session-notes/…/spec-15/research-code.md` — repo facts with file:line (seam, sim, http recipe, suites, server patterns, registries, realtime, site UI, toasts).
- Planner reads: `docs/specs/SPEC-15-chat.md` (whole; Q1 update lines `:29,45,188-194`), `.claude/sdd-engineering.json`, `docs/plans/SPEC-14-passport.plan.md` (header, decisions, Execution, sample items), `D:/Work/Pets/Time2Fest/docs/backend/sdd-routing.md` §1–2, §5–7, project skills `contract-conformance`, `local-stack`, `migration-safety`, `layout-fidelity`, `seed-and-fixtures`, `server/src/registries/{moments,adminSlots,subjectData,rateLimits}.ts`, `server/src/registries/env.ts:130-150`, `server/src/scheduler/ports.ts:95-140`, `packages/rules/src/time/{season,constants}.ts` (`event-stamp` = m + `STAMP_DELAY`), `server/src/realtime/batcher.ts` (exports), door count assertions, `lib/api/http/index.ts:1-35`, `playwright.http.config.ts:40-70`, `components/chat/parts/Message.tsx:330-366`, `lib/chat/quiet.ts`, `components/chat/hooks/useChatPanelRoom.ts:30-52`, `docs/knowledge/gotchas.md` (head).

## Rollback / blast radius
- Revert the branch: the migration only adds three tables; `down` drops them; SPEC-13a rollback swaps the image and never runs `down`.
- Behaviour changes: new routes `/api/chat/{send,react,messages/:id,rooms/:room/history}`, `/cms-api/chat/announcements`; a 250 ms chat ticker per server process; moments row `chat-met` at every `event-stamp` instant; subscriber on `event-patch.changed`; `chat` on http only in integration/rehearsal builds (demo and prod stay on sim); site renders `announcement`, `time-pending`, deleted authors, switch/refusal states; greetings counter rows visible only to pass + quiet viewers (also in sim/demo). Greetings counter can be switched off by config without a deploy of code.
- Shared local resources: shared Centrifugo/Redis/Postgres with worktree prefixes; no exclusive tests in this wave.
