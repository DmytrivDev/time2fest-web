/**
 * The review of found streams (SPEC-21b), ring 1 — pure: which waiting videos are shown to the owner and the judge, when
 * a verdict acts by itself, and when a published one is looked at again. Time is a parameter.
 */
import { isFacebookId } from '@time2fest/contracts';
import type { CandidateState, ReviewOpinion, ReviewRefusal, StreamsDecider, StreamsMode } from '@time2fest/contracts';
import { REVIEW_PICTURES, REVIEW_VERDICTS } from '@time2fest/contracts';
import { autopilotMayTouch, isNewYearTitle, seasonYearsOf, timeFits, type AutoVideo } from './autopilot';
import { isCelebration, type CeilingSource } from './candidates';
import type { LiveConfig } from './config';
import type { LiveEvent } from './moment';

const SEC = 1_000;
const MIN = 60 * SEC;

export const REVIEW_DEFAULTS = Object.freeze({
  /** A video is asked about in `[moment − before; moment + after]` of its event. */
  askBeforeMs: 60 * MIN,
  askAfterMs: 15 * MIN,
  /** Pause between two new Telegram messages; more waiting ones than `groupOver` go as one message. */
  messagePaceMs: 3 * SEC,
  groupOver: 8,
  /** Open questions at a time: of one country at one midnight, and of all of them (a country with nothing is always asked). */
  askPerPlace: 6,
  askPerMidnight: 15,
  /** A verdict acts by itself from this confidence. */
  sureFrom: 0.8,
  /**
   * A cover proves nothing by itself, so a sure `fit` on one publishes only for an organiser hard to fake: a big old
   * channel of the same country whose title names the New Year. YouTube gives no picture of the present moment.
   */
  organiser: { subscribers: 100_000, ageMs: 2 * 365 * 86_400_000 },
  /** Looks at one video at most before it is published, and the pause between them. */
  looksPerVideo: 4,
  lookAgainMs: 4 * MIN,
  /** A judge that took an item answers within this, else the item is free again. */
  claimMs: 6 * MIN,
  claimMax: 15,
  /** Cloud judge: the pause between two starts, the wait to gather a batch, "urgent" before midnight. */
  fireEveryMs: 150 * SEC,
  gatherMs: 40 * SEC,
  urgentMs: 20 * MIN,
  /** The question waits for the judge this long at most (less close to midnight: `judgeWaitMs`). */
  judgeWaitMs: 3 * MIN,
  /** A published video is looked at again this long after, and around midnight. */
  relookAfterMs: 10 * MIN,
  relookMidnightBeforeMs: 3 * MIN,
  relookMidnightAfterMs: 20 * MIN,
  /**
   * What the autopilot published by itself from a push-only channel: its first look this long after it went live, but not
   * earlier than this before midnight (an ordinary programme hours before is no mistake). Runs with nothing else to do
   * are started this seldom.
   */
  checkAfterMs: 2 * MIN,
  checkBeforeMs: 60 * MIN,
  checkFireEveryMs: 5 * MIN,
  /** Decided videos stay on the admin card list this long. */
  decidedShownMs: 60 * MIN,
});
export type ReviewConfig = typeof REVIEW_DEFAULTS;

/** What YouTube says about the channel of a video that waits. */
export interface JudgedChannel {
  subscribers: number | null;
  since: number | null;
  country: string | null;
}

export type RelookMark = 'later' | 'midnight';

/** `stream_candidates.review`. */
export interface ReviewRecord {
  opinion?: ReviewOpinion;
  /** When the last look ended, and how many there were. */
  at?: number;
  looks?: number;
  claim?: { by: string; until: number };
  /** What a verdict did by itself; dropped when the owner decides. */
  acted?: 'published' | 'rejected' | 'removed';
  actedAt?: number;
  relooks?: RelookMark[];
  /** The autopilot published it from a push-only channel: the judge looks at it afterwards. Dropped when the owner decides. */
  check?: true;
  /** The judge surely refused a published video while the owner decides alone: since when he is asked «Зняти / Лишити». */
  doubt?: number;
  /** The title of the source the owner's yes took the place of. */
  replaced?: string;
  /** The owner's last tap changed nothing because of this. */
  refusal?: ReviewRefusal;
  /** The channel's facts, asked once. */
  channel?: JudgedChannel;
  /** The Telegram message and a digest of what it shows. */
  msg?: { id: number; shown: string };
}

const rec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The stored JSON as a record (our own writes; a broken opinion or claim is dropped). */
export function reviewRecordOf(v: unknown): ReviewRecord | null {
  if (!rec(v)) return null;
  const out = { ...v } as ReviewRecord;
  const o = v.opinion;
  if (!rec(o) || !REVIEW_VERDICTS.includes(o.verdict as never) || !REVIEW_PICTURES.includes(o.picture as never) || typeof o.confidence !== 'number') delete out.opinion;
  if (!rec(v.claim) || typeof v.claim.until !== 'number') delete out.claim;
  if (!rec(v.msg) || typeof v.msg.id !== 'number') delete out.msg;
  return out;
}

export interface ReviewVideo extends AutoVideo {
  videoId: string;
  channelId: string | null;
  state: CandidateState;
  reason?: string | null;
  eventId: string | null;
  stateChangedBy: string | null;
  stateChangedAt?: number | null;
  review?: ReviewRecord | null;
  askedAt?: number | null;
  /** People watching at the last check, when known. */
  viewers?: number | null;
}

type Moment = Pick<LiveEvent, 'moment' | 'hidden'>;

/** A waiting video whose midnight is near (or has just passed) and whose time fits it. */
export function dueForReview(c: ReviewVideo, event: Moment | undefined, now: number, cfg: LiveConfig, r: ReviewConfig = REVIEW_DEFAULTS): boolean {
  if (c.state !== 'proposed' || !event || event.hidden) return false;
  if (now < event.moment - r.askBeforeMs || now > event.moment + r.askAfterMs) return false;
  // Nobody can check a Facebook live: its stated start, if any, is all there is.
  if (isFacebookId(c.videoId)) return c.scheduledStartTime === null || c.scheduledStartTime <= event.moment + cfg.autoStartAfterMs;
  return timeFits(c, event.moment, now, cfg);
}

/** Published by the autopilot from a push-only channel, untouched by the owner and not refused yet. */
export const isCheck = (c: Pick<ReviewVideo, 'review' | 'stateChangedBy' | 'state'>): boolean =>
  c.review?.check === true && c.review.acted === undefined && c.review.doubt === undefined && (c.state === 'approved' || c.state === 'active') && autopilotMayTouch(c.stateChangedBy);

/** The looks a published video still needs now: one the judge published, or one to check after the autopilot (`isCheck`). */
export function relookMarks(c: ReviewVideo, event: Moment | undefined, now: number, r: ReviewConfig = REVIEW_DEFAULTS): RelookMark[] {
  const rv = c.review;
  const check = isCheck(c) && c.state === 'active';
  if ((c.state !== 'approved' && c.state !== 'active') || (rv?.acted !== 'published' && !check) || !event) return [];
  const until = event.moment + r.relookMidnightAfterMs;
  if (now > until) return [];
  const due: RelookMark[] = [];
  if (now >= (check ? Math.max((c.stateChangedAt ?? 0) + r.checkAfterMs, event.moment - r.checkBeforeMs) : (rv?.actedAt ?? 0) + r.relookAfterMs)) due.push('later');
  if (now >= event.moment - r.relookMidnightBeforeMs) due.push('midnight');
  return due.filter((m) => !rv?.relooks?.includes(m));
}

export const claimed = (c: Pick<ReviewVideo, 'review'>, now: number): boolean => (c.review?.claim?.until ?? 0) > now;

const sure = (o: ReviewOpinion, r: ReviewConfig) => o.confidence >= r.sureFrom;

/** Should the judge look at this video now? What the owner touched is never judged again. */
export function wantsLook(c: ReviewVideo, event: Moment | undefined, now: number, cfg: LiveConfig, r: ReviewConfig = REVIEW_DEFAULTS): boolean {
  // No picture of a Facebook live exists: only the owner looks at it.
  if (claimed(c, now) || isFacebookId(c.videoId)) return false;
  if (relookMarks(c, event, now, r).length) return true;
  if (!dueForReview(c, event, now, cfg, r) || !autopilotMayTouch(c.stateChangedBy)) return false;
  const rv = c.review;
  if (!rv?.opinion) return (rv?.looks ?? 0) < r.looksPerVideo;
  if ((rv.looks ?? 0) >= r.looksPerVideo || now - (rv.at ?? 0) < r.lookAgainMs) return false;
  // A sure word on a cover stays the same: the picture does not change with the broadcast.
  return rv.opinion.picture === 'unclear' || rv.opinion.verdict === 'unsure' || !sure(rv.opinion, r);
}

/** A channel nobody makes for one night: big, old, of the country of the celebration, and it says it is the New Year. */
export function isOrganiser(c: Pick<ReviewVideo, 'review' | 'title'>, event: Pick<LiveEvent, 'moment' | 'country'>, r: ReviewConfig = REVIEW_DEFAULTS): boolean {
  const ch = c.review?.channel;
  if (!ch || ch.subscribers === null || ch.since === null || !ch.country || ch.country !== event.country) return false;
  return ch.subscribers >= r.organiser.subscribers && ch.since <= event.moment - r.organiser.ageMs && isNewYearTitle(c.title, seasonYearsOf([event]));
}

export type JudgeAction = 'publish' | 'reject' | 'ask';

/**
 * What a verdict on a waiting video does by itself: only in the setting `night`, never in the mode `off`, never on what
 * the owner touched. `publish` needs a sure `fit` of a stream that is on now, on a real frame or on the cover of an organiser
 * (`isOrganiser`).
 */
export function judgeAction(c: ReviewVideo, opinion: ReviewOpinion, event: (Moment & Pick<LiveEvent, 'country'>) | undefined, now: number, cfg: LiveConfig, by: { decider: StreamsDecider; mode: StreamsMode }, r: ReviewConfig = REVIEW_DEFAULTS): JudgeAction {
  if (isFacebookId(c.videoId)) return 'ask';
  if (by.decider !== 'night' || by.mode === 'off' || !autopilotMayTouch(c.stateChangedBy) || !dueForReview(c, event, now, cfg, r) || !sure(opinion, r)) return 'ask';
  if (opinion.verdict === 'not') return 'reject';
  const seen = opinion.picture === 'frame' || (opinion.picture === 'cover' && event !== undefined && isOrganiser(c, event, r));
  return opinion.verdict === 'fit' && seen && c.liveBroadcastContent === 'live' ? 'publish' : 'ask';
}

/** A published video that a later look clearly refuses: a sure `not` on a real frame. */
export const clearlyWrong = (o: ReviewOpinion, r: ReviewConfig = REVIEW_DEFAULTS): boolean => o.verdict === 'not' && o.picture === 'frame' && sure(o, r);

/** How long the question may wait for the judge, by the time to midnight. */
export function judgeWaitMs(toMidnight: number, r: ReviewConfig = REVIEW_DEFAULTS): number {
  if (toMidnight <= 5 * MIN) return 0;
  return toMidnight <= r.urgentMs ? MIN : r.judgeWaitMs;
}

/** `YYYY-MM-DD HH:mm` at the place, counted from its New Year midnight. */
export function localTimeAt(midnightUtc: number, now: number): string {
  const year = new Date(midnightUtc + 24 * 60 * MIN).getUTCFullYear();
  return new Date(Date.UTC(year, 0, 1) - (midnightUtc - now)).toISOString().slice(0, 16).replace('T', ' ');
}

/** A title as two channels showing the same broadcast would both write it. */
const sameTitleKey = (title: string | null | undefined): string => (title ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Shorter titles («Live») name nothing. */
const SAME_TITLE_MIN = 8;

export interface ReviewPlanInput<C extends ReviewVideo> {
  /** Every candidate that waits, is published or was refused. */
  candidates: readonly C[];
  events: ReadonlyMap<string, LiveEvent>;
  /** The sources of the country of an event at that midnight. */
  sourcesOf(eventId: string): readonly (CeilingSource & { eventId?: string })[];
  /** Could it take a free place, or the place of a weaker one (`placeFor`)? */
  fits(c: C): boolean;
  /** Is the video's channel on our list? */
  listed(c: C): boolean;
  now: number;
  cfg: LiveConfig;
  r?: ReviewConfig;
}

/**
 * The waiting videos worth a look now, in the order of asking: the nearest midnight; there a country without a celebration
 * first, then a city of the catalog without one, more viewers, a title that says New Year. Left waiting, not lost: a video
 * without a place under the limits (it is asked about when one frees), and the twin of a broadcast (the same title, another channel) that is shown, was
 * asked about or ranks higher (the listed channel, then more viewers).
 */
export function reviewPlan<C extends ReviewVideo>(input: ReviewPlanInput<C>): C[] {
  const { candidates, events, now, cfg, r = REVIEW_DEFAULTS } = input;
  const eventOf = (c: C) => events.get(c.eventId ?? '');
  const years = seasonYearsOf([...events.values()]);
  const bare = (c: C) => {
    const shownThere = input.sourcesOf(c.eventId ?? '').filter(isCelebration);
    return shownThere.length === 0 ? 2 : Number(shownThere.every((s) => s.eventId !== c.eventId));
  };
  const wins = (a: C, b: C): boolean => {
    const d = Number(input.listed(a)) - Number(input.listed(b)) || (a.viewers ?? 0) - (b.viewers ?? 0);
    return d > 0 || (d === 0 && a.videoId < b.videoId);
  };
  const shown = (c: C) => c.state === 'approved' || c.state === 'active';
  const refused = (c: C) => c.state === 'rejected' && (c.reason === 'owner' || c.reason === 'claude');
  const twins = new Map<string, C[]>();
  const keyOf = (c: C) => {
    const title = sameTitleKey(c.title);
    if (isFacebookId(c.videoId)) return null;
    return title.length >= SAME_TITLE_MIN && c.eventId ? `${c.eventId} ${title}` : null;
  };
  const due = (c: C) => dueForReview(c, eventOf(c), now, cfg, r);
  for (const c of candidates) {
    const key = keyOf(c);
    if (key && (shown(c) || refused(c) || due(c))) twins.set(key, [...(twins.get(key) ?? []), c]);
  }
  const second = (c: C) => {
    const key = keyOf(c);
    if (!key || c.askedAt != null) return false;
    return (twins.get(key) ?? []).some((t) => t.videoId !== c.videoId && t.channelId !== c.channelId && (shown(t) || refused(t) || t.askedAt != null || wins(t, c)));
  };
  const momentOf = (c: C) => eventOf(c)?.moment ?? 0;
  return candidates
    .filter((c) => due(c) && input.fits(c) && !second(c))
    .sort(
      (a, b) =>
        Math.abs(momentOf(a) - now) - Math.abs(momentOf(b) - now) ||
        momentOf(a) - momentOf(b) ||
        bare(b) - bare(a) ||
        (b.viewers ?? 0) - (a.viewers ?? 0) ||
        Number(isNewYearTitle(b.title, years)) - Number(isNewYearTitle(a.title, years)) ||
        (a.videoId < b.videoId ? -1 : 1),
    );
}

/** Of a plan, the videos to ask the owner about now: within `askPerPlace` and `askPerMidnight` open questions. */
export function withinAskLimits<C extends ReviewVideo>(plan: readonly C[], ready: (c: C) => boolean, input: Pick<ReviewPlanInput<C>, 'events' | 'sourcesOf'>, r: ReviewConfig = REVIEW_DEFAULTS): C[] {
  const place = new Map<string, number>();
  const midnight = new Map<number, number>();
  const momentOf = (c: C) => input.events.get(c.eventId ?? '')?.moment ?? 0;
  const placeOf = (c: C) => {
    const e = input.events.get(c.eventId ?? '');
    return `${e?.country ?? c.eventId} ${e?.moment ?? 0}`;
  };
  const count = (c: C) => {
    place.set(placeOf(c), (place.get(placeOf(c)) ?? 0) + 1);
    midnight.set(momentOf(c), (midnight.get(momentOf(c)) ?? 0) + 1);
  };
  plan.filter((c) => c.askedAt != null).forEach(count);
  return plan.filter((c) => {
    if (c.askedAt != null || !ready(c) || (place.get(placeOf(c)) ?? 0) >= r.askPerPlace) return false;
    // A country with nothing yet and no open question is never cut by the ceiling of the midnight.
    const first = !place.has(placeOf(c)) && !input.sourcesOf(c.eventId ?? '').some(isCelebration);
    if (!first && (midnight.get(momentOf(c)) ?? 0) >= r.askPerMidnight) return false;
    count(c);
    return true;
  });
}
