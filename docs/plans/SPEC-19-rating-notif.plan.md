# Implementation plan: Rating and notifications — server notifications with financial and "set up your account" items, account on pass purchase, prelaunch switch-over (part A); show rating, stamp/goal/streak/reply notifications, reminder mails (part B) (SPEC-19)

**Route** — A (spec-driven).
**Requirements source** — `spec-19/SPEC-19-rating-notif.md` (side-session notes folder; Status: approved-with-defaults; 0 `[NEEDS CLARIFICATION]` markers; OQ-1…OQ-3 carry defaults already applied in AC-52, AC-59 and Non-goals). AC-1…AC-63, EC-1…EC-18, NFR-1…NFR-11, owner decisions В1–В10, session decisions [А1]–[А19]. In the repo it becomes `docs/specs/SPEC-19-rating-notif.md`; this plan becomes `docs/plans/SPEC-19-rating-notif.plan.md`. Research digest: `spec-19/research.md` (cited as "digest §A…§E").
**Owner decision 2026-12-02 (via the orchestrator) — guest purchase = sign-in inside the checkout card.** Spec AC-21…AC-27 are **dropped** and replaced by `spec-19/acs-purchase-A.md` (AC-21, AC-21a…c, AC-22…AC-27, AC-27a, same numbers, all `[A]`). Dropped with them: [А7]–[А10], `accountNotice: 'sign-in'` and the sign-in strip (AC-28/AC-29 `'sign-in'` case), the guest-upgrade part of AC-30, EC-1/2/3/5/7/18, US-4, DR-2…DR-4, OQ-3 as worded. Everything about how a buyer gets an account is isolated in phase group **«A-purchase»** (AP1–AP3), placed last in part A; no other phase depends on it and it depends on nothing in part A except the P1 base. In this plan "AC-21…AC-27" always means the replacement ACs.
This plan implements those requirements; it does not define or change them. Gaps are listed under **Spec clarifications**, not patched in the spec.
**Execution mode** — **single conductor, sequential phases, at most two parallel lanes with disjoint files, TWO merge milestones.** Part A (every AC/NFR tagged `[A]`) → integration pass **IA** → milestone **M-A "merge part A"** (Creem store review waits on it). Part B (tags `[B]`) starts from `master` after M-A (rebase of the same branch) → integration pass **IB** → milestone **M-B**. Lanes are named by file set (L1, L2), not by package: a server phase may run on L2 when its files are disjoint from L1's (PA6, PB5, PB6).
**Out of scope** — the spec's Non-goals: stamp e-mail (OQ-1 default), browser push, financial/account mail, a "Refund" button, new components or layouts (existing `NotifSettings`, `Strip`, `ProfileForm`, boards `10-notif-loading/-error` only), migrating device inboxes, paid tiers/toasts, full es/fr translations (SPEC-25). Rebase, the full verify, reviews, the fix round, merges and pushes belong to the conductor (IA/IB), never to a phase.

Repository root for every path = worktree `D:/Work/Pets/Time2Fest/web/.claude/worktrees/spec-19`, branch `spec-19-rating-notif`, base `master` `dd55e4cb` (SPEC-17 merged). Port slot 38 (`spec-NN-*` → `2·NN`, derived by `server/scripts/lib/worktree.mjs`; do NOT set `T2F_SLOT`), databases `t2f_spec_19` / `t2f_spec_19_test` (use what the script prints), realtime prefix `spec_19_`.

- **Do not commit, never push** (the conductor commits after each phase). Never stage `tsconfig.json`. `server/src/migrations/**` is touched only in PA2 (part A) and PB2 (part B) — one generated migration per part. `scripts/contract-surface.baseline.json` only in P1, AP1 and PB1.
- **Never read** (`docs/backend/sdd-routing.md` §6): `research_data/**`, `dashboard/secrets/**`, `.env*` other than `*.env.example`, `**/reference-boards/**`, `board-tools/shots/**` except flagged `*.diff.png`, `out*/`, `.next*/`, `docs/archive/**`, `Old Project/**`, `graphify-out/graph.json`, `pnpm-lock.yaml`, `docs/decision.md` whole (grep + range only).
- **No new dependency.** Crypto only via `node:crypto`. Keys only as variable names.
- **Machine (16 GB):** Vitest `--maxWorkers=2`; Playwright `--workers=2`; server integration tests **one file per command** under the shared lock; at most **2 heavy processes** machine-wide (an implementer counts as one; `build:int`, `build:prelaunch:domain`, `serve`, board capture, Playwright each count as one). The two lanes never run a build or an int file at the same moment: L2 waits while L1 runs an int file and vice versa (conductor enforces).
- Paths marked **(to confirm)** were not opened by the planner; the implementer checks them with Grep / `graphify explain` (skill `graphify-rules`) before editing and keeps the plan's intent.
- Phase ids P1, PA2…PA4, PA6…PA12, AP1…AP3 («A-purchase»), IA, PB1…PB8, IB (PA5 retired with the owner decision); work items W1…W56 plus AW1…AW9 (W14, W15, W17, W19 and W27 retired). Every phase brief = plan header + own `Execution` row + own items + `Affected surface` rows of its files + the ACs its items cite (`sdd-routing.md` §5: ~80 tool calls, code in ≤150-line ranges, output `| tail -40`; over budget → finish the current item green and return `Status: PARTIAL`).

### Command shorthands used in `Verify` lines
- **server files** = in `server/`: `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **contracts files** = in `packages/contracts/`: same triple on `{files}` plus `node ../../scripts/contract-surface.mjs --check`.
- **rules files** = in `packages/rules/`: same triple on `{files}`.
- **web files** = repo root: `npx tsc --noEmit -p . && npx eslint --no-warn-ignored {files} && npx vitest related --run --maxWorkers=2 --passWithNoTests {files}`.
- **one int file** = in `server/`: `node scripts/lock.mjs --mode shared -- npx vitest run -c vitest.integration.config.ts --maxWorkers=1 test/integration/<file>` (stack per skill `local-stack`, slot 38, DB migrated and seeded; the Creem fake started by the test via `startFakeCreem({port:0})`; never `pnpm` after `--` on Windows). One file per command.
- **migcheck** = in `server/`: `node scripts/db.mjs migcheck up` → `pnpm migrate` → `pnpm migrate:down` → `pnpm migrate` → `node scripts/db.mjs migcheck drop`; then `node scripts/verify-schema.mjs`.
- **contract run** = repo root, server served (`node server/scripts/stack.mjs serve`, slot 38): `node scripts/contract-run.mjs` (named domain green on both columns); without the server `--sim-only`.
- **http e2e** = repo root, `pnpm build:int` once, then `pnpm serve:int` + server served: `npx playwright test -c playwright.http.config.ts <spec> --workers=2`.
- **prelaunch build** = repo root: `pnpm build:prelaunch:domain` then `node scripts/prelaunch/check.mjs` (HEAVY, alone).
- **prelaunch e2e** = `pnpm build:prelaunch` against the integration API origin (SPEC-17 W49 wiring), served locally with the server + Creem fake: `npx playwright test -c playwright.http.config.ts tests/e2e/server-clock/prelaunch-pass.spec.ts --workers=2`.

## Planner decisions

- **[П-1] Module layout.** Application code `server/src/notifications/**` (store, service, publish, subscribers, live job, merge, subject data) and `server/src/rating/**`; pure rules `server/src/domain/notifications/**` (onion ring 1: keys, settings gate, merge choice, params trimming, unsubscribe token codec); shared site/server rules in `packages/rules/src/rating/**` ([А16]). Endpoints `server/src/endpoints/{notifications,rating,unsubscribe}.ts`. No server-side account creation: an account is created only by the normal SPEC-10 sign-in (owner decision); payments never imports notifications ([А5]). Deps accessors `notificationsOf(deps)`, `ratingOf(deps)` in `server/src/endpoints/deps.ts` (pattern `chatOf`, `rightsOf`).
- **[П-2] Storage part A — one migration `spec19_notifications`** (raw SQL appended to a `migrate:create` file, SPEC-15/17 precedent; migration-safety check 1 reported as the named DDL deviation):
  - `notifications (subject text NOT NULL, key text NOT NULL /* = Notif.id [А3] */, kind text NOT NULL CHECK (kind IN ('live','stamp','reply','goal','streak','pay','account')), season text NOT NULL, params jsonb NOT NULL, href text NOT NULL, flag text NULL, created_at bigint NOT NULL, read_at bigint NULL, PRIMARY KEY (subject, key))`; index `(subject, created_at DESC)`. **Rows are never trimmed**: the list returns the 60 newest; the primary key is the tombstone that stops a key beyond 60 from resurrecting (AC-9) — no trim job, erase deletes all (AC-13).
  - `notif_settings (subject text PRIMARY KEY, enabled boolean NOT NULL, kinds jsonb NOT NULL /* only the 5 toggle kinds */, updated_at bigint NOT NULL)`; absent row = `DEFAULT_NOTIF_SETTINGS`.
  - (No `purchase_accounts` table and no `orders.account_notice` column: `accountNotice` is derived at read time, [П-7].)
  - `CREATE INDEX profiles_schedule_gin ON profiles USING gin (schedule)` (`schedule text[]`, `20261125_224924_spec11_rights.ts:49`) for the T−15 query (NFR-4).
  - `down` drops all of the above. Expand-only: the previous image never reads them.
- **[П-3] Storage part B — one migration `spec19_rating`:** `rating_votes (subject text, season text, event_id text, stars smallint CHECK (stars BETWEEN 1 AND 5), voted_at bigint, PRIMARY KEY (subject, season, event_id))`, index `(season, event_id)`; `rating_state (season text PRIMARY KEY, dirty_since bigint NULL, last_publish_at bigint NULL, leader_event text NULL, leader_msg_at bigint NULL)`; `reminder_mails (subject text, season text, midnight_ms bigint, claimed_at bigint NOT NULL, sent_at bigint NULL, outcome text NULL, PRIMARY KEY (subject, season, midnight_ms))` (AC-63 claim-before-send). `down` drops them.
- **[П-4] Create path (AC-9, AC-10, AC-17).** `service.create(subject, item)`: pure `shouldCreate(settings, kind)` — `pay`/`account` always true ([А1]); toggle kinds need `enabled && kinds[kind]`; then `INSERT … ON CONFLICT (subject,key) DO NOTHING RETURNING` → publish `added` only when a row was inserted; a suppressed item writes **nothing** (so turning the kind on later does not create it, AC-10, because the creating event is gone — no deferred queue). `createMany` (bulk, ≤1 000 rows per statement) for the live job. Every process of a multi-node deployment receives each internal event (`events/bus.ts:6`), so idempotency is by key and only the inserting process publishes.
- **[П-5] Personal channel.** Publish on the existing `notif` row (`server/src/registries/channels.ts`, namespace present `infra/ops/node/compose.yml:61`) via the realtime `ChannelPublisher.publish('notif', subject, envelope)` (pattern `server/src/payments/publish.ts:22`); envelope `{type:'added'|'read'|'settings', id, data}` = `NotifEvent`. The site derives `notif:<p>user#` from `personalPrefix` exactly like `ordersPrefixOf` (`lib/api/http/checkout.ts:53`). Without a transport (prelaunch: `scripts/prelaunch/check.mjs:119` forbids `centrifug`) the adapter re-reads on subscribe, on window focus/visibility and every 60 s while subscribed (Spec clarification 2).
- **[П-6] Payments event ([А5], AC-15, AC-19).** `server/src/payments/events.ts`: topic `payments.order-changed`, payload per spec Module interactions; published **after** the order transaction commits with `internal.publish({}, topic, payload)` — the same after-commit pattern as `presence/events.ts:65` — only when the transition changed the row (`out.changed`) and only for: grant committed (`paid`), first entry into `refundRequested|refundDue` (`refund-started` + reason), `refunded`. The bus does not redeliver to a failing subscriber (`events/bus.ts:6-8`), so the notifications subscriber retries in-process (3 attempts, 1 s / 5 s / 25 s, keyed insert makes retries safe) and raises alarm `notif/pay-undelivered` (`log`) after the last failure (Spec clarification 1).
- **[П-7] `accountNotice` and the `account` item — derived, not stored (AC-27, AC-28, AC-31; works whatever the purchase flow).** `accountNotice: 'setup'` is computed when the owner reads `GET /api/orders/:id` (`server/src/endpoints/orders.ts`): order `paid` (wire) + buyer is an account + that account's profile has no nick (`rightsOf(deps).profiles`, read-only) → `'setup'`; else absent. Once the person saves a nick the notice disappears by itself (AC-31). The `account:<season>:setup` item is created by the notifications subscriber on `payments.order-changed` `paid` under the same "account without nick" rule (a profile port injected into the subscriber, not into payments). Value `'sign-in'` is not produced (replacement AC-27; Spec clarification 15). No new mail (AC-32).
- **[П-8] Purchase only after sign-in in the card (replacement AC-21…AC-27a, «A-purchase»).** Server: `POST /api/checkout` keeps `subject:'required'` (`server/src/endpoints/checkout.ts:27`) but the payments service refuses `subjectKind==='guest'` or an account whose `users.email_verified` is false with `unauthorized`/`sign-in-required` **before** any rate-limit claim, insert or Creem call (AC-22); the order email = the account's email lower-cased (`server/src/payments/service.ts:~200` already reads `users.email` for accounts); the start body loses `email` (`packages/contracts/src/checkout.schemas.ts:22,45`, strict → `invalid-input`, AC-23). Earlier guest device passes attach on sign-in through the existing `linkGuest`/`attachOnSignIn` (`server/src/auth/forward.ts:55-69`; AC-25 adds the test). Web: the signed-out branch of `PassBuy` (`components/pass/PassBuy.tsx:335-400`, `GuestForm`) is replaced by an in-card sign-in built from `useAuthFlow` (`components/auth/useAuthFlow.ts:63`) and the existing parts (`GoogleButton`, `Separator`, email field and code step from `AuthParts`/`AuthSteps`) — no `AuthWindow`, so the prelaunch `AuthWindow` stub (`lib/prelaunch/noApi/authWindow.ts`) stays; after `onSignedIn` the card re-reads the session and renders `SignedForm` (consents + pay) or the existing "already have" state; Google uses `authActions.google({ returnPath: passReturnPath() })` (prelaunch: localized path, `lib/prelaunch/noApi/passBuyLinks.ts:15-17`); `stores/pass.ts` loses the guest email path (`submitEmail`, `paidEmail`, `emailIssue`) and maps `sign-in-required` → sign-in phase (AC-24); `startGoogle` no longer auto-pays (consents come after sign-in). Prelaunch: `PASS_SIGN_IN = true` in `lib/prelaunch/noApi/passBuyLinks.ts:12`; Google on `time2fest.com` needs `T2F_GOOGLE_*` on the production node (the OAuth client already lists `https://time2fest.com`, `docs/services/google.md:7`) — an owner-gated env step at M-A.
- **[П-9] Live reminders ([А13], AC-35…AC-38, NFR-4).** One moment-action row `notif-live` in `server/src/registries/moments.ts`, kinds `['event-reminder']` (moment at `momentMs − HOWTO_BEFORE`, `packages/rules/src/time/season.ts:89`, `HOWTO_BEFORE = 15 min`), late rule `{ until: 'event-moment' }` (`server/src/domain/scheduler/late.ts:13`) → AC-36; `run(group)` re-checks `isInReminderWindow(group.now, m)` (`packages/rules/src/time/divergent.ts:25`) and, per event id of the group, selects subjects with `schedule @> ARRAY[eventId]` joined with an active pass (account or device, SPEC-11 tables; revoked excluded → AC-38), pages of 1 000, `createMany`. Deps resolved lazily over `processDeps()` like the `chat-met` row (`moments.ts:13-60`). Part B adds the early `live` from `live.changed` with the same key (AC-57).
- **[П-10] Rating (part B).** Pure rules in `packages/rules/src/rating/`: `weightedScore`/`placeRows` moved from `lib/rating/rating.ts:20,62` (`m = RATING_TRUST = 200`; ties by votes then event id), `isRateableEvent` (= `isMainCelebration && type !== 'countdown-only'`, from `lib/passport/passport.ts:46-49`), `voteWindow(now, midnight, closeAt, delta)` → `'open'|'not-open'|'closed'` with `RATING_OPEN_AFTER` 15 s and Δ (FR-CLK-23, default 1 500 ms in the person's favour). Service order: schema → known event (catalog) → rateable → stamp (SPEC-14 stamps store) → window → upsert → mark `rating_state.dirty_since`. Snapshot runner: ticker 5 s under a lease, publishes `{rows}` on the public `rating` channel when dirty and `now − last_publish_at ≥ 30 s` (so 30–60 s, [А17]); leader change → `chatSystemOf(deps).publishSystem` `rating-leader` only if `now − leader_msg_at ≥ 3 600 000` (AC-49). `GET /api/rating` public row in `packages/contracts/src/publicRoutes.ts`, `Cache-Control: public, s-maxage=15`.
- **[П-11] Reminder mails (part B, AC-59…AC-63).** Moment row `notif-reminder-mail`, kinds `['event-reminder']`, late `{ within: 300_000 }` (AC-60, metric `reminder.skipped-late`); one call per instant groups all events of that midnight → per eligible account (non-anonymous, verified, active pass, `profiles.settings.reminderEmails === true`) claim `reminder_mails` row (`INSERT … ON CONFLICT DO NOTHING`) then send one mail listing all its scheduled events of that midnight (AC-63 — two runs/two nodes → one claim). Mail class `reminder` in `server/src/domain/mail/ceiling.ts` (refused from 80 % of the primary ceiling, no fallback, never retried — AC-61). Capacity estimate (NFR-7) computed at job start; below 3× → alarm `mail/reminder-capacity` (`log`).
- **[П-12] Unsubscribe token (AC-62, FR-PRIV-02).** Opaque token = base64url(AES-256-GCM(`{s: subject, p:'reminders', v:1}`)) with key = HMAC-SHA256(`T2F_AUTH_SECRET`, `'t2f:unsub:v1'`) (pattern `emailPepperOf`, `server/src/auth/instance.ts:~95-101`); no email, id or name visible in the URL; tamper → 400, no change. Route `GET|POST /api/unsubscribe/reminders?t=`: `sameOriginExempt` (mail clients post without `Origin`), `noDeviceCookie`, no subject, rate row `unsubscribe`; POST → `204`; GET → `303` to the site account page with `?unsubscribed=reminders`, where the existing `Strip` shows one new text key (Spec clarification 7). Headers `List-Unsubscribe: <https://…?t=…>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (mail port header support to confirm; add it in the port + SMTP/Resend adapters if missing).
- **[П-13] Season.** Keys use the season string the passport uses for stamps (`server/src/presence/stamps.ts:42`, to confirm the helper name); never `Date.now()` — time from `deps.clock` / `group.now`.

## Spec clarifications
(Planner resolutions; the spec is not edited. Each goes to spec-creator/owner via the docs patch.)
1. **AC-19 "retry from the outbox"** — the bus delivers at most once per process and only logs a failing subscriber (`server/src/events/bus.ts:6-8, 39-41`). Resolution: in-process bounded retry in the subscriber + alarm `notif/pay-undelivered` ([П-6]); a process crash between commit and delivery is not healed (the order and pass are still correct; only the bell item is missing). Changing the bus to durable per-subscriber cursors is out of scope.
2. **AC-8 / NFR-1 on the prelaunch build** — prelaunch has no realtime transport (`scripts/prelaunch/check.mjs:119` forbids `centrifug`). Resolution: ≤3 s cross-session sync is checked on the full/integration build only; prelaunch refreshes on open, focus and every 60 s ([П-5]); AC-39 (items visible) is unaffected.
3. **AC-35 "planner of moments"** — implemented on the existing `event-reminder` moment kind ([П-9]); AC-36 is the scheduler late rule `until: 'event-moment'`.
4. **Old guest orders in flight at deploy** — SPEC-17 guest orders already `pending` when part A ships still complete through the unchanged webhook path (device pass with `paymentEmail`, attaches on sign-in, AC-25); they get a `pay` item in the guest inbox (moves on sign-in, AC-12) and no `accountNotice` (no account).
5. **Retired by the owner decision** — the original Spec clarification on Google vs unverified purchase accounts no longer applies (no unverified accounts are created).
6. **AC-62 GET flips the toggle** — mail scanners prefetch GET links; RFC 8058 one-click is POST. Implemented as written (GET and POST both flip); recommendation in the docs patch: GET → confirmation page with a POST button.
7. **AC-62 "сторінка «Відписано»"** — no page/design exists. Resolution: GET → 303 to the site account page `?unsubscribed=reminders`, the existing `Strip` with one new key (NFR-8); prelaunch `/account/` exists (digest §C).
8. **AC-33 check script** — `scripts/prelaunch/check.mjs` has no API allowlist (only forbidden page segments and code signatures); resolution: no rule change, a comment line, and a static test (W33) proving no `deviceNotifications`/`prelaunchFactories`/`ReminderWatcher` import; the forbidden page segment `notifications` stays.
9. **Owner-decision cross-references** — В4 → "AC-58…AC-62" and В10 → "AC-58" are off by one (reminder mails are AC-59…AC-63; AC-58 is the us16 e2e). Plan traces by AC content.
10. **AC-16 owner subject** — new orders are always account orders (replacement AC-22), so the `pay` item goes to the account; legacy guest orders → guest inbox, moved by AC-12.
11. **AC-20 erased subject** — subscriber skips when the order's subject has no `users` row (erased); for `internal='erased'` orders payments emits no `paid` event.
12. **NFR-2/3/4/5/6 load checks** — measured inside int tests with seeded data on the local stack (NFR-2, NFR-3, NFR-4) and by k6 (`server/load/rating/vote.js`, NFR-5) / the edge test with a stub origin (NFR-6), in IA/IB; numbers on a dev laptop are indicative, recorded, not gating beyond the stated thresholds.
13. **Docs patch** — the brief adds `frontend-seam.md` §3.9 (rating) to the spec's list (§3.5, §3.10); part B's patch covers it.
14. **[А2] reply `text`** — `params.text` (≤90, AC-55) is user text, so "data, not texts" applies to everything except reply `nick`/`text`; rendered as plain text (AC-56).
15. **Owner decision 2026-12-02 — purchase after sign-in in the card.** Spec AC-21…AC-27 replaced by `spec-19/acs-purchase-A.md`; `accountNotice` narrowed to `'setup'` (= signed-in buyer whose profile has no nick, [П-7]); AC-29's `'sign-in'` strip, the guest-upgrade part of AC-30 (the buyer is already signed in, the header needs no refresh — AC-30 is satisfied trivially and kept only as an e2e assertion that the header shows the account), [А7]–[А10], EC-1/2/3/5/7/18, US-4, DR-2…DR-4 drop out; spec-creator folds the file into the spec. The phase group «A-purchase» was first isolated as "blocked on the owner" and then planned fully once the owner chose V2; it stays isolated (last in part A, nothing depends on it).
16. **SPEC-17 guest tests change meaning** — `checkout-start.int` (guest start with typed email, `pass-owned` by typed email), `tests/contract/checkout.suite.ts` guest cases, `tests/unit/pass/*` and `tests/unit/prelaunch/pass-buy.test.tsx` guest form cases, e2e `pass-http`/`prelaunch-pass`/`us17-pass` guest purchase — all rewritten in «A-purchase» to the signed-in flow (not deleted silently: each removed guest case is replaced by its `sign-in-required` counterpart).
17. **Terms 6.5 «Гості й облікові записи»** (`docs/legal/drafts/terms.{uk,en}.md:85`) describes guest purchases; replacement wording is drafted into docs patch A for the owner (AW9); legal files are not edited. OQ-3 as worded (account created by purchase) is moot.

## Requirements traceability
| Req | Requirement (short) | Work items | Checked by |
|---|---|---|---|
| AC-1 | `notifications` domain in contracts, 7 kinds, 5 toggle kinds, data params, web re-export | W1, W3 | `packages/contracts/test/notifications.test.ts`, baseline diff |
| AC-2 | `HTTP_DOMAINS` + http adapter; sim same rules | W23, W24 | `notifications-http.test.ts`, `notifications-sim.test.ts` |
| AC-3 | suite on sim and http, door | W21, W25 | contract run both columns (IA) |
| AC-4 | GET list ≤60 newest; anonymous `[]`, no guest | W7, W8 | `notifications-inbox.int` |
| AC-5 | GET settings anonymous defaults | W8 | `notifications-inbox.int` |
| AC-6 | read own only | W7, W8 | `notifications-inbox.int` |
| AC-7 | PATCH merge; `pay` key → 400 | W1, W8 | `notifications-inbox.int` |
| AC-8 | `added/read/settings` on personal channel ≤3 s | W7, W23 | `notifications-realtime.int`, `notifications-http.spec.ts` |
| AC-9 | key with season, no duplicate, no resurrection | W5, W7 | `notifications-domain.test.ts`, `notifications-inbox.int` |
| AC-10 | disabled kind → none, also later | W5, W7, W20 | `notifications-inbox.int`, `notifications-live.int` |
| AC-11 | rate rows, 4 KiB, ≤60 ids | W6, W8 | `notifications-inbox.int`, rate-limits registry test |
| AC-12 | guest merge [А14] idempotent | W5, W9 | `notifications-merge.int` |
| AC-13 | subject data export/erase | W9 | `notifications-merge.int`, subjectData registry test |
| AC-14 | four routes, contract shapes | W8, W25 | contract run http |
| AC-15 | `payments.order-changed` after commit, 3 changes, no replay duplicate | W11 | `payments-order-changed.int` |
| AC-16 | `pay` item to owner subject | W12 | `payments-order-changed.int` |
| AC-17 | service kinds ignore settings; «Фінансові» locked on | W5, W12, W26 | `payments-order-changed.int`; `notifications.test.tsx` |
| AC-18 | no mail for `pay`/`account` | W12 | `payments-order-changed.int` (mailbox) |
| AC-19 | subscriber failure retried → one item | W12 | `payments-order-changed.int` |
| AC-20 | erased subject → no item | W12 | `payments-order-changed.int` |
| AC-21 (repl.) | signed-out card shows Google + email→code, no guest email/consent/pay | AW4, AW5 | `pass-signin.test.tsx`; e2e both builds (AW8) |
| AC-21a | code sign-in in the card → consent + pay, no reload | AW4, AW8 | e2e both builds |
| AC-21b | Google returns to the (localized) pass page | AW4, AW8 | unit; http e2e with `auth-google-user` |
| AC-21c | signed in with a pass → "already have" | AW4 | RTL |
| AC-22 (repl.) | checkout requires a verified account → `sign-in-required` | AW1, AW2 | `checkout-start.int` |
| AC-23 (repl.) | order email from the account; body without `email` | AW1, AW2 | contracts test; `checkout-start.int` |
| AC-24 (repl.) | `sign-in-required` → card back to sign-in | AW5 | `pass-signin-store.test.ts` |
| AC-25 (repl.) | earlier guest device pass attached on card sign-in | AW3 | `purchase-signin-attach.int` |
| AC-26 (repl.) | prelaunch card sign-in, `AuthWindow` stays a stub | AW6 | prelaunch unit; `check.mjs` |
| AC-27 (repl.) | `accountNotice:'setup'` + `account:setup` item iff no nick | W16, W18, W2 | `payments-order-changed.int`; e2e (W34, AW8) |
| AC-27a | guest pay path and its strings removed | AW5, AW7 | static/RTL; i18n parity |
| AC-28 | `accountNotice` (`'setup'` only) on order wire, owner only | W2, W16 | contracts test; `payments-order-changed.int` |
| AC-29 | second strip «Налаштуй акаунт» → profile step | W30, W34, W35 | RTL; prelaunch + http e2e |
| AC-30 | header shows the account after return (buyer already signed in) | W34, W35 | e2e assertion |
| AC-31 | strip hidden with nick / after close | W16, W30, W34 | RTL; prelaunch e2e |
| AC-32 | only consent mail after purchase | W13 | `payments-order-changed.int` (mailbox) |
| AC-33 | prelaunch on http, alias and device adapter removed | W31, W33 | static test, prelaunch build, prelaunch e2e |
| AC-34 | device settings migration [А15] | W32 | `notif-migration.test.ts` |
| AC-35 | live at T−15 for scheduled events with pass | W20 | `notifications-live.int` |
| AC-36 | job after midnight → nothing | W20 | `notifications-live.int` |
| AC-37 | no client reminder generator | W31, W33 | static test |
| AC-38 | revoked pass → no live | W20 | `notifications-live.int` |
| AC-39 | prelaunch bell shows pay/account | W28, W34 | prelaunch e2e |
| AC-40 | rating domain, adapter, suite | W39, W51, W52 | contract run both columns (IB) |
| AC-41 | one vote per subject/event, replace | W44 | `rating-votes.int` |
| AC-42 | no stamp → `no-stamp` | W44 | `rating-votes.int` |
| AC-43 | before open → `not-open` | W38, W44 | `rating-rules.test.ts`, `rating-votes.int` |
| AC-44 | after close → `closed` | W38, W44 | `rating-rules.test.ts`, `rating-votes.int` |
| AC-45 | not rateable → `not-rated` | W38, W44 | contract suite, `rating-votes.int` |
| AC-46 | bad stars / unknown event | W39, W44 | `rating-votes.int` |
| AC-47 | aggregates, public cached board, mine | W38, W44, W45 | `rating-rules.test.ts`, `rating-votes.int`, public-routes test |
| AC-48 | snapshot 30–60 s; `rating` namespace | W41, W46 | `rating-snapshot.int`, compose test |
| AC-49 | leader message ≤1/h | W46 | `rating-snapshot.int` |
| AC-50 | vote merge (later wins), subject data | W45 | `rating-votes.int` |
| AC-51 | hook returns reason | W53 | `rating-hooks.test.tsx` |
| AC-52 | zero-vote row last, no place | W53 | `rating.test.tsx` |
| AC-53 | `stamp` + goal/streak from `stamp-granted` | W48 | `notifications-events.int` |
| AC-54 | goal/streak from `passport.merged` | W48 | `notifications-events.int` |
| AC-55 | reply item, pass + toggle, ≤90, held | W48 | `notifications-events.int` |
| AC-56 | reply shown as plain text | W54 | `notifications.test.tsx` |
| AC-57 | early live from `live.changed`, same key | W49 | `notifications-events.int` |
| AC-58 | e2e us16 enabled on http | W55 | http e2e |
| AC-59 | one reminder mail per eligible account/midnight | W50 | `reminder-mail.int` |
| AC-60 | >5 min late → no mail | W50 | `reminder-mail.int` |
| AC-61 | class `reminder` at 80 % | W42 | `mail-ceiling.test.ts` |
| AC-62 | unsubscribe token, no PII, one-click headers | W47, W50 | `unsubscribe.int` |
| AC-63 | one mail per subject/midnight (2 runs/2 nodes) | W50 | `reminder-mail.int` |
| NFR-1 | ≤3 s p95 cross-session | W7, W23 | `notifications-realtime.int` (50 changes) |
| NFR-2 | GET ≤300 ms p95 at 60 items | W7 | `notifications-inbox.int` load block (IA records) |
| NFR-3 | `pay` ≤3 s p95 after commit | W12 | `payments-order-changed.int` (50 webhooks) |
| NFR-4 | 10 000 subjects × 10 events ≤60 s | W20 | `notifications-live.int` load block |
| NFR-5 | vote ≤300 ms p95 at 200/s | W44, W56 | k6 `server/load/rating/vote.js` (IB) |
| NFR-6 | edge cache ≤1 origin hit/15 s | W45 | edge public-route test (IB) |
| NFR-7 | reminder capacity estimate + alarm | W50 | `reminder-capacity.test.ts`, `reminder-mail.int` |
| NFR-8 | new strings in 4 files | W28, W53 | i18n parity test |
| NFR-9 | keyboard + `aria-disabled` + description | W26, W30, AW4 | RTL |
| NFR-10 | no email/text/token in logs | AW2, W48, W50 | log capture in the named int tests |
| NFR-11 | metrics | W7, W12, W44, W50 | counters asserted in the named tests |
| EC-1…EC-18 | as mapped in the spec | via the ACs above | — |

## Affected surface
| File | New/Mod | Package | Home | Skills that will govern it | Constraint to respect |
|---|---|---|---|---|---|
| `packages/contracts/src/{notifications,notifications.schemas,notificationsGuard}.ts`, `packages/contracts/src/{schemas,index}.ts`, `packages/contracts/test/notifications.test.ts` | New/Mod | contracts | contract | onion, contract-conformance | 7 kinds; `NotifSettings.kinds` = 5 toggle kinds only [А1]; params per kind [А2]; read body `{ids ≤60}|{all:true}` strict |
| `packages/contracts/src/{checkout,checkout.schemas,checkoutGuard}.ts`, `packages/contracts/test/checkout.test.ts` | Mod | contracts | contract | contract-conformance | P1: additive optional `accountNotice: 'setup'`; AP1: start body without `email` (non-additive), reason `sign-in-required` |
| `packages/contracts/src/{rating,rating.schemas,ratingGuard,publicRoutes}.ts`, test | New/Mod | contracts | contract | onion, contract-conformance | reasons `no-stamp|closed|not-open|not-rated`; board public without `mine` |
| `packages/rules/src/rating/{index,weighted,window}.ts`, `packages/rules/package.json` (`exports`), `packages/rules/test/rating-rules.test.ts` | New/Mod | rules | shared rules | coverage gap (rules not routed) — follow onion ring-1 purity | pure; same numbers as `lib/rating` fixtures |
| `scripts/contract-surface.baseline.json` | Mod | web | generated | contract-conformance | P1, PB1 only |
| `lib/api/contracts/{notifications,rating}.ts`, `lib/rating/rating.ts`, `lib/passport/passport.ts` | Mod | web | seam | contract-conformance, frontend-ui-architecture | re-exports; reducers `applyNotifEvent`/`applyNotifSettingsPatch` kept |
| `lib/api/http/{notifications,rating}.ts` (new), `lib/api/http/{domains,index,prelaunchFactories}.ts` | New/Mod/Del | web | http adapter | frontend-ui-architecture, security, contract-conformance | recipe `frontend-seam.md` §6.0; checkout adapter `lib/api/http/checkout.ts:52-181` as template |
| `lib/api/sim/{notifications.ts,NotificationsGenerator.tsx,rating.ts}`, `stores/notifications.ts` | Mod | web | sim | frontend-ui-architecture, react-best-practices | same kinds/keys/rules as server |
| `lib/api/hooks/{notifications,rating}.ts` | Mod | web | hooks | frontend-ui-architecture, react-best-practices | vote returns reason |
| `tests/contract/{notifications,rating}.{suite,http.test}.ts`, `tests/unit/api/{notifications,rating}-{http,contract,sim}.test.ts`, `scripts/contract-run.mjs` (to confirm row) | New/Mod | web | contract tests | contract-conformance | same cases both columns |
| `components/notifications/{NotificationsBody,NotifDialog}.tsx`, `components/account/AccountNotifications.tsx`, `components/pass/PassBuy.tsx`, `components/checkout/ReturnNotice.tsx`, `components/rating/RatingPage.tsx`, account page strip host (to confirm) | Mod | web | UI | frontend-ui-architecture, react-best-practices | existing components only (В9); no new CSS beyond reuse |
| `messages/{uk,en,es,fr}.json` | Mod | web | i18n | coverage gap (texts) | keys in all 4; es/fr may be English ([А19]) |
| `next.config.ts`, `lib/prelaunch/{deviceNotifications,reminders}.ts` (del), `lib/prelaunch/noApi/httpFactories.ts` (del), `lib/prelaunch/notifMigration.ts` (new), `components/prelaunch/{SiteShell,ReminderWatcher,PassPage}.tsx`, `scripts/prelaunch/check.mjs` | Mod/Del/New | web | prelaunch | next-best-practices (`next.config.*`), frontend-ui-architecture; `scripts/prelaunch` coverage gap | demo build unchanged; no `centrifug` in prelaunch bundle |
| `tests/unit/{notifications,prelaunch,checkout,pass,rating,i18n}/*` | New/Mod | web | test | react-testing-library | — |
| `tests/e2e/server-clock/{prelaunch-pass,pass-http,notifications-http,spec19-shots,us12-rating-http}.spec.ts`, `tests/e2e/us16-notifications.spec.ts` | New/Mod | web | e2e | coverage gap | `--workers=2` |
| `server/src/migrations/{<ts>_spec19_notifications,<ts>_spec19_rating}.{ts,json}`, `server/src/migrations/index.ts` | New/Mod | server | migrations | migration-safety | [П-2], [П-3]; up/down/up; named DDL deviation |
| `server/src/domain/notifications/{keys,settings,merge,params,unsubscribe}.ts` | New | server | domain | onion | pure; no clock reads |
| `server/src/notifications/{ports,store,service,publish,links,subjectData,payments,live,passport,chat,liveEarly,reminderMail}.ts` | New | server | app | onion | ports injected; season from [П-13]; keyed inserts |
| `server/src/rating/{ports,store,service,runner,links,subjectData}.ts` | New | server | app | onion | lease; server clock |
| `server/src/endpoints/{notifications,rating,unsubscribe,orders,deps}.ts` | New/Mod | server | endpoints | onion, security, contract-conformance | GET without `subject` [А4]; writes `subject:'required'`; unsubscribe `sameOriginExempt` |
| `server/src/registries/{routes,rateLimits,ops,authLinks,subjectData,subscribers,moments}.ts` | Mod | server | registry | onion | sorted rows; one row per feature |
| `server/src/payments/{events,process,refunds,service}.ts`, `server/src/payments/fromEnv.ts` or `server/src/container.ts` (wiring, to confirm) | New/Mod | server | payments | onion, security | event after commit only; payments never imports notifications; AP1: refusal before any claim/insert/Creem call |
| `server/src/endpoints/checkout.ts` | Mod | server | endpoints | security, contract-conformance | `sign-in-required` mapping; `subject:'required'` kept |
| `components/pass/PassBuy.tsx`, `stores/pass.ts`, `lib/prelaunch/noApi/passBuyLinks.ts`, `components/auth/{useAuthFlow.ts,AuthParts.tsx,AuthSteps.tsx}` (reuse; export only if needed) | Mod | web | UI/store | frontend-ui-architecture, react-best-practices | existing auth parts only; no `AuthWindow` in the card |
| `server/src/domain/mail/ceiling.ts`, `server/src/mail/templates/reminder.ts`, `server/src/mail/ports.ts` + adapters (headers, to confirm) | Mod/New | server | mail | onion | class `reminder` [А18]; 4 locales |
| `server/src/test-doors/{notifications,rating,registry}.ts` | New/Mod | server | test doors | security | test class only; count 43→44 (A) →45 (B), to confirm |
| `infra/ops/node/compose.yml` (+ its test, to confirm) | Mod | infra | ops | security (`**/docker-compose*.yml` pattern does not match; coverage gap otherwise) | `rating` namespace: anonymous subscribe, no client publish |
| `server/load/rating/vote.js`, `server/scripts/k6.mjs` (row) | New/Mod | server | load | security (`server/load/**`) | local stack only |
| `server/test/**` (per item) | New/Mod | server | test | coverage gap | one int file at a time |

**Coverage gaps:** `messages/*.json`, `packages/rules/**` (not in the routing table — propose a row → onion), `scripts/prelaunch/**`, `server/test/**`, `tests/e2e/**`, `infra/ops/node/compose.yml`, docs patch (`*.md`).

## Contract changes
| Check | Answer | How it is settled |
|---|---|---|
| **Wire contract** | **yes** — part A: new `notifications` domain in `packages/contracts` (moved from `lib/api/contracts/notifications.ts`, kinds + `pay`,`account`, params as data), `Order.accountNotice?: 'setup'`, checkout start body without `email` + reason `unauthorized/sign-in-required` (AP1, non-additive by owner decision), routes `GET /api/me/notifications`, `POST /api/me/notifications/read`, `GET|PATCH /api/me/notification-settings`, channel `notif`. Part B: `rating` domain, `GET /api/rating` (public), `GET /api/me/rating-votes`, `PUT /api/me/rating-votes/:eventId`, channel `rating`, `GET|POST /api/unsubscribe/reminders`. Deliberately non-additive: sim params `city`/`country` replaced by `eventId`/`flagCode` ([А2]). | contract-conformance: suites on sim (P/A7, PB7) and http (IA, IB); baseline regenerated in P1/AP1/PB1 and diff reviewed (domain move + 2 kinds + `accountNotice`; start body/reason; rating domain); `checkout` suite re-run on both columns in IA |
| **Payload migration** | **no** Payload collection/global changes; **raw-SQL migrations yes**: `spec19_notifications` (PA2) and `spec19_rating` (PB2), each generated once by `pnpm --dir server migrate:create <name>` + `node scripts/fix-migration-down.mjs <file>` (SPEC-17 W7 recipe), DDL appended | migration-safety: migcheck up/down/up; rebase check 5 in IA/IB (regenerate if master gained a migration) |
| **Layout fidelity** | **yes, existing components only** — bell items, «Фінансові» group, the «Налаштуй акаунт» `ReturnNotice` strip, in-card sign-in assembled from the existing auth parts (A); rating zero-vote row, reply text, unsubscribe strip (B). No new design or board. | skill `layout-fidelity` on the existing `notif-*` boards (12, `docs/site/notifications.md`) and the pass page boards from the http build seeded by `notif-create`; plus the IA screenshot set at 1440 and 390 (bell with financial items, signed-out `/pass/` card with in-card sign-in, the card after sign-in, `/pass/` after payment, «Налаштуй акаунт» strip) compared by eye with the main site; IB: rating boards |
| **Seed and fixtures** | **yes (doors, no seed rows)** — door `notif-create` (A) for suites/boards; payment via the existing `payments-config` door + Creem fake hosted page `/pay/<ch>` (SPEC-17 W6) by an account signed in with the existing `auth-last-code` door (code) or `auth-google-user` door (Google); a legacy guest device pass for AC-25 via the existing `rights-*` pass doors (to confirm name) or a SPEC-17-style guest order completed through the fake before AP1's refusal is active in that test (direct store insert); door `rating-tick` (B); stamps via existing `presence-*` doors; test clock via `clock-*` doors | seed-and-fixtures: doors registry count test, `doors-404` e2e list |
| Shared/duplicated contracts | `lib/api/contracts/notifications.ts` becomes a re-export of the package (one copy); `lib/rating/rating.ts` re-exports rules | P1/PB1 one item each, lock-step |
| Build-only failures | yes — prelaunch alias removal and bundle signatures (`check.mjs`), contract values in page bundles | `pnpm build:prelaunch:domain` + `check.mjs` in PA10 and IA; `pnpm build:int` in PA11; `node scripts/check-bundle.mjs` in IA/IB |
| Test doors | yes — `notif-create` (PA6), `rating-tick` (PB4); `test-doors/registry.ts:3` count, `test/unit/doors-gating.test.ts`, `test/e2e/doors-404.e2e.ts` (+ `DOORS`), `test/integration/streams-doors.int.test.ts` (to confirm) | doors tests |
| Edge / Cloudflare | `PUBLIC_ROUTES` row `/api/rating` (B); no Cloudflare rule change | edge public-route test (IB) |

**Shared-file risks (serialize):** `server/src/registries/routes.ts` (PA3, PB3, PB6), `rateLimits.ts` (PA2, PB2), `ops.ts` (PA2, PB2 — every alarm code registered up front: `notif/pay-undelivered` in A; `mail/reminder-capacity` in B), `subscribers.ts` (PA4, PB5), `moments.ts` (PA6, PB6), `test-doors/registry.ts` (PA6, PB4), `server/src/payments/{process,service}.ts` (PA4, AP1 — same lane L1, sequential), `server/src/notifications/store.ts` (PA3 only; `createMany` included there), `packages/contracts/src/checkout*.ts` + baseline (P1, AP1), `messages/*.json` (PA8, AP2, PB7), `components/pass/PassBuy.tsx` + `stores/pass.ts` (AP2 only), e2e `prelaunch-pass`/`pass-http` (PA11, AP3 — sequential), `lib/api/http/{domains,index}.ts` (PA7, PA10, PB7 — L2 sequential), `components/notifications/NotificationsBody.tsx` (PA8, PB7), `components/prelaunch/PassPage.tsx` (PA9 only), `server/src/migrations/**` (PA2, PB2).

## Work items

### PART A

### P1 — Contracts (alone, sonnet — types by spec contract)
#### W1 — `notifications` domain in contracts
- **Serves:** AC-1, AC-7 (schema), AC-11 (≤60 ids), AC-14. **Do:** `notifications.ts` (types: `NOTIF_KINDS` 7, `NOTIF_TOGGLE_KINDS` 5, `NotifParams` discriminated per kind as AC-1 lists, `Notif`, `NotifSettings`, `NotifSettingsPatch`, `NotifReadBody`, `NotifEvent`, `DEFAULT_NOTIF_SETTINGS`, pure `applyNotifEvent`/`applyNotifSettingsPatch` moved from `lib/api/contracts/notifications.ts:70,88`); `notifications.schemas.ts` (zod: patch strict — unknown kind incl. `pay` → fail; read body strict `{ids: string[1..60]}|{all: true}`); `notificationsGuard.ts`; export via `schemas.ts`/`index.ts`; model on `passport*.ts`. Tests: each kind's params accepted; `pay` in `kinds` rejected; 61 ids rejected.
- **Files:** `packages/contracts/src/{notifications,notifications.schemas,notificationsGuard,schemas,index}.ts`, `packages/contracts/test/notifications.test.ts`. **Done means:** tests green. **Verify:** contracts files. **Rules:** contract-conformance.
#### W2 — `accountNotice` on the order wire
- **Serves:** AC-28 (wire). **Do:** `Order.accountNotice?: 'setup'` (`packages/contracts/src/checkout.ts:46`; `'sign-in'` dropped by the owner decision), schema + guard; test: `'setup'` and absence accepted, `'sign-in'`/other rejected.
- **Files:** `packages/contracts/src/{checkout,checkout.schemas,checkoutGuard}.ts`, `packages/contracts/test/checkout.test.ts`. **Verify:** contracts files.
#### W3 — Web seam and sim params
- **Serves:** AC-1, [А2]. **Do:** `lib/api/contracts/notifications.ts` re-exports the package (keeps the service interface); `lib/api/sim/NotificationsGenerator.tsx` emits data params (`live {eventId, flagCode, midnight}`, `stamp {eventId, flagCode}`) and season keys ([А3]); `node scripts/contract-surface.mjs --update`, review diff = domain move + 2 kinds + `accountNotice` only. Rendering text from data is W26 (texts may read placeholders until then; tsc must pass).
- **Files:** `lib/api/contracts/notifications.ts`, `lib/api/sim/NotificationsGenerator.tsx`, `scripts/contract-surface.baseline.json`. **Done means:** `--check` green; root tsc green; existing `notifications-sim`, `notifications-hooks` unit tests green (update fixtures to data params). **Verify:** web files.

### PA2 — Part A storage, pure rules, registry rows (L1, sonnet — DDL and rows by recipe)
#### W4 — Migration `spec19_notifications`
- **Serves:** AC-9 (PK), NFR-4 (GIN). **Do:** generate per Contract changes, append [П-2] DDL; int test: tables/checks/indexes exist, `down` clean.
- **Files:** `server/src/migrations/{<ts>_spec19_notifications.ts,.json,index.ts}`, `server/test/integration/notifications-schema.int.test.ts`. **Done means:** migcheck clean on a clean DB and on a SPEC-17 DB; int green. **Verify:** migcheck; one int file. **Rules:** migration-safety. **Risk:** generator runs alone (no parallel L2 build/int).
#### W5 — Pure notification rules
- **Serves:** AC-9, AC-10, AC-12 ([А14]), AC-17, AC-55 (trim helper). **Do:** `domain/notifications/keys.ts` (builders per kind with season, [А3]); `settings.ts` (`shouldCreate`, `isServiceKind`); `merge.ts` (items union by key, read = read in either, settings: account's unless default else guest's); `params.ts` (`trimReplyText` 90). Unit table per kind.
- **Files:** `server/src/domain/notifications/{keys,settings,merge,params}.ts`, `server/test/unit/notifications-domain.test.ts`. **Verify:** server files.
#### W6 — Registry rows
- **Serves:** AC-11, AC-19 (alarm). **Do:** `rateLimits.ts` rows `notif-read` (30/60 s, `subject`), `notif-settings` (20/60 s, `subject`), sorted; `ops.ts` alarm `notif/pay-undelivered` (`log`, Ukrainian `meaning`/`action`, `detailKeys` order id only) under a `notifications` row (or the existing nearest owner row, to confirm shape); registry tests updated.
- **Files:** `server/src/registries/{rateLimits,ops}.ts`, `server/test/unit/{rate-limits,ops-registry}.test.ts` (to confirm names). **Verify:** server files.

### PA3 — Store, service, routes, merge, subject data (L1, sonnet — CRUD by recipe)
#### W7 — Store, service, publish
- **Serves:** AC-4, AC-6, AC-8, AC-9, AC-10, NFR-1, NFR-2, NFR-11. **Do:** `notifications/ports.ts` (`NotificationsStore`, `NotifPublisher`, `Clock`); `store.ts` (raw SQL on the rights pool: `insertIfAbsent`, `createMany`, `list(subject, 60)`, `markRead(subject, ids|all)` → changed keys, `getSettings`, `putSettings`, `mergeInto(from,to)`, `exportFor`, `eraseFor`); `service.ts` per [П-4] (metrics `notif.created{kind}`, `notif.suppressed{reason}`); `publish.ts` per [П-5]; accessor `notificationsOf(deps)` in `endpoints/deps.ts`.
- **Files:** `server/src/notifications/{ports,store,service,publish}.ts`, `server/src/endpoints/deps.ts`. **Done means:** W10 green. **Verify:** server files.
#### W8 — Routes
- **Serves:** AC-4, AC-5, AC-6, AC-7, AC-11, AC-14, [А4]. **Do:** `endpoints/notifications.ts`: `notif-list` GET (no `subject` field → anonymous gets `{items:[]}`, no guest, pattern `endpoints/me.ts:24`), `notif-read` POST (`subject:'required'`, body schema, `maxBodyBytes: 4096`, `rateLimit:'notif-read'`, 204), `notif-settings-get` GET (anonymous → defaults), `notif-settings-patch` PATCH (`subject:'required'`, 4 KiB, `rateLimit:'notif-settings'`, `applyNotifSettingsPatch`, publish `settings`); rows in `registries/routes.ts`.
- **Files:** `server/src/endpoints/notifications.ts`, `server/src/registries/routes.ts`. **Verify:** server files. **Rules:** security, contract-conformance.
#### W9 — Merge and subject data
- **Serves:** AC-12, AC-13, FR-PLAT-13. **Do:** `notifications/links.ts` (`AuthLinkHandler` row `notifications`, idempotent, pattern of rows in `registries/authLinks.ts`); `notifications/subjectData.ts` (export items + settings; erase both; template `payments/subjectData.ts`); registry rows.
- **Files:** `server/src/notifications/{links,subjectData}.ts`, `server/src/registries/{authLinks,subjectData}.ts`. **Verify:** server files.
#### W10 — Integration tests
- **Serves:** AC-4…AC-14, NFR-1, NFR-2. **Do:** `notifications-inbox.int` (65 items → 60 newest; anonymous → `[]`, users count unchanged, no `Set-Cookie`; cross-subject read; patch merge + `pay` 400; 61 ids 400; key re-insert after being 61st → none; NFR-2 block: 60 items, 2 000 sequential-concurrent GETs, p95 recorded and asserted ≤300 ms); `notifications-merge.int` (AC-12 case from the spec + second link no-op; AC-13 export/erase); `notifications-realtime.int` (two sessions of one account over Centrifugo: markRead → other inbox ≤3 s; 50 changes p95).
- **Files:** `server/test/integration/{notifications-inbox,notifications-merge,notifications-realtime}.int.test.ts`, `server/test/integration/notifications-support.ts`. **Done means:** all green. **Verify:** one int file each.

### PA4 — Payments event and `pay` items (L1, opus — after-commit event inside the payments state machine; touches `server/src/payments/**`)
#### W11 — `payments.order-changed`
- **Serves:** AC-15, [А5], [А6]. **Do:** `payments/events.ts` (topic, payload type, `publishOrderChanged(internal, payload)` per [П-6]); `ProcessorDeps.events` (+ the refunds module's deps); call sites: `process.ts` after the grant succeeded (`paid`), after `refunded` transition (+ revoke), `refunds.ts` on first entry into `refundRequested|refundDue` (`refund-started`, reason from the order); only when the transition changed the row; wiring where `createProcessor` is built (`payments/fromEnv.ts` or `container.ts`, to confirm).
- **Files:** `server/src/payments/{events,process,refunds,fromEnv}.ts` (or `container.ts`). **Verify:** server files. **Rules:** security (payments).
#### W12 — `pay` subscriber
- **Serves:** AC-16…AC-20, NFR-3, NFR-11. **Do:** `notifications/payments.ts` (`EventSubscriber` on `payments.order-changed`: subject = `accountId` if set and alive else `subject`; skip if the subject has no `users` row (AC-20); item `pay:<season>:<orderId>:<change>`, `params {change, reason?, orderId}`, `href` pass page path; bounded retry + alarm [П-6]); row in `registries/subscribers.ts` (lazy deps over `processDeps()` like the rows there).
- **Files:** `server/src/notifications/payments.ts`, `server/src/registries/subscribers.ts`. **Verify:** server files.
#### W13 — Integration test
- **Serves:** AC-15…AC-20, AC-17 (int), NFR-3. **Do:** `payments-order-changed.int` with the Creem fake: paid → 1 event + 1 `pay` in the right inbox; mismatch → `refund-started`/`mismatch`; `refund.created` → `refunded`; replay → no second event/item; `enabled=false` → `pay` still created; mailbox holds only the consent letter; subscriber throws once (injected) → one item; erased subject + late completed → no row, `passRefundAuto` once; 50 webhooks → commit→row p95 ≤3 s.
- **Files:** `server/test/integration/payments-order-changed.int.test.ts`. **Verify:** one int file.

#### W16 — `accountNotice` on the order read
- **Serves:** AC-27, AC-28, AC-31. **Do:** [П-7] in `endpoints/orders.ts` (`GET /api/orders/:id` and the owner list): `accountNotice:'setup'` iff wire `paid` + buyer account + profile without nick (read-only profile port); foreign → unchanged `not_found` (SPEC-17 AC-26).
- **Files:** `server/src/endpoints/orders.ts` (+ the order→wire mapper if separate, to confirm). **Verify:** server files. **Rules:** security, contract-conformance.
#### W18 — `account` item
- **Serves:** AC-27, AC-29 (bell side), AC-39. **Do:** W12 subscriber on `paid` for an account buyer whose profile has no nick → `account:<season>:setup` (`params {action:'setup'}`, `href` id of the profile step; site builds the path); add the W13 cases: account without nick → `pay` + `account`, with nick → `pay` only; `accountNotice` on the owner's order read; mailbox = consent letter only (AC-32).
- **Files:** `server/src/notifications/payments.ts`, `server/test/integration/payments-order-changed.int.test.ts`. **Verify:** server files; one int file.

### PA6 — Live job and `notif-create` door (L1 after PA4, opus — touches `server/src/test-doors/**`)
#### W20 — `notif-live` moment row
- **Serves:** AC-35, AC-36, AC-38, AC-10, NFR-4, [А13]. **Do:** `notifications/live.ts` per [П-9] (`params {eventId, flagCode, midnight}`, `href` country path id; flagCode from the catalog event); row in `registries/moments.ts` (sorted, lazy deps).
- **Files:** `server/src/notifications/live.ts`, `server/src/registries/moments.ts`. **Verify:** server files.
#### W21 — Door `notif-create`
- **Serves:** AC-3, layout fidelity seeds. **Do:** `test-doors/notifications.ts` `POST /api/_test/notif-create {kind, key?, params, href?}` for the caller's subject (test class only, via `service.create`, bypass of settings only for service kinds as in production); registry row; count 43→44 in `registry.ts:3`, `test/unit/doors-gating.test.ts`, `test/e2e/doors-404.e2e.ts` (`DOORS`), `test/integration/streams-doors.int.test.ts` (to confirm).
- **Files:** `server/src/test-doors/{notifications,registry}.ts`, those three tests. **Verify:** server files; one int file (`streams-doors`). **Rules:** security.
#### W22 — Integration test
- **Serves:** AC-35, AC-36, AC-38, AC-10, NFR-4. **Do:** `notifications-live.int` on the test clock: pass + 2 scheduled events → 2 items at T−15; no pass → none; repeated ticks → no duplicates; clock jump past midnight → none; refund before window → none; `live` off → none, on later → still none; load block 10 000 subjects × 10 events seeded by SQL → last item ≤60 s after window.
- **Files:** `server/test/integration/notifications-live.int.test.ts`. **Verify:** one int file (HEAVY seed — not while L1 runs an int file).

### PA7 — Web http adapter, sim, suite (L2, sonnet — adapter by recipe)
#### W23 — `createHttpNotifications`
- **Serves:** AC-2, AC-8, NFR-1. **Do:** `lib/api/http/notifications.ts` (injected `fetch`, `credentials:'include'`, guards, `errorOf`; `subscribe` over the personal channel per [П-5]; no transport → refetch policy); `HTTP_DOMAINS` += `notifications`; factory in `lib/api/http/index.ts` (`transport: realtimeLoader`); unit test with injected fetch + fake channel: list, markRead ids/all, getSettings, updateSettings, `added|read|settings|snapshot`, error mapping, no-transport refetch.
- **Files:** `lib/api/http/{notifications,domains,index}.ts`, `tests/unit/api/notifications-http.test.ts`. **Verify:** web files. **Rules:** security (`lib/api/http/**`).
#### W24 — Sim alignment
- **Serves:** AC-2, [А1]–[А3]. **Do:** `lib/api/sim/notifications.ts` + `stores/notifications.ts`: service kinds bypass settings; season keys; MAX 60 list without resurrection (keep a key set); tests.
- **Files:** `lib/api/sim/notifications.ts`, `stores/notifications.ts`, `tests/unit/api/notifications-sim.test.ts`. **Verify:** web files.
#### W25 — Contract suite
- **Serves:** AC-3, AC-14. **Do:** `tests/contract/notifications.suite.ts` (list order/limit, read own, read all, settings patch/merge, `pay` rejected, anonymous list/settings, created via door/sim hook) + `notifications.http.test.ts` (cookie jar, `T2F_SERVER_URL`, door) + `tests/unit/api/notifications-contract.test.ts` (sim column); register in `scripts/contract-run.mjs` if it lists domains (to confirm).
- **Files:** `tests/contract/notifications.{suite,http.test}.ts`, `tests/unit/api/notifications-contract.test.ts`, `scripts/contract-run.mjs`. **Done means:** sim column green (`--sim-only`). **Verify:** web files; contract run `--sim-only`.

### PA8 — Bell texts, «Фінансові» (L2, sonnet — existing components)
#### W26 — Items from data, finance group
- **Serves:** AC-17 (UI), AC-39, NFR-9, [А2], EC-12. **Do:** `NotificationsBody.tsx`: text via `notif.items.<kind>[.<change|action|reason>]` with names resolved from the catalog by `eventId`/`flagCode` (existing data hook), unknown event → generic kind text; `pay`/`account` render with existing item layout; `NotifSettings`: group «Фінансові» as the existing switch row, `checked`, `aria-disabled="true"`, description id with the explanation, unaffected by «Усі сповіщення»; `AccountNotifications.tsx` compact the same.
- **Files:** `components/notifications/NotificationsBody.tsx`, `components/account/AccountNotifications.tsx`. **Verify:** web files.
#### W28 — Strings
- **Serves:** NFR-8, AC-29, AC-39. **Do:** all 4 files: `notif.items.pay.{paid,refund-started.{pass-owned,mismatch,account-deleted},refunded}`, `notif.items.account.setup`, `notif.settings.finance.{title,hint}`, `pay.return.{accountSetup,accountSetupAction}` (bell texts from AC-39: «Оплату зараховано, пас активний», «Налаштуй акаунт»). Checkout strings belong to AW7.
- **Files:** `messages/{uk,en,es,fr}.json`. **Verify:** web files (i18n parity test).
#### W29 — Unit tests
- **Serves:** AC-17, NFR-9. **Do:** RTL: finance switch on + disabled + accessible description; «Усі сповіщення» off leaves it on; pay/account item texts.
- **Files:** `tests/unit/notifications/notifications.test.tsx`. **Verify:** web files.

### PA9 — «Налаштуй акаунт» strip (L2, sonnet — existing `ReturnNotice` mechanism)
#### W30 — Second strip
- **Serves:** AC-29, AC-31, NFR-9, [А12]. **Do:** `ReturnNotice.tsx`: under the paid strip, `accountNotice==='setup'` → existing `Strip` «Налаштуй акаунт» whose action opens `ProfileForm` by the `GoogleNotice` mechanism (`ReturnNotice.tsx:112-142`: window on the full site, `/signup/` + `rememberWelcome` on prelaunch); hidden when the profile has a nick (the server also stops sending the notice, [П-7]) or after close (per-order flag in `localStorage`, try/catch); prelaunch `PaymentSync` (`components/prelaunch/PassPage.tsx:31-36`) unchanged (it already refreshes the session on `paid`). RTL: strip shown/hidden, keyboard reaches the action.
- **Files:** `components/checkout/ReturnNotice.tsx`, `components/prelaunch/PassPage.tsx`, `tests/unit/checkout/return-notice-account.test.tsx`. **Verify:** web files.

### PA10 — Prelaunch switch-over (L2, sonnet — removals and one migration helper)
#### W31 — Remove device notifications and client reminders
- **Serves:** AC-33, AC-37. **Do:** drop alias `@/lib/api/http/prelaunchFactories` (`next.config.ts:101`); delete `lib/api/http/prelaunchFactories.ts` (+ its use in `lib/api/http/index.ts`), `lib/prelaunch/noApi/httpFactories.ts`, `lib/prelaunch/deviceNotifications.ts` (+ `tests/unit/prelaunch/deviceNotifications.test.ts`), `components/prelaunch/ReminderWatcher.tsx`, `lib/prelaunch/reminders.ts` (+ tests); `SiteShell.tsx:12,91` unmount; `check.mjs` comment per Spec clarification 8.
- **Files:** those files. **Verify:** web files.
#### W32 — Device settings migration
- **Serves:** AC-34, EC-10, [А15]. **Do:** `lib/prelaunch/notifMigration.ts` (once per load with a session: read `t2f:notif:v1`, parse safely, if server settings equal defaults and local differ → one `updateSettings`; remove the key always; never inbox) mounted from `SiteShell.tsx`; unit tests for the three spec cases.
- **Files:** `lib/prelaunch/notifMigration.ts`, `components/prelaunch/SiteShell.tsx`, `tests/unit/prelaunch/notif-migration.test.ts`. **Verify:** web files.
#### W33 — Static check and prelaunch build
- **Serves:** AC-33, AC-37. **Do:** `tests/unit/prelaunch/no-device-notifications.test.ts` (no import of `deviceNotifications`, `prelaunchFactories`, `ReminderWatcher`, `prelaunch/reminders`; no `isInReminderWindow` caller in `components/`); run prelaunch build + `check.mjs` (no `centrifug` signature).
- **Files:** that test. **Done means:** unit green; prelaunch build + check green. **Verify:** web files; prelaunch build (HEAVY, alone).

### PA11 — e2e and screenshots (alone after PA6, PA10; sonnet — buyers sign in via the existing `/login/` page, so this does not wait for «A-purchase»)
#### W34 — Prelaunch purchase with account
- **Serves:** AC-27 (e2e), AC-29, AC-30, AC-31, AC-33, AC-39. **Do:** extend `prelaunch-pass.spec.ts`: sign in on `/login/` with a code (`auth-last-code` door), account without nick → `/pass/` → consents → pay on the fake page → return: «Оплату підтверджено» + «Налаштуй акаунт» → action → `/signup/` nick+flag step; header shows the account (AC-30); bell count ≥2 with both texts; settings «Фінансові» on and locked; close strip → reload `?order=` → gone, bell item present; account with a nick → paid strip only.
- **Files:** `tests/e2e/server-clock/prelaunch-pass.spec.ts`. **Verify:** prelaunch e2e.
#### W35 — Full build
- **Serves:** AC-29, AC-30, AC-8. **Do:** extend `pass-http.spec.ts` (window variant of the profile step); new `notifications-http.spec.ts` (two contexts of one account: markRead in one → other updated ≤3 s; door-created item appears live).
- **Files:** `tests/e2e/server-clock/{pass-http,notifications-http}.spec.ts`. **Verify:** http e2e.
#### W36 — Screenshot set and boards
- **Serves:** Layout fidelity (A). **Do:** `spec19-shots.spec.ts` capturing at 1440 and 390, both builds: bell open with `pay`+`account` items, `/pass/` after payment (two strips), the strip close-up (the in-card sign-in shots are AW8); output `test-results/spec19-shots/` (conductor copies to the wave notes); layout-fidelity run on the existing `notif-*` and pass boards from the http build seeded via `notif-create`.
- **Files:** `tests/e2e/server-clock/spec19-shots.spec.ts`, board seeds `scripts/boards/http-seeds.mjs` (to confirm). **Verify:** http e2e; board capture (HEAVY, alone).

### PA12 — Docs patch A (beside PA11, sonnet — text only, outside `web/`)
#### W37 — `docs-patch-A.md`
- **Serves:** spec "Docs patch" (part A share). **Do:** exact replacement texts for: `specs/002-backend/spec.md` CAP-NOTIF (`:389-393`, service kinds), FR-NOTIF-01 (financial), CAP-PAY (event), FR-ID / CAP-PAY (purchase only by a signed-in account with a verified email — owner decision 2026-12-02); `specs/002-backend/waves.md` SPEC-19 card (`:396-406`, two parts, part A done-when) and handoffs `:217`, `:240`, `:316`, `:343` status lines; `docs/backend/frontend-seam.md` §3.5 (`accountNotice`), §3.10 (routes, `pay`/`account`, params as data, prelaunch refetch policy), §3.11 rows; `docs/site/notifications.md` («Фінансові», service kinds), `docs/site/pass.md` (`:117` device-only guest pass → sign-in inside the card, legacy guest passes attach on sign-in; `:201` «за 10 хв» → 15), `docs/site/account.md`, `docs/site/prelaunch-*.md` (server bell, no `ReminderWatcher`); `docs/backend/sdd-routing.md` coverage-gap note for `packages/rules/**`; Spec clarifications 1–17 and `acs-purchase-A.md` for spec-creator (fold into the spec). Ukrainian. (AW9 appends the Terms 6.5 section afterwards.)
- **Files:** `spec-19/docs-patch-A.md` (notes folder only). **Verify:** none (text).

### «A-purchase» — purchase only after sign-in in the card (replacement AC-21…AC-27a; owner decision 2026-12-02)
Isolated group, last in part A: depends only on P1 (the base contracts) and on the L1/L2 lanes being free; no other phase depends on it. AP1 ∥ AP2, then AP3. If the owner reverses the decision, the group is dropped without touching any other phase.

### AP1 — Server: checkout needs a verified account (L1, opus — touches `server/src/payments/**`)
#### AW1 — Contract
- **Serves:** AC-22, AC-23 (wire). **Do:** `packages/contracts/src/checkout.schemas.ts:22,45`: drop `email` from the start body (strict → `invalid-input`); checkout error reasons += `sign-in-required` (code `unauthorized`); guard/test; `node scripts/contract-surface.mjs --update` (diff = body field removed + reason added). Web callers that still pass `email` stop compiling → fixed in AW5; the conductor dispatches AP2 only after AW1 is green (AP1 brief runs AW1 first and reports).
- **Files:** `packages/contracts/src/{checkout,checkout.schemas,checkoutGuard}.ts`, `packages/contracts/test/checkout.test.ts`, `scripts/contract-surface.baseline.json`. **Verify:** contracts files.
#### AW2 — Service and endpoint
- **Serves:** AC-22, AC-23, NFR-10. **Do:** [П-8] server part in `payments/service.ts` (`start`: first check after the body schema — `subjectKind !== 'account'` or `users.email_verified !== true` → `unauthorized/sign-in-required`, before rate-limit claims, insert and Creem; email = account email lower-cased, `service.ts:~200`); `endpoints/checkout.ts` maps it; remove the typed-email `pass-owned` branch for guests (`service.ts:6-8`, S17-02) — account/device/own-email checks stay; update `checkout-start.int` (guest → 401 + no order + fake log empty; unverified account → 401; account start → order email = account email; body with `email` → 400) and every SPEC-17 int file that starts as a guest (helpers in `payments-support.ts` → start as a signed-in account; a legacy guest order is inserted directly where a test needs one).
- **Files:** `server/src/payments/service.ts`, `server/src/endpoints/checkout.ts`, `server/test/integration/{checkout-start,orders-access}.int.test.ts`, `server/test/integration/payments-support.ts` (+ the other int files that call the guest start, found by grep). **Verify:** server files; one int file per touched file.
#### AW3 — Legacy guest device pass attaches on card sign-in
- **Serves:** AC-25. **Do:** no production change expected (`linkGuest` via `onLinkAccount`, `server/src/auth/instance.ts:131`; `attachOnSignIn`, `server/src/auth/forward.ts:55-69`); new `purchase-signin-attach.int`: guest device pass with `paymentEmail` (direct store insert or a legacy completed order) → code sign-in from that device (new-email and existing-email cases) → `/api/me` pass active on the account, one active pass; second sign-in → no change. If a case fails, fix in `auth/merge.ts`/`rights/passes.ts` and report it.
- **Files:** `server/test/integration/purchase-signin-attach.int.test.ts` (+ `server/src/auth/merge.ts`, `server/src/rights/passes.ts` only if the test exposes a gap). **Verify:** one int file. **Rules:** security.

### AP2 — Web: sign-in inside the checkout card (L2, sonnet — existing auth parts and card)
#### AW4 — In-card sign-in
- **Serves:** AC-21, AC-21a, AC-21b, AC-21c, NFR-9. **Do:** in `components/pass/PassBuy.tsx` replace `GuestForm` (`:335-400`) by a signed-out branch driven by `useAuthFlow({ mode: 'signin', onSignedIn })` (`components/auth/useAuthFlow.ts:63`) rendering the existing parts (`GoogleButton` non-primary as today, `Separator`, the email field and the 6-digit code step reused from `AuthParts`/`AuthSteps` — export the step components if they are not exported; no new CSS, no window); Google through `authActions.google({ returnPath: passReturnPath() })`; `onSignedIn` → session re-read → `SignedForm` (consents + pay) or the existing "already have" state; «Вже маєш акаунт?» switches the card to the code step in place (no `openAuth`). RTL `tests/unit/pass/pass-signin.test.tsx`: signed-out → Google + email, no consent/pay, no guest hint; code step in the card; after sign-in → consent + pay; with a pass → "already have"; keyboard order.
- **Files:** `components/pass/PassBuy.tsx`, `components/auth/{AuthSteps,AuthParts}.tsx` (exports only), `tests/unit/pass/pass-signin.test.tsx`. **Verify:** web files.
#### AW5 — Store
- **Serves:** AC-24, AC-27a. **Do:** `stores/pass.ts`: remove `submitEmail`, `email`, `emailIssue`, `paidEmail` and the guest start inputs; `pay()` sends no email; `unauthorized/sign-in-required` → phase `sign-in` without `startError`; `startGoogle` only starts the sign-in (no auto-pay, `:186-212`); `stores/resetDevice.ts` and callers compile; `tests/unit/pass/pass-signin-store.test.ts`; existing `tests/unit/pass/*` guest cases moved to the signed-in flow.
- **Files:** `stores/pass.ts`, `stores/resetDevice.ts` (if it touches the removed fields), `tests/unit/pass/pass-signin-store.test.ts`, existing `tests/unit/pass/*` that assert the guest form. **Verify:** web files.
#### AW6 — Prelaunch
- **Serves:** AC-26, AC-21b. **Do:** `lib/prelaunch/noApi/passBuyLinks.ts:12` `PASS_SIGN_IN = true`; the `AuthWindow` stub stays (`lib/prelaunch/noApi/authWindow.ts`); confirm the prelaunch bundle already ships the auth hooks the card needs (they serve `/login/`); rewrite `tests/unit/prelaunch/pass-buy.test.tsx` (signed-out card shows sign-in steps, no `openAuth` call, localized return path); prelaunch build + `check.mjs`.
- **Files:** `lib/prelaunch/noApi/passBuyLinks.ts`, `tests/unit/prelaunch/pass-buy.test.tsx`. **Verify:** web files; prelaunch build (HEAVY, alone).
#### AW7 — Strings
- **Serves:** AC-27a, NFR-8. **Do:** remove `pass.buy.{emailHint,emailHintStream,paidTitle,paidText,paidHint,paidSend}` and other guest-only keys once unused (grep); add at most a card sign-in heading/hint if no existing `auth.*` key fits (prefer reuse); 4 files; i18n parity.
- **Files:** `messages/{uk,en,es,fr}.json`. **Verify:** web files.

### AP3 — e2e, shots, Terms draft (alone after AP1, AP2, PA11, PA12; sonnet)
#### AW8 — e2e both builds and shots
- **Serves:** AC-21, AC-21a, AC-21b, AC-22 (e2e), AC-27, AC-30. **Do:** rewrite the guest steps of `prelaunch-pass.spec.ts`, `pass-http.spec.ts` and the `us17-pass` e2e (path to confirm): signed-out `/pass/` → email → code (`auth-last-code`) in the card → consents → fake pay → return with both strips → bell; full build also Google via `auth-google-user` → back on `/pass/` signed in; extend `spec19-shots.spec.ts` with 1440/390 shots of the signed-out card, the code step and the card after sign-in.
- **Files:** `tests/e2e/server-clock/{prelaunch-pass,pass-http,spec19-shots}.spec.ts`, the `us17-pass` spec. **Verify:** http e2e; prelaunch e2e (HEAVY, one at a time).
#### AW9 — Terms 6.5 replacement draft (owner text)
- **Serves:** owner request (legal texts consistent with replacement AC-21…AC-27). **Do:** append to `spec-19/docs-patch-A.md` the section «Умови 6.5 — нова редакція (на затвердження власнику)»: point to the current clause (`docs/legal/drafts/terms.uk.md:85` and the matching clause of `terms.en.md`) and propose uk + en wording: a pass is bought only by a signed-in account (Google or an e-mail code) and works on every device of that account; a pass bought earlier without signing in stays on that device and joins the first account signed in on it or the account with the payment e-mail; one pass per person per celebration, a second pass is refunded automatically. List every mention of guest purchases in `docs/legal/drafts/{privacy,refunds}.*.md` and `claims.md` (grep «гост|guest») with a proposed one-line change. Do NOT edit `docs/legal/**`.
- **Files:** `spec-19/docs-patch-A.md` (append). **Verify:** none (text).

### IA — Part A integration pass (conductor) → **M-A "merge part A"**
1. Rebase on `master`; migration-safety check 5 (regenerate `spec19_notifications` if master gained a migration); migcheck.
2. **Targeted full verify of touched packages** (not the whole `verify.yml`): `packages/contracts` full tests + surface check; `packages/rules` unchanged in A (skip); `server` full unit + **every** int file of part A one at a time (`notifications-*`, `payments-order-changed`, `purchase-signin-attach`, `checkout-start`, `streams-doors`) + the SPEC-17 neighbours whose code or helpers moved (`creem-webhook*`, `payments-refunds`, `payments-consent-mail`, `payments-*` that use `payments-support.ts`, `auth-merge`, `rights-pass`, `rights-pass-race`, `orders-access`) + `verify-schema`; web full vitest `--maxWorkers=2`; contract run both columns (`notifications`, `checkout`).
3. Builds and e2e (one heavy at a time): `pnpm build:int` → http e2e (`pass-http`, `notifications-http`, `us17-pass`); `pnpm build:prelaunch:domain` + `check.mjs` → prelaunch e2e (`prelaunch-pass`, `prelaunch-account`); `node scripts/check-bundle.mjs`; demo build file-list diff for prelaunch-only modules = none.
4. Screenshots 1440 and 390 (W36 + AW8 set: bell with financial items, signed-out `/pass/` card with in-card sign-in, card after sign-in, `/pass/` after payment, «Налаштуй акаунт» strip) opened by the conductor beside the main site; layout-fidelity triage (`fidelity-triager`), rule "fix data or adapter, never layout".
5. **One combined review of the part A diff:** `security-reviewer` (Opus; mandatory — checkout refusal for guests/unverified accounts before any side effect, legacy device-pass attach on sign-in, `accountNotice` owner-only read, notifications tenancy, after-commit payments event, test door) + `architecture-reviewer` (Sonnet) → one fix round (HIGH, MEDIUM) → targeted re-run of the touched tests.
6. M-A: merge into `master`, push (orchestrator rule), apply `docs-patch-A.md` (orchestrator; the Terms 6.5 section waits for the owner's «ок» on the wording), dashboard rows; owner-gated env step: `T2F_GOOGLE_*` on the production node so Google works in the card on `time2fest.com` (names only, owner «так», journal in `docs/services/google.md` / `server.md`); prelaunch deploy of `out-prelaunch` only with the existing deploy script after the owner sees the screenshots (owner gate for the domain, `docs/services/README.md`).

### PART B (starts after M-A, branch rebased on `master`)

### PB1 — Rating contracts and shared rules (alone, sonnet — types and pure rules)
#### W38 — `packages/rules/src/rating`
- **Serves:** AC-43, AC-44, AC-45, AC-47, [А16]. **Do:** per [П-10]; `packages/rules/package.json` `exports["./rating"]`; `lib/rating/rating.ts` and `lib/passport/passport.ts` re-use the rules (no duplicate maths); boundary tables (+15 s −Δ −1 ms / −Δ; close +Δ / +Δ +1 ms) and fixtures equal to existing `lib/rating` test numbers.
- **Files:** `packages/rules/src/rating/{index,weighted,window}.ts`, `packages/rules/package.json`, `packages/rules/test/rating-rules.test.ts`, `lib/rating/rating.ts`, `lib/passport/passport.ts`. **Verify:** rules files; web files.
#### W39 — `rating` domain in contracts
- **Serves:** AC-40, AC-46, AC-47. **Do:** move wire types from `lib/api/contracts/rating.ts` into `packages/contracts/src/{rating,rating.schemas,ratingGuard}.ts` (vote body `{stars: int 1..5}` strict; board public without `mine`; `MineVotes`); `publicRoutes.ts` row `/api/rating` (s-maxage 15); web re-export; baseline update.
- **Files:** `packages/contracts/src/{rating,rating.schemas,ratingGuard,publicRoutes,schemas,index}.ts`, `packages/contracts/test/rating.test.ts`, `lib/api/contracts/rating.ts`, `scripts/contract-surface.baseline.json`. **Verify:** contracts files; web files.

### PB2 — Part B storage, rows, mail class, namespace (L1, sonnet)
#### W40 — Migration `spec19_rating`
- **Serves:** AC-41, AC-48, AC-63. **Do:** [П-3]; int `rating-schema.int`. **Files:** `server/src/migrations/{<ts>_spec19_rating.ts,.json,index.ts}`, `server/test/integration/rating-schema.int.test.ts`. **Verify:** migcheck; one int file. **Rules:** migration-safety.
#### W41 — Rows and namespace
- **Serves:** AC-48, AC-62, NFR-7. **Do:** `rateLimits.ts` `rating-vote` (30/60 s, `subject`), `unsubscribe` (20/60 s, `ipDay`); `ops.ts` alarm `mail/reminder-capacity` (`log`); `infra/ops/node/compose.yml:61` namespace `rating` (`allow_subscribe_for_anonymous`, `allow_subscribe_for_client`, `force_recovery`, history 1/300 s) + compose/registry test (to confirm).
- **Files:** `server/src/registries/{rateLimits,ops}.ts`, `infra/ops/node/compose.yml`, registry/compose tests. **Verify:** server files; infra test (to confirm runner).
#### W42 — Mail class `reminder`
- **Serves:** AC-61, [А18]. **Do:** `MailClass` += `reminder`; `admit()` refuses from 80 % of primary, no fallback, `code` unaffected; table test (`code` at 95 % → send; `reminder` at 80 % → refuse).
- **Files:** `server/src/domain/mail/ceiling.ts`, `server/test/unit/mail-ceiling.test.ts` (to confirm name). **Verify:** server files.

### PB3 — Votes, board, merge, subject data (L1, sonnet — service and routes by recipe)
#### W43 — Store and service
- **Serves:** AC-41…AC-47, NFR-11. **Do:** `rating/{ports,store,service}.ts` per [П-10]; metrics `rating.votes{result}`; accessor `ratingOf(deps)`.
- **Files:** `server/src/rating/{ports,store,service}.ts`, `server/src/endpoints/deps.ts`. **Verify:** server files.
#### W44 — Routes
- **Serves:** AC-41…AC-47, NFR-5. **Do:** `endpoints/rating.ts`: `rating-board` GET `public` (`s-maxage=15`), `rating-mine` GET (anonymous → `{mine:{}}`), `rating-vote` PUT `subject:'required'`, 4 KiB, `rateLimit:'rating-vote'` → `RatingAggregate` or the spec's errors; rows in `routes.ts`.
- **Files:** `server/src/endpoints/rating.ts`, `server/src/registries/routes.ts`. **Verify:** server files.
#### W45 — Merge, subject data, tests
- **Serves:** AC-47, AC-50, NFR-6. **Do:** `rating/{links,subjectData}.ts` (later vote wins; export; erase → next snapshot without it) + registry rows; `rating-votes.int` (all AC-41…AC-47, AC-50 cases on the test clock with presence doors for stamps); edge public-route test with a stub origin counting hits (to confirm location `workers/edge/test/*`).
- **Files:** `server/src/rating/{links,subjectData}.ts`, `server/src/registries/{authLinks,subjectData}.ts`, `server/test/integration/rating-votes.int.test.ts`, edge test. **Verify:** server files; one int file; edge test.

### PB4 — Snapshot and leader (L1, opus — realtime publish cadence + test door)
#### W46 — Runner, leader message, door
- **Serves:** AC-48, AC-49, [А17]. **Do:** `rating/runner.ts` (ticker 5 s under a lease, server clock, `rating_state`), publish `{rows}` on the `rating` row (`registries/channels.ts`), leader → `chatSystemOf(deps).publishSystem` ≤1/h; started where the payments runner starts (to confirm `startProcessBackground` in `container.ts`); door `rating-tick` (one tick at a substitute `now`), count 44→45 in the doors tests; `rating-snapshot.int` (votes every second for 3 min → 3–6 publications with gaps 30–60 s; no votes → none; 3 leader changes in 40 min → 1 message; after 61 min → second).
- **Files:** `server/src/rating/runner.ts`, `server/src/container.ts`, `server/src/test-doors/{rating,registry}.ts`, doors tests, `server/test/integration/rating-snapshot.int.test.ts`. **Verify:** server files; one int file. **Rules:** security.

### PB5 — Event notifications (L2 after PB7, sonnet — subscribers by recipe; files disjoint from PB3/PB4)
#### W47 — Unsubscribe token codec (pure)
- **Serves:** AC-62, FR-PRIV-02. **Do:** `domain/notifications/unsubscribe.ts` per [П-12] (`encode(subject, key)`, `decode(token, key)` → subject|null); unit: round trip, tamper → null, token has no `@` and no subject id substring.
- **Files:** `server/src/domain/notifications/unsubscribe.ts`, `server/test/unit/unsubscribe-token.test.ts`. **Verify:** server files.
#### W48 — Stamp, merged, reply subscribers
- **Serves:** AC-53, AC-54, AC-55, NFR-10. **Do:** `notifications/{passport,chat}.ts`: `passport.stamp-granted` → `stamp:<season>:<eventId>` (`href` passport) + `goal`/`streak` per `newKeys` (keys as is, `waves.md:316`); `passport.merged` → `goal`/`streak` only; `chat.reply` → active pass + `reply` on → `reply:<season>:<messageId>` `{messageId, nick, text≤90}`; rows in `subscribers.ts`; `notifications-events.int` (3 countries → stamp + `goal:<season>:countries:3`; merged; reply no pass/pass/held→released; log capture without text).
- **Files:** `server/src/notifications/{passport,chat}.ts`, `server/src/registries/subscribers.ts`, `server/test/integration/notifications-events.int.test.ts`. **Verify:** server files; one int file.
#### W49 — Early `live`
- **Serves:** AC-57. **Do:** `notifications/liveEarly.ts` on `live.changed` (SPEC-12 topic, to confirm name/payload): main source went live before T−15 → same `live` key for scheduled subjects with pass (reuse the W20 query); row in `subscribers.ts`; case in `notifications-events.int` (flip at T−40 → item; T−15 job → no second).
- **Files:** `server/src/notifications/liveEarly.ts`, `server/src/notifications/live.ts` (export the query), `server/src/registries/subscribers.ts`, same int file. **Verify:** server files.

### PB6 — Reminder mails and unsubscribe (L2 after PB5 and PB3, sonnet — mail job by recipe; security review covers the exempt route)
#### W50 — Job, template, route
- **Serves:** AC-59, AC-60, AC-62, AC-63, NFR-7, NFR-10, NFR-11. **Do:** `notifications/reminderMail.ts` per [П-11] (+ pure capacity estimate in `domain/notifications/settings.ts` or a new `capacity.ts`); row `notif-reminder-mail` in `moments.ts`; template `mail/templates/reminder.ts` (4 locales, event list, unsubscribe link + headers; mail port header support to confirm/add); `endpoints/unsubscribe.ts` per [П-12] (writes through `profiles.patch`), row in `routes.ts`; `reminder-mail.int` (eligible with 2 events same midnight → 1 letter listing 2; unverified/no pass/toggle off/guest → 0; jump to T−9 → none + `reminder.skipped-late`; two runs → one letter; ceiling 100 estimate 40 → alarm), `unsubscribe.int` (GET 303 and POST 204 flip the toggle; tampered → 400 no change; URL regex no `@`/no id; log has no token); `reminder-capacity.test.ts`.
- **Files:** `server/src/notifications/reminderMail.ts`, `server/src/domain/notifications/capacity.ts`, `server/src/registries/{moments,routes}.ts`, `server/src/mail/templates/reminder.ts`, `server/src/mail/ports.ts` (+ adapters if headers missing, to confirm), `server/src/endpoints/unsubscribe.ts`, tests `server/test/integration/{reminder-mail,unsubscribe}.int.test.ts`, `server/test/unit/reminder-capacity.test.ts`. **Verify:** server files; one int file each. **Rules:** security (`sameOriginExempt`), escalate to opus per `run-plan-auto` §3 on any failed attempt.

### PB7 — Rating web, reply text, unsubscribe strip (L2, sonnet)
#### W51 — Rating http adapter
- **Serves:** AC-40. **Do:** `lib/api/http/rating.ts` (board = public GET + mine GET merged; subscribe `rating` channel with transport, else poll 60 s; vote PUT → `{ok}|{reason}`); `HTTP_DOMAINS` += `rating`; factory; unit test. **Files:** `lib/api/http/{rating,domains,index}.ts`, `tests/unit/api/rating-http.test.ts`. **Verify:** web files.
#### W52 — Suite, sim
- **Serves:** AC-40, AC-45. **Do:** `tests/contract/rating.{suite,http.test}.ts`, `tests/unit/api/rating-contract.test.ts`; `lib/api/sim/rating.ts` returns the same reasons (stamp/window/rateable via rules). **Files:** those. **Verify:** web files; contract run `--sim-only`.
#### W53 — Hook reason, zero-vote row, strings
- **Serves:** AC-51, AC-52, NFR-8. **Do:** `lib/api/hooks/rating.ts` `vote` → reason; failure message uses `rating.vote.fail.<reason>`; `RatingPage.tsx` zero-vote rows last, no place/stars, existing «Ще немає оцінок»; `messages/*` keys (reasons, `account.unsubscribed.reminders`); tests `rating-hooks.test.tsx`, `rating.test.tsx`.
- **Files:** `lib/api/hooks/rating.ts`, `components/rating/RatingPage.tsx` (+ `RatePanel.tsx`/`StampRate.tsx` only for the reason text, to confirm), `messages/{uk,en,es,fr}.json`, those tests. **Verify:** web files.
#### W54 — Reply plain text, unsubscribe strip
- **Serves:** AC-56, AC-62 (site side). **Do:** RTL test: `<img onerror>` in reply text renders literally (fix `NotificationsBody.tsx` only if it fails); account page reads `?unsubscribed=reminders` → existing `Strip` (host file to confirm: `components/account/*`).
- **Files:** `components/notifications/NotificationsBody.tsx`, account strip host, `tests/unit/notifications/notifications.test.tsx`. **Verify:** web files.

### PB8 — e2e, load, docs patch B (alone after PB4, PB6, PB7; sonnet)
#### W55 — e2e
- **Serves:** AC-58, AC-40, AC-51, AC-52. **Do:** un-skip `us16-notifications` on the http build (stamp via presence door → bell item; reply via chat door); `us12-rating-http.spec.ts` (vote with stamp, refusal reasons via clock door, zero-vote row). **Files:** `tests/e2e/us16-notifications.spec.ts`, `tests/e2e/server-clock/us12-rating-http.spec.ts`. **Verify:** http e2e.
#### W56 — k6 vote and docs patch B
- **Serves:** NFR-5, spec Docs patch (B), OQ-1 hand-over. **Do:** `server/load/rating/vote.js` + runner row; `spec-19/docs-patch-B.md`: `frontend-seam.md` §3.9 (rating routes, channel, reasons), §3.10 (event kinds, reminder unsubscribe), `docs/site/rating.md` (zero votes OQ-2, cadence vs «щохвилини» DR-13, failure text), `docs/site/notifications.md` (reminder toggle default off), `waves.md` SPEC-19 card done-when B and handoffs `:217`, `:240`, `:316`, `:337`, `:343`; `docs/services/mail.md` NFR-7 estimate; OQ-1 hand-over task (stamp mail) for the backlog; OQ-2/OQ-3 pending owner items.
- **Files:** `server/load/rating/vote.js`, `server/scripts/k6.mjs` (row, to confirm), `spec-19/docs-patch-B.md`. **Verify:** k6 smoke (in IB).

### IB — Part B integration pass (conductor) → **M-B**
Rebase on `master` → migration-safety check 5 + migcheck → one full verify per `.github/workflows/verify.yml` (the only full-suite run of the wave; int files one at a time) → contract run both columns (`rating`, `notifications`) → `pnpm build:int` + http e2e (`us16-notifications`, `us12-rating-http`, `notifications-http`) → `pnpm build:prelaunch:domain` + `check.mjs` (no regression of part A) → k6 `rating/vote.js` (NFR-5) → layout-fidelity on rating boards (390, 1440) → combined review of the part B diff (`security-reviewer` Opus: unsubscribe route/token, mail headers, vote tenancy, door; `architecture-reviewer` Sonnet) → one fix round → targeted re-run → merge, push, apply `docs-patch-B.md`, dashboard rows.

## Execution
| Lane / phase | Executor | Model | Work items | Files (disjoint) | Depends on | Parallel with | Isolation |
|---|---|---|---|---|---|---|---|
| P1 — contracts (A) | implementer | sonnet | W1–W3 | `packages/contracts/src/{notifications*,checkout*,schemas,index}.ts`, contracts tests, `lib/api/contracts/notifications.ts`, `lib/api/sim/NotificationsGenerator.tsx`, baseline | — | — | unit only |
| PA2 — storage, rules, rows (L1) | implementer | sonnet | W4–W6 | `server/src/migrations/**`, `server/src/domain/notifications/{keys,settings,merge,params}.ts`, `server/src/registries/{rateLimits,ops}.ts`, tests | P1 | PA7 | generator + migcheck: L2 runs no build/int meanwhile |
| PA7 — http adapter, sim, suite (L2) | implementer | sonnet | W23–W25 | `lib/api/http/{notifications,domains,index}.ts`, `lib/api/sim/notifications.ts`, `stores/notifications.ts`, `tests/contract/notifications.*`, `tests/unit/api/notifications-*`, `scripts/contract-run.mjs` | P1 | PA2 | unit; `--sim-only` |
| PA3 — store, service, routes (L1) | implementer | sonnet | W7–W10 | `server/src/notifications/{ports,store,service,publish,links,subjectData}.ts`, `server/src/endpoints/{notifications,deps}.ts`, `server/src/registries/{routes,authLinks,subjectData}.ts`, int tests | PA2 | PA8 | shared lock |
| PA8 — bell texts, finance (L2) | implementer | sonnet | W26, W28, W29 | `components/notifications/NotificationsBody.tsx`, `components/account/AccountNotifications.tsx`, `messages/*.json`, unit tests | PA7 | PA3 | unit only |
| PA4 — payments event, `pay`/`account`, `accountNotice` (L1) | implementer | **opus** — touches `server/src/payments/**`; after-commit event inside the order state machine | W11–W13, W16, W18 | `server/src/payments/{events,process,refunds,fromEnv}.ts`, `server/src/notifications/payments.ts`, `server/src/registries/subscribers.ts`, `server/src/endpoints/orders.ts`, int test | PA3 | PA9 | shared lock |
| PA9 — «Налаштуй акаунт» strip (L2) | implementer | sonnet | W30 | `components/checkout/ReturnNotice.tsx`, `components/prelaunch/PassPage.tsx`, unit test | PA8 | PA4 | unit only |
| PA6 — live job, door (L1) | implementer | **opus** — touches `server/src/test-doors/**` | W20–W22 | `server/src/notifications/live.ts`, `server/src/registries/moments.ts`, `server/src/test-doors/{notifications,registry}.ts`, doors tests, `notifications-live.int` | PA4 | PA10 | shared lock; load seed not while L2 builds |
| PA10 — prelaunch switch-over (L2) | implementer | sonnet | W31–W33 | `next.config.ts`, `lib/api/http/{prelaunchFactories,index}.ts`, `lib/prelaunch/**` (listed), `components/prelaunch/{SiteShell,ReminderWatcher}.tsx`, `scripts/prelaunch/check.mjs`, prelaunch tests | PA9 | PA6 | `build:prelaunch:domain` HEAVY — not while PA6 runs an int file |
| PA11 — e2e, screenshots | implementer | sonnet | W34–W36 | `tests/e2e/server-clock/{prelaunch-pass,pass-http,notifications-http,spec19-shots}.spec.ts`, board seeds | PA6, PA10 | PA12 | builds + Playwright HEAVY, alone |
| PA12 — docs patch A | implementer | sonnet | W37 | `spec-19/docs-patch-A.md` | PA4, PA10 | PA11 | text only |
| AP1 — «A-purchase» server (L1) | implementer | **opus** — touches `server/src/payments/**`; refusal before side effects, SPEC-17 int helpers | AW1–AW3 | `packages/contracts/src/checkout*.ts`, contracts checkout test, baseline, `server/src/payments/service.ts`, `server/src/endpoints/checkout.ts`, `server/test/integration/{checkout-start,orders-access,purchase-signin-attach}.int.test.ts`, `payments-support.ts` (+ guest-start int files) | P1 (logically); scheduled after PA11 frees the machine | AP2 (after AW1) | shared lock |
| AP2 — «A-purchase» web (L2) | implementer | sonnet | AW4–AW7 | `components/pass/PassBuy.tsx`, `components/auth/{AuthSteps,AuthParts}.tsx` (exports), `stores/{pass,resetDevice}.ts`, `lib/prelaunch/noApi/passBuyLinks.ts`, `messages/*.json`, `tests/unit/pass/*`, `tests/unit/prelaunch/pass-buy.test.tsx` | AW1 | AP1 (AW2–AW3) | prelaunch build HEAVY — not while AP1 runs an int file |
| AP3 — «A-purchase» e2e, Terms draft | implementer | sonnet | AW8, AW9 | `tests/e2e/server-clock/{prelaunch-pass,pass-http,spec19-shots}.spec.ts`, `us17-pass` spec, `spec-19/docs-patch-A.md` (append) | AP1, AP2, PA11, PA12 | — | builds + Playwright HEAVY, alone |
| IA → **M-A** | conductor | — | — | none | AP3 | — | see IA |
| PB1 — rating contracts, rules (B) | implementer | sonnet | W38, W39 | `packages/rules/**` (rating), `packages/contracts/src/{rating*,publicRoutes,schemas,index}.ts`, `lib/rating/rating.ts`, `lib/passport/passport.ts`, `lib/api/contracts/rating.ts`, baseline | M-A | — | unit only |
| PB2 — storage, rows, mail class (L1) | implementer | sonnet | W40–W42 | `server/src/migrations/**`, `server/src/registries/{rateLimits,ops}.ts`, `infra/ops/node/compose.yml`, `server/src/domain/mail/ceiling.ts`, tests | PB1 | PB7 | generator alone |
| PB7 — rating web, strings (L2) | implementer | sonnet | W51–W54 | `lib/api/http/{rating,domains,index}.ts`, `lib/api/sim/rating.ts`, `lib/api/hooks/rating.ts`, `components/rating/*`, `components/notifications/NotificationsBody.tsx`, account strip host, `messages/*.json`, `tests/contract/rating.*`, unit tests | PB1 | PB2, PB3 | unit; `--sim-only` |
| PB3 — votes, board (L1) | implementer | sonnet | W43–W45 | `server/src/rating/{ports,store,service,links,subjectData}.ts`, `server/src/endpoints/{rating,deps}.ts`, `server/src/registries/{routes,authLinks,subjectData}.ts`, int + edge test | PB2 | PB7, PB5 | shared lock |
| PB5 — event notifications (L2) | implementer | sonnet | W47–W49 | `server/src/domain/notifications/unsubscribe.ts`, `server/src/notifications/{passport,chat,liveEarly,live}.ts`, `server/src/registries/subscribers.ts`, tests | PB7 | PB3, PB4 | shared lock |
| PB4 — snapshot, leader, door (L1) | implementer | **opus** — touches `server/src/test-doors/**`; realtime publish cadence under a lease | W46 | `server/src/rating/runner.ts`, `server/src/container.ts`, `server/src/test-doors/{rating,registry}.ts`, doors tests, int test | PB3 | PB5, PB6 | shared lock |
| PB6 — reminder mails, unsubscribe (L2) | implementer | sonnet (escalate per `run-plan-auto` §3) | W50 | `server/src/notifications/reminderMail.ts`, `server/src/domain/notifications/capacity.ts`, `server/src/registries/{moments,routes}.ts`, `server/src/mail/**` (template, ports, adapters), `server/src/endpoints/unsubscribe.ts`, tests | PB5, PB3 | PB4 | shared lock |
| PB8 — e2e, k6, docs patch B | implementer | sonnet | W55, W56 | `tests/e2e/us16-notifications.spec.ts`, `tests/e2e/server-clock/us12-rating-http.spec.ts`, `server/load/rating/**`, `spec-19/docs-patch-B.md` | PB4, PB6, PB7 | — | builds HEAVY, alone |
| IB → **M-B** | conductor | — | — | none | PB8 | — | see IB |

**Critical path of part A:** P1 → PA2 → PA3 → PA4 → PA6 → PA11 → AP1/AP2 → AP3 → IA → M-A (L2: PA7 → PA8 → PA9 → PA10 runs beside L1 and finishes by PA6). The notifications part is complete and testable after PA11; «A-purchase» adds ~3 phases at the end and nothing waits on it, so if the Creem review needs part A sooner, the conductor may start AP1 ∥ AP2 right after PA4/PA9 instead (files are disjoint from PA6/PA10 except `messages/*.json` → then PA10 must finish before AW7). **Part B:** PB1 → PB2 → PB3 → PB4 ‖ (PB7 → PB5 → PB6) → PB8 → IB → M-B.

## Verification plan
| Command | Directory | Passing means |
|---|---|---|
| contracts `files` + `contract-surface.mjs --check` | `packages/contracts` | P1/PB1 green, baseline matches |
| rules `files` | `packages/rules` | PB1 green |
| web `files` on each phase's files | repo root | typecheck, lint, related tests green |
| server `files` on each phase's files | `server` | typecheck, lint, related unit tests green |
| one int file (per item) | `server` | named file green under the shared lock |
| migcheck | `server` | up/down/up clean, schema verified (PA2, PB2, IA, IB) |
| `node scripts/contract-run.mjs` (`--sim-only` in PA7/PB7) | repo root | `notifications` (A), `rating` (B), `checkout` green on both columns |
| `pnpm build:prelaunch:domain` + `check.mjs` | repo root | PA10, IA, IB |
| `pnpm build:int` + http e2e; prelaunch e2e | repo root | AC-8, AC-29…AC-31, AC-33, AC-39 (IA); AC-40, AC-58 (IB) |
| screenshots 1440/390 + layout-fidelity | repo root | IA set reviewed by the conductor; existing boards within threshold |
| k6 `rating/vote.js` | `server` | NFR-5 (IB) |
| IA: targeted full verify of touched packages | per IA step 2 | part A green |
| IB: full verify per `verify.yml` | each package | the only full-suite run |

## Assumptions
- `users.id` is compared as text with subject columns (`process.ts:89` uses `id::text`).
- Code and Google sign-in produce accounts with `email_verified=true` (SPEC-10; Google per `instance.ts:146`), so the AP1 refusal of unverified accounts only bites accounts whose email changed without verification (to confirm in AW2's test).
- The prelaunch bundle already contains the auth hooks used by `/login/` (`next.config.ts:86-87` comment), so AW6 adds no new modules beyond the card.
- The scheduler groups all moments of one instant per action, so one `notif-reminder-mail` run sees every event of one midnight (`registries/moments.ts:3-10`).
- The internal bus delivers in every process; keyed inserts make that safe ([П-4]).
- Test doors count is 43 after SPEC-17 (`test-doors/registry.ts:3`).
- Machine limits as in the header; run-plan-auto escalates sonnet → opus per its §3.

## Open questions
None blocking. OQ-1 (stamp mail) → Non-goal, hand-over in docs patch B; OQ-2 → AC-52 default; OQ-3 as worded is moot (no account is created by a purchase); the Terms 6.5 replacement (AW9) awaits the owner's «ок» on wording only — it blocks no code. Spec clarifications 1–17 and `acs-purchase-A.md` go to spec-creator/owner; all are implemented the stated way. Owner-gated (not code): `T2F_GOOGLE_*` on the production node for Google in the card on `time2fest.com` (M-A step 6).

## Research used
- Planner reads: spec (whole), `spec-19/research.md` (digest §A–§E), `docs/backend/sdd-routing.md`, SPEC-17 plan (structure); code: `server/src/events/{ports,bus}.ts`, `server/src/registries/{subscribers,moments}.ts` (heads), `server/src/payments/process.ts:37-154`, `server/src/presence/events.ts:40-75`, `server/src/auth/instance.ts:100-269`, `server/src/auth/codeFlow.ts:1-40`, `server/src/endpoints/types.ts:225-290`, `packages/rules/src/time/{season,divergent,constants}.ts`, `server/src/domain/scheduler/late.ts:1-20`, `server/src/rights/schedule.ts:1-40`, `lib/api/http/{domains,checkout}.ts`, `next.config.ts:80-110`, `scripts/prelaunch/check.mjs:70-125`, `infra/ops/node/compose.yml:61`, migration list and `spec11_rights` (`profiles.schedule text[]`).
- Routed skills are named, not restated: onion-architecture, frontend-ui-architecture, security, contract-conformance, migration-safety, seed-and-fixtures, next-best-practices, react-best-practices, react-testing-library, layout-fidelity.
- No planner researchers dispatched: no new library or external protocol; Better Auth facts that matter are verified by int tests (AW2, AW3) and listed under Assumptions.

## Rollback / blast radius
- Part A revert: migration only adds two tables and one index; `down` drops them; the old image never reads them. Reverting «A-purchase» alone (AP1–AP3) restores SPEC-17 guest checkout; accounts made by in-card sign-in are ordinary SPEC-10 accounts.
- Payments are unaffected if the notifications subscriber fails (event after commit; payments never waits for it).
- Prelaunch: if the server is unreachable the bell shows the existing error board state; static pages unaffected; the demo on Vercel stays `sim`.
- Part B revert: drops rating/reminder tables; the reminder toggle is off by default, so no mail goes out unless a person opted in.
