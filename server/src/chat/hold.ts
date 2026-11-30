/**
 * The hold pipeline of the chat (SPEC-16 [П-3]; AC-7 … AC-10, AC-14, AC-15, AC-54), application ring.
 *
 * - `start(row)`: the async verdict of a new author's held message (in-process promise, never awaited by send). While
 *   the moderation task is in state `fallback` (W22, AC-20) no AI is asked: the fallback filter decides at once.
 * - `sweep(now)`: the 1 s ticker; held rows of new authors with no decision 5 s after `held_at` (slow AI, or a node
 *   that restarted) are decided by the fallback filter and raise `chat/hold-overdue` (AC-10, AC-54).
 * - review timeout (SPEC-16 AC-11, OQ-4; same sweep): a queued `review` row the owner did not handle within
 *   `reviewHoldMinutes` of entering the queue becomes `hidden`; its open item turns `auto-hidden` and stays in the list.
 * - `releaseHidden(id)`: the owner restores such an auto-hidden row (held, never shown) → released as on `ok`.
 * - `decide(...)`: every decision is one conditional UPDATE (`ChatHoldStore.claimDecision`) — the only gate, so the
 *   runner, the sweeper, other nodes, the owner and the author never decide one message twice (EC-2, EC-3).
 *
 * Release = `moderation='ok'`, `created_at = now` (server clock, [А5]) → the room `messages` event, observers and
 * `chat.reply`; every held → ok/hidden decision also sends the author's personal `update` ([А6], AC-14). Log lines and
 * alarms carry the message id at most — never the text, the nick or the subject (NFR-6).
 */
import { fallbackDue, holdDecision, HOLD_FALLBACK_MS, type HoldEvent } from '../domain/chat/hold';
import { reviewDueBefore } from '../domain/chat/queue';
import type { Outcome as VerdictOutcome } from '../domain/moderation/verdict';
import type { Alarm, FastStore } from '../ports';
import type { RightsDb } from '../rights/ports';
import { publishReply, type ChatEventPorts } from './events';
import { runObservers, type ChatObserver, type ChatObserverCtx } from './observers';
import type { ChatMessageRow, HoldOutcome, QueueStore } from './ports';
import type { ChatPublisher } from './publisher';
import type { HoldStore as ChatHoldStore } from './ports';

/** Rows decided per sweep pass (the rest go next second). */
export const SWEEP_LIMIT = 100;
/** The sweeper's period on real time. */
export const HOLD_SWEEP_MS = 1_000;

export interface ChatHoldDeps {
  db(): Promise<RightsDb>;
  holds: ChatHoldStore;
  queue: Pick<QueueStore, 'upsert' | 'remove' | 'get' | 'setState'>;
  publisher: Pick<ChatPublisher, 'publishMessages' | 'publishPersonal'>;
  observers: readonly ChatObserver[];
  observerCtx(now: number): ChatObserverCtx;
  events: ChatEventPorts;
  /** The AI verdict of a held message (thresholds of the moment applied by the wiring). A throw leaves it to the sweeper. */
  verdict(text: string): Promise<VerdictOutcome>;
  /** `fallbackVerdict(kind 'message')` of `@time2fest/rules/text/fallback`. */
  fallback(text: string): 'allow' | 'block';
  /** True while the moderation task is in state `fallback` (no provider call is made then). Absent → never. */
  fallbackNow?(): boolean;
  clock: { now(): number };
  alarm: Alarm;
  log: { warn(fields: Record<string, unknown>): void };
  fallbackMs?: number;
  /** `reviewHoldMinutes` of the chat moderation settings (AC-11); absent → the review timeout never runs. */
  reviewHoldMinutes?(): Promise<number>;
}

export interface ChatHold {
  /** Hands a new author's held row to the async verdict (not awaited). */
  start(row: ChatMessageRow): void;
  /** A trusted author's `review` (AC-5) or an async `review` (AC-9): the owner queue item `kind:'held'`. */
  queueReview(row: ChatMessageRow, now: number): Promise<void>;
  /** One decision through the conditional UPDATE; the effects run only for the winner. Returns the winner's row. */
  decide(id: string, outcome: HoldOutcome, opts?: { unqueued?: boolean }): Promise<ChatMessageRow | null>;
  /** Restore of an auto-hidden review row (held, never published): ok with `createdAt = now`, then the release effects. */
  releaseHidden(id: string): Promise<ChatMessageRow | null>;
  /** The review timeout pass at `now` (also part of `sweep`): returns how many rows it hid. */
  reviewTimeouts(now: number): Promise<number>;
  /** One sweeper pass at server time `now` (fallback, then review timeout); returns how many rows it decided. */
  sweep(now: number): Promise<number>;
  /** Resolves when every async verdict started so far has finished (tests, door flush). */
  settled(): Promise<void>;
}

export function createChatHold(deps: ChatHoldDeps): ChatHold {
  const fallbackMs = deps.fallbackMs ?? HOLD_FALLBACK_MS;
  const running = new Set<Promise<void>>();

  function track(p: Promise<void>): void {
    running.add(p);
    void p.finally(() => running.delete(p));
  }

  async function effects(row: ChatMessageRow): Promise<void> {
    const now = deps.clock.now();
    const subject = row.subjectId;
    if (row.moderation === 'ok') {
      const status = await deps.publisher.publishMessages(row.room, [row]).catch(() => 'failed' as const);
      if (status === 'failed') deps.log.warn({ event: 'chat-release-publish', result: status });
      void runObservers(deps.observers, (o) => o.onAccepted(row, deps.observerCtx(now)))
        .then((failed) => {
          if (failed > 0) deps.log.warn({ event: 'chat-observer-failed', failed });
        })
        .catch(() => deps.log.warn({ event: 'chat-observer-failed' }));
      if (row.replyTo !== null && subject !== null && row.replyToSubject !== null && row.replyToSubject !== subject) {
        await publishReply(deps.events, { toSubject: row.replyToSubject, fromSubject: subject, messageId: row.id, replyToId: row.replyTo.id, room: row.room });
      }
    }
    if (subject !== null) {
      const patch = row.moderation === 'ok' ? { moderation: 'ok' as const, createdAt: row.createdAt } : { moderation: 'hidden' as const };
      await deps.publisher.publishPersonal(subject, { type: 'update', room: row.room, id: row.id, patch }).catch(() => 'failed' as const);
    }
  }

  async function decide(id: string, outcome: HoldOutcome, opts?: { unqueued?: boolean }): Promise<ChatMessageRow | null> {
    const won = await deps.holds.claimDecision(await deps.db(), id, outcome, deps.clock.now(), opts);
    if (won === null) return null;
    await effects(won);
    return won;
  }

  async function queueReview(row: ChatMessageRow, now: number): Promise<void> {
    const db = await deps.db();
    await deps.queue.upsert(db, { messageId: row.id, room: row.room, kind: 'held', state: 'open', reporters: 0, firstAt: now, lastAt: now, restoredAt: null });
    // Lost to the sweeper or the author between the verdict and the insert: no item for a decided row.
    if (!(await deps.holds.stillHeld(db, row.id))) await deps.queue.remove(db, row.id);
  }

  /** Applies one event to a held row the caller read (pure rule first, the conditional UPDATE decides the race). */
  async function apply(row: ChatMessageRow, event: HoldEvent): Promise<ChatMessageRow | null> {
    const step = holdDecision({ moderation: row.moderation, decidedAt: row.decidedAt ?? null, deleted: row.deletedAt !== null, queued: false }, event);
    if (step.kind === 'decide') return decide(row.id, step.outcome, { unqueued: true });
    if (step.kind === 'queue') await queueReview(row, deps.clock.now());
    return null;
  }

  async function byFallback(row: ChatMessageRow, now: number): Promise<boolean> {
    if (!fallbackDue(row.heldAt ?? null, now)) return false;
    const won = await apply(row, { kind: 'fallback', outcome: deps.fallback(row.text ?? '') });
    if (won === null) return false;
    deps.alarm.raise({ level: 'log', source: 'chat', code: 'chat/hold-overdue', details: { id: row.id, ageMs: now - (row.heldAt ?? now) } });
    return true;
  }

  async function releaseHidden(id: string): Promise<ChatMessageRow | null> {
    const won = await deps.holds.reopenHidden(await deps.db(), id, deps.clock.now());
    if (won === null) return null;
    await effects(won);
    return won;
  }

  async function reviewTimeouts(now: number): Promise<number> {
    if (deps.reviewHoldMinutes === undefined) return 0;
    const db = await deps.db();
    const rows = await deps.holds.reviewDue(db, reviewDueBefore(now, await deps.reviewHoldMinutes()), SWEEP_LIMIT);
    let hidden = 0;
    for (const row of rows) {
      try {
        // Not `unqueued`: a queued row is decided by the owner or by this timeout, through the same gate.
        if ((await decide(row.id, 'hidden')) === null) continue;
        hidden += 1;
        const item = await deps.queue.get(db, row.id);
        // An item the owner already closed stays closed; an open one stays listed as `auto-hidden` ([А17]).
        if (item !== null && item.state === 'open') await deps.queue.setState(db, row.id, 'auto-hidden');
      } catch {
        deps.log.warn({ event: 'chat-review-timeout-failed' });
      }
    }
    return hidden;
  }

  return {
    releaseHidden,
    reviewTimeouts,
    start(row) {
      if (deps.fallbackNow?.() === true) {
        // AI in fallback: the filter's outcome now, no 5 s wait and no overdue alarm (it is not overdue).
        track(
          apply(row, { kind: 'fallback', outcome: deps.fallback(row.text ?? '') }).then(
            () => undefined,
            () => deps.log.warn({ event: 'chat-hold-decide-failed' }),
          ),
        );
        return;
      }
      const run = (async () => {
        let outcome: VerdictOutcome;
        try {
          outcome = await deps.verdict(row.text ?? '');
        } catch {
          deps.log.warn({ event: 'chat-hold-verdict-failed' });
          return;
        }
        // A late verdict (after the fallback, EC-3) or one after the author's remove (EC-2) loses the UPDATE.
        await apply(row, { kind: 'verdict', outcome });
      })().catch(() => deps.log.warn({ event: 'chat-hold-decide-failed' }));
      track(run);
      // The deadline on this node: the fallback decides once 5 s of server time have passed (the sweeper is the net).
      const delay = Math.max(0, (row.heldAt ?? deps.clock.now()) + fallbackMs - deps.clock.now());
      const timer = setTimeout(() => {
        track(byFallback(row, deps.clock.now()).then(
          () => undefined,
          () => deps.log.warn({ event: 'chat-hold-decide-failed' }),
        ));
      }, delay);
      timer.unref?.();
      void run.finally(() => clearTimeout(timer));
    },
    queueReview,
    decide,
    async sweep(now) {
      const rows = await deps.holds.overdue(await deps.db(), now - fallbackMs, SWEEP_LIMIT);
      let decided = 0;
      for (const row of rows) {
        try {
          if (await byFallback(row, now)) decided += 1;
        } catch {
          deps.log.warn({ event: 'chat-hold-decide-failed' });
        }
      }
      return decided + (await reviewTimeouts(now));
    },
    async settled() {
      while (running.size > 0) await Promise.all([...running]);
    },
  };
}

/** Positive answers ("trusted") are cached this long per subject; a new author is always asked again. */
export const TRUSTED_CACHE_MS = 60_000;

/** Fast-store key of the cached "trusted" answer (erase deletes it, S16-06). */
export const trustedKey = (subject: string): string => `chat:trusted:${subject}`;

/**
 * [А2] "New author" = fewer than `newAuthorMessages` ok messages across rooms. Only the trusted answer is cached (fast
 * store, 60 s): a count only grows by releases, so a cached "trusted" is never wrong for long, and a new author's
 * release is seen on the next send. The cache key holds the subject id (a key, never a log line).
 */
export function createNewAuthorCheck(deps: { db(): Promise<RightsDb>; holds: Pick<ChatHoldStore, 'countOk'>; fast(): FastStore | undefined }) {
  return async (subject: string, newAuthorMessages: number): Promise<boolean> => {
    const key = trustedKey(subject);
    const fast = deps.fast();
    const cached = await fast?.get(key).catch(() => null);
    if (cached === String(newAuthorMessages)) return false;
    const count = await deps.holds.countOk(await deps.db(), subject, newAuthorMessages);
    if (count < newAuthorMessages) return true;
    await fast?.set(key, String(newAuthorMessages), TRUSTED_CACHE_MS).catch(() => undefined);
    return false;
  };
}
