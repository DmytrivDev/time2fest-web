/**
 * The review worker (SPEC-21b), ring 3: one process at a time (lease `live-review`) shows waiting streams to the judge
 * and to the owner, and hears the owner's taps.
 *
 * A pass: a fresh check of what is about to be shown → the judge (wakes the cloud agent, or asks the API reserve) →
 * Telegram: messages whose video changed are edited, what the judge did by itself is told silently, what waits is asked,
 * what the owner put there themselves is not asked,
 * nearest midnight first, there in the order of `reviewPlan` and within the limits of open questions, ≤ 1 message per `messagePaceMs`, more than `groupOver` as one message.
 * The question waits for the judge `judgeWaitMs` at most; a later verdict is edited into it. `poll` is the long poll of
 * the taps. A tap counts only from the owner in the private chat with the bot; in a group there are no buttons.
 * The mode `off`: nothing is judged or asked. Without Telegram or a judge the rest goes on (the admin queue too).
 * Logs and alarms carry codes and counts only.
 */
import { isFacebookId } from '@time2fest/contracts';
import type { ReviewOpinion, ReviewQueueValue } from '@time2fest/contracts';
import type { Actor } from '../audit/ports';
import { autopilotMayTouch } from '../domain/live/autopilot';
import type { LiveEvent } from '../domain/live/moment';
import { quotaDay } from '../domain/live/quota';
import { claimed, isCheck, judgeWaitMs, REVIEW_DEFAULTS, withinAskLimits } from '../domain/live/review';
import { agentItem, applyVerdict, claimForJudge, decideByOwner, doubted, itemsForJudge, loadPlan, nearestFirst, releaseClaim, saveReview, type LoadedPlan, type ReviewDeps, type ReviewPlace } from './reviewDecide';
import { cardMessage, digestOf, groupMessage, parseCallback, plainLine, REFUSAL_TEXT, sameEvent, type CardContext } from './reviewMessages';
import type { LiveLease, StoredCandidate } from './ports';
import type { ApiJudge, FireJudge, PictureSource, ReviewPicture, ReviewTelegram, TelegramTap } from './reviewPorts';
import { clockGuesses, recheckCandidates } from './sources';

export const LIVE_REVIEW_LEASE = 'live-review';
export const REVIEW_PASS_MS = 10_000;
const LEASE_TTL_MS = 60_000;
/** The counter row of the API judge's calls in `live_quota`. */
export const CLAUDE_COUNTER = 'agent:claude-review' as const;
const API_HOLDER = 'api';
const API_PER_PASS = 6;
const EDIT_PACE_MS = 1_000;
const RECHECK_PACE_MS = 2 * 60_000;
/** Failed starts in a row that raise the alarm, and the pause after a failure (doubles). */
const FIRE_FAILS_ALARM = 3;
const FIRE_BACKOFF_MS = 5 * 60_000;
const FIRE_BACKOFF_MAX_MS = 20 * 60_000;
const POLL_BACKOFF_MS = 30_000;
/** Messages are kept up to date this long after midnight. */
const EDIT_AFTER_MS = 3 * 3_600_000;
const ALARM_SOURCE = 'live';

export const TELEGRAM_OWNER: Actor = Object.freeze({ kind: 'owner', id: 'telegram', label: 'telegram' });

export interface ReviewWorkerDeps extends ReviewDeps {
  lease: LiveLease;
  telegram?: { api: ReviewTelegram; chatId: string };
  /** The review tab of the admin, `https://…/admin?tab=live`. */
  adminUrl: string | null;
  /** The cloud agent (first choice) and the API judge (reserve). */
  cloud?: FireJudge;
  api?: { judge: ApiJudge; picture: PictureSource; dailyCalls: number };
  /** Real time for pauses; tests give their own. */
  wall?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface ReviewReport {
  ran: boolean;
  fired: number;
  judged: number;
  sent: number;
  edited: number;
}

export interface ReviewWorker {
  tick(): Promise<ReviewReport>;
  /** One long poll; returns at once when another process holds the lease. */
  poll(): Promise<number>;
  /** Ends the long poll, starts nothing more and lets the lease go. */
  release(): Promise<void>;
}

/** A private chat: its id is the owner's own id. */
export const isPrivateChat = (chatId: string): boolean => /^[1-9]\d{0,18}$/.test(chatId);

export const judgeKind = (d: Pick<ReviewWorkerDeps, 'cloud' | 'api'>): ReviewQueueValue['judge'] => (d.cloud ? 'cloud' : d.api ? 'api' : 'none');

export function createReviewWorker(deps: ReviewWorkerDeps): ReviewWorker {
  const r = deps.review ?? REVIEW_DEFAULTS;
  const wall = deps.wall ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((res) => void setTimeout(res, ms).unref?.()));
  const abort = new AbortController();
  const taps = deps.telegram !== undefined && isPrivateChat(deps.telegram.chatId);
  /** When a waiting video was first seen by this process (the wait for the judge). */
  const seen = new Map<string, number>();
  /** Videos an already started cloud run will take, until then. */
  const firedFor = new Map<string, number>();
  /** The last fresh check asked for, in real time: a failed one is not repeated on every pass. */
  const checkedAt = new Map<string, number>();
  const pictures = new Map<string, { jpeg: Uint8Array; at: number }>();
  let lastFireAt = -Infinity;
  let fireNotBefore = -Infinity;
  let fireFails = 0;
  let apiFullDay = '';
  let sendNotBefore = -Infinity;
  let lastSentAt = -Infinity;
  let offset: number | undefined;
  let running = false;
  let conflictTold = false;

  const hold = async () => !abort.signal.aborted && (await deps.lease.acquire(LIVE_REVIEW_LEASE, LEASE_TTL_MS));

  // ---- the judge ----

  async function wakeCloud(fire: FireJudge, events: ReadonlyMap<string, LiveEvent>, loaded: LoadedPlan): Promise<number> {
    const now = deps.clock.now();
    const at = wall();
    const wanted = (await itemsForJudge(deps, events, loaded)).filter((c) => (firedFor.get(c.videoId) ?? 0) <= at);
    if (!wanted.length || at < fireNotBefore || at - lastFireAt < r.fireEveryMs) return 0;
    // Only checks after the autopilot: no waiting video needs them, so they do not spend the starts of an hour.
    if (wanted.every(isCheck) && wanted.length < r.claimMax && at - lastFireAt < r.checkFireEveryMs) return 0;
    const urgent = wanted.some((c) => (events.get(c.eventId ?? '')?.moment ?? Infinity) - now < r.urgentMs);
    const waited = Math.max(...wanted.map((c) => now - (seen.get(c.videoId) ?? now)));
    // A re-look has no question behind it, so it never waits for a batch.
    if (!urgent && waited < r.gatherMs && wanted.length < r.claimMax && wanted.every((c) => c.state === 'proposed')) return 0;
    lastFireAt = at;
    const result = await fire(wanted.length);
    if (result.ok) {
      fireFails = 0;
      for (const c of wanted.slice(0, r.claimMax)) firedFor.set(c.videoId, at + r.claimMs);
      return 1;
    }
    fireFails += 1;
    fireNotBefore = at + (result.retryAfterMs ?? Math.min(FIRE_BACKOFF_MS * 2 ** (fireFails - 1), FIRE_BACKOFF_MAX_MS));
    const details = { status: result.status ?? 0 };
    if (fireFails === FIRE_FAILS_ALARM) deps.alarm.raise({ level: 'page', source: ALARM_SOURCE, code: 'live/review-judge-down', details });
    else deps.alarm.raise({ level: 'log', source: ALARM_SOURCE, code: 'live/review-fire-failed', details });
    return 0;
  }

  async function lookThroughApi(api: NonNullable<ReviewWorkerDeps['api']>, events: ReadonlyMap<string, LiveEvent>, places: ReadonlyMap<string, ReviewPlace>): Promise<number> {
    const day = quotaDay(deps.clock.now(), deps.cfg.dayTimeZone);
    if (apiFullDay === day) return 0;
    const { items } = await claimForJudge(deps, API_HOLDER, API_PER_PASS);
    const one = async (c: StoredCandidate): Promise<number> => {
      const now = deps.clock.now();
      const event = events.get(c.eventId ?? '');
      let opinion: ReviewOpinion | null = null;
      if (event && (await deps.quota.charge(day, CLAUDE_COUNTER, 1)) <= api.dailyCalls) {
        const jpeg = await api.picture(c.videoId);
        const before = pictures.get(c.videoId);
        const shown: ReviewPicture[] = [];
        // An older picture that differs proves both are frames of the stream.
        if (jpeg && before && !Buffer.from(before.jpeg).equals(jpeg)) shown.push({ jpeg: before.jpeg, minutesAgo: Math.max(1, Math.round((now - before.at) / 60_000)) });
        if (jpeg) {
          shown.push({ jpeg, minutesAgo: 0 });
          pictures.set(c.videoId, { jpeg, at: now });
        }
        opinion = await api.judge(agentItem(c, places.get(event.eventId), event, now), shown);
      } else if (event) {
        if (apiFullDay !== day) deps.alarm.raise({ level: 'log', source: ALARM_SOURCE, code: 'live/review-calls-spent', details: { limit: api.dailyCalls } });
        apiFullDay = day;
      }
      if (!opinion) {
        await releaseClaim(deps, c.videoId, API_HOLDER);
        return 0;
      }
      await applyVerdict(deps, { videoId: c.videoId, opinion, holder: API_HOLDER });
      return 1;
    };
    const done = await Promise.all(items.map((c) => one(c)));
    return done.reduce((a, b) => a + b, 0);
  }

  const cloudUp = () => deps.cloud !== undefined && fireFails === 0;
  const judgeUp = () => cloudUp() || (deps.api !== undefined && apiFullDay !== quotaDay(deps.clock.now(), deps.cfg.dayTimeZone));

  // ---- Telegram ----

  const contextOf = (places: ReadonlyMap<string, ReviewPlace>, event: LiveEvent, at: number, clockGuess: boolean): CardContext => ({ clockGuess, place: places.get(event.eventId), moment: event.moment, at, taps, adminUrl: deps.adminUrl });

  /** Sends with the pace; `null` = not sent, the pass stops sending. */
  async function paced(m: Parameters<ReviewTelegram['send']>[1], silent: boolean): Promise<number | null> {
    const t = deps.telegram;
    if (!t || wall() < sendNotBefore) return null;
    const pause = lastSentAt + r.messagePaceMs - wall();
    if (pause > 0) await sleep(pause);
    if (!(await hold())) return null;
    lastSentAt = wall();
    const sent = await t.api.send(t.chatId, m, silent);
    if (sent.ok) return sent.value;
    sendNotBefore = wall() + (sent.retryAfterMs ?? POLL_BACKOFF_MS);
    return null;
  }

  async function show(c: StoredCandidate, event: LiveEvent, places: ReadonlyMap<string, ReviewPlace>, clockGuess: boolean): Promise<boolean> {
    const t = deps.telegram;
    const msg = c.review?.msg;
    if (!t || !msg) return false;
    const m = cardMessage(c, contextOf(places, event, c.askedAt ?? deps.clock.now(), clockGuess));
    const shown = digestOf(m);
    if (shown === msg.shown) return false;
    const edited = await t.api.edit(t.chatId, msg.id, m);
    // A message that cannot be edited any more (deleted by the owner) is not tried again.
    if (!edited.ok && (edited.status === undefined || edited.status === 429 || edited.status >= 500)) {
      if (edited.retryAfterMs) sendNotBefore = wall() + edited.retryAfterMs;
      return false;
    }
    await saveReview(deps, c.videoId, (have) => (have.msg ? { ...have, msg: { ...have.msg, shown } } : null));
    return true;
  }

  async function talk(events: ReadonlyMap<string, LiveEvent>, places: ReadonlyMap<string, ReviewPlace>, off: boolean): Promise<{ sent: number; edited: number }> {
    const out = { sent: 0, edited: 0 };
    if (!deps.telegram) return out;
    const now = deps.clock.now();
    const eventOf = (c: StoredCandidate) => events.get(c.eventId ?? '');
    const touched = await deps.streams.candidates({ reviewed: true });
    const known = [...events.values()];
    const shownGuesses = await clockGuesses(deps, touched.filter((c) => c.review?.msg), known);
    for (const c of touched) {
      const event = eventOf(c);
      if (!c.review?.msg || !event || now > event.moment + EDIT_AFTER_MS || wall() < sendNotBefore) continue;
      if (await show(c, event, places, shownGuesses.has(c.videoId))) {
        out.edited += 1;
        await sleep(EDIT_PACE_MS);
      }
    }
    if (off) return out;
    const silent = (await deps.streams.decider()) === 'night';
    const unasked = (c: StoredCandidate) => c.state === 'proposed' && c.askedAt == null;
    /** What the judge did and no message shows yet; a video it took off again gets a message of its own. */
    const untold = (c: StoredCandidate) => {
      const rv = c.review;
      return rv?.acted !== undefined && (!rv.msg || rv.acted === 'removed') && (rv.actedAt ?? 0) > (c.askedAt ?? -Infinity);
    };
    /** What the owner is asked to take off or leave (setting «сам»). */
    const unsettled = (c: StoredCandidate) => doubted(c) && (c.review?.doubt ?? 0) > (c.askedAt ?? -Infinity);
    const doubts = touched.filter((c) => eventOf(c) && unsettled(c) && now <= (eventOf(c) as LiveEvent).moment + deps.cfg.windowAfterMs);
    const told = touched.filter((c) => eventOf(c) && untold(c) && now <= (eventOf(c) as LiveEvent).moment + EDIT_AFTER_MS);
    // The judge may have published or rejected some a moment ago: the plan is read again.
    const { plan, sourcesOf } = await loadPlan(deps, events);
    const ready = (c: StoredCandidate) => {
      if (!autopilotMayTouch(c.stateChangedBy)) return false;
      const wait = c.review?.opinion || isFacebookId(c.videoId) || !judgeUp() ? 0 : judgeWaitMs((eventOf(c) as LiveEvent).moment - now, r);
      return now - (seen.get(c.videoId) ?? now) >= wait;
    };
    const asked = withinAskLimits(plan, ready, { events, sourcesOf }, r);
    const guesses = await clockGuesses(deps, asked, known);
    for (const [rows, quiet] of [
      [doubts.sort(nearestFirst(events, now)), silent],
      [asked, silent],
      [told.sort(nearestFirst(events, now)), true],
    ] as const) {
      const sorted = [...rows];
      if (sorted.length > r.groupOver) {
        const list = sorted.map((c) => ({ c, place: places.get(c.eventId ?? ''), moment: (eventOf(c) as LiveEvent).moment }));
        if ((await paced(groupMessage(list, now, deps.adminUrl), quiet)) === null) return out;
        out.sent += 1;
        for (const c of sorted) await saveReview(deps, c.videoId, (have) => have, { askedAt: now });
        continue;
      }
      for (const { videoId } of sorted) {
        // Several seconds may have passed: the owner may have decided in the admin meanwhile.
        const [c] = await deps.streams.candidates({ videoIds: [videoId] });
        if (!c || !(unasked(c) || untold(c) || unsettled(c))) continue;
        const m = cardMessage(c, contextOf(places, eventOf(c) as LiveEvent, now, guesses.has(videoId)));
        const id = await paced(m, quiet);
        if (id === null) return out;
        out.sent += 1;
        await saveReview(deps, videoId, (have) => ({ ...have, msg: { id, shown: digestOf(m) } }), { askedAt: now });
      }
    }
    return out;
  }

  async function onTap(t: NonNullable<ReviewWorkerDeps['telegram']>, tap: TelegramTap): Promise<boolean> {
    // Only the owner in the private chat with the bot. A stranger gets no answer and leaves no trace but a count.
    if (!taps || tap.chatType !== 'private' || tap.fromId !== t.chatId || tap.chatId !== t.chatId) return false;
    const data = parseCallback(tap.data);
    const [c] = data ? await deps.streams.candidates({ videoIds: [data.videoId] }) : [];
    if (!data || !c || !sameEvent(data.tag, c.eventId)) {
      await t.api.answer(tap.callbackId, REFUSAL_TEXT[data && c ? 'changed' : 'not-found'], true);
      return false;
    }
    const result = await decideByOwner(deps, { videoId: data.videoId, eventId: c.eventId as string, choice: data.choice, actor: TELEGRAM_OWNER });
    const said = result.ok && result.replaced !== undefined ? `На сайті замість «${plainLine(result.replaced, 80)}»` : !result.ok ? REFUSAL_TEXT[result.refusal] : result.state === 'approved' || result.state === 'active' ? 'На сайті' : result.state === 'rejected' ? 'Не беремо' : 'Знову чекає рішення';
    await t.api.answer(tap.callbackId, said, !result.ok);
    const [after] = await deps.streams.candidates({ videoIds: [data.videoId] });
    const event = (await deps.events.events()).find((e) => e.eventId === after?.eventId);
    if (after && event) {
      // The tapped message shows the result, also when it is an older one than the stored.
      const own = after.review?.msg?.id === tap.messageId ? after : { ...after, review: { ...after.review, msg: { id: tap.messageId, shown: '' } } };
      await show(own, event, await deps.places(), (await clockGuesses(deps, [after], await deps.events.events())).has(after.videoId));
    }
    return result.ok;
  }

  return {
    async tick() {
      const report: ReviewReport = { ran: false, fired: 0, judged: 0, sent: 0, edited: 0 };
      if (running) return report;
      running = true;
      try {
        if (!(await hold())) return report;
        report.ran = true;
        const off = (await deps.streams.mode()) === 'off';
        const events = new Map((await deps.events.events()).map((e) => [e.eventId, e]));
        const places = await deps.places();
        const now = deps.clock.now();
        if (!off) {
          const loaded = await loadPlan(deps, events);
          const due = loaded.plan;
          for (const id of seen.keys()) if (!due.some((c) => c.videoId === id)) seen.delete(id);
          for (const c of due) if (!seen.has(c.videoId)) seen.set(c.videoId, now);
          for (const id of pictures.keys()) if (!seen.has(id) && now - (pictures.get(id)?.at ?? 0) > EDIT_AFTER_MS) pictures.delete(id);
          for (const [id, until] of firedFor) if (until <= wall()) firedFor.delete(id);
          const stale = due.filter((c) => !isFacebookId(c.videoId) && c.askedAt == null && !claimed(c, now) && now - (c.ytFetchedAt ?? 0) > deps.cfg.candidateFreshMs);
          const check = stale
            .filter((c) => wall() - (checkedAt.get(c.videoId) ?? -Infinity) >= RECHECK_PACE_MS)
            .slice(0, deps.cfg.batchSize)
            .map((c) => c.videoId);
          for (const id of check) checkedAt.set(id, wall());
          await recheckCandidates(deps, check);
          if (deps.cloud) report.fired = await wakeCloud(deps.cloud, events, loaded);
          if (deps.api && !cloudUp()) report.judged = await lookThroughApi(deps.api, events, places);
        }
        Object.assign(report, await talk(events, places, off));
        return report;
      } finally {
        running = false;
      }
    },
    async poll() {
      const t = deps.telegram;
      if (!t || !taps || abort.signal.aborted || !(await hold())) return 0;
      const got = await t.api.taps(offset, abort.signal);
      if (!got.ok) {
        if (abort.signal.aborted) return 0;
        // 409: another program reads the same bot, so taps are lost.
        if (got.status === 409 && !conflictTold) {
          conflictTold = true;
          deps.alarm.raise({ level: 'page', source: ALARM_SOURCE, code: 'live/review-taps-conflict' });
        }
        await sleep(got.retryAfterMs ?? POLL_BACKOFF_MS);
        return 0;
      }
      conflictTold = false;
      offset = got.value.next;
      let done = 0;
      for (const tap of got.value.taps) if (await onTap(t, tap)) done += 1;
      return done;
    },
    async release() {
      abort.abort();
      await deps.lease.release(LIVE_REVIEW_LEASE);
    },
  };
}
