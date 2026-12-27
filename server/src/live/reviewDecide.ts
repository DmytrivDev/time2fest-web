/**
 * Decisions of the stream review (SPEC-21b), ring 3: the owner's one tap (the same function for Telegram and the
 * admin) and the judge's verdict (the same function for the cloud agent and the API judge). Both go through the services
 * of `live/sources.ts`, so every change is one transaction with one journal row and can be undone.
 *
 * - A tap is safe to repeat and safe on an old card: a decided video answers with its state, a card of another event is
 *   `changed`, a stream that is over is `ended`, an event long past is `late`.
 * - A verdict counts only for an item its author holds a claim on. It alone never publishes: `judgeAction` decides by the
 *   owner's setting, and the publication passes the usual checks of `approveCandidate`.
 */
import type { AgentGap, AgentGapsResponse, AgentReviewItem, CandidateState, ReviewCard, ReviewChoice, ReviewOpinion, ReviewQueueValue, ReviewRefusal } from '@time2fest/contracts';
import { AGENT_GAPS_MAX, CANDIDATE_ID_PATTERN, facebookUrl, isFacebookId } from '@time2fest/contracts';
import type { Actor } from '../audit/ports';
import { autopilotMayTouch } from '../domain/live/autopilot';
import { isCelebration, transition } from '../domain/live/candidates';
import { cityByName, cityMissing } from '../domain/live/cities';
import { PUSH_ONLY_ORDER, UNKNOWN_ORDER } from '../domain/live/config';
import type { LiveEvent } from '../domain/live/moment';
import { groupOf, placeFor } from '../domain/live/placeLimits';
import { clearlyWrong, isCheck, judgeAction, localTimeAt, relookMarks, REVIEW_DEFAULTS, reviewPlan, wantsLook, type ReviewPlanInput, type ReviewConfig, type ReviewRecord } from '../domain/live/review';
import { journalCandidate } from './candidateJournal';
import type { LiveSource, StoredCandidate, Tx } from './ports';
import { approveCandidate, clockGuesses, countedCall, placeContext, placeRequestOf, placesAt, proposeCandidate, recheckCandidates, rejectCandidate, requeueCandidate, revertApproval, tierOf, undoApproval, type SourcesDeps, type SourcesRefusal } from './sources';

/** The judge in the journal and in `stateChangedBy`. */
export const CLAUDE_ACTOR: Actor = Object.freeze({ kind: 'system', id: 'claude', label: 'Claude' });
const BY_CLAUDE = `${CLAUDE_ACTOR.kind}:${CLAUDE_ACTOR.id}`;
const NO_NOTE = 'Кнопка «Ні»';
const MIN = 60_000;

export interface ReviewPlace {
  city: string;
  country: string;
  iso: string;
  midnightUtc: number;
}

/** `places()` from the catalog rows (Ukrainian names; the owner and the judge read them). */
export function reviewPlacesFrom(rows: {
  events: readonly unknown[];
  cities: readonly unknown[];
  countries: readonly unknown[];
}): ReadonlyMap<string, ReviewPlace> {
  type Row = Record<string, unknown> & { name?: { uk?: unknown } };
  const name = (r: Row | undefined) => (typeof r?.name?.uk === 'string' ? r.name.uk : '');
  const cities = new Map((rows.cities as Row[]).map((c) => [c.cityId, c]));
  const countries = new Map((rows.countries as Row[]).map((c) => [c.iso, c]));
  return new Map(
    (rows.events as Row[]).map((e) => [
      String(e.eventId),
      { city: name(cities.get(e.cityId)), country: name(countries.get(e.countryIso)), iso: String(e.countryIso ?? ''), midnightUtc: Date.parse(String(e.midnightUtc)) },
    ]),
  );
}

export interface ReviewDeps extends SourcesDeps {
  /** City, country and midnight by eventId. */
  places(): Promise<ReadonlyMap<string, ReviewPlace>>;
  review?: ReviewConfig;
}

/** The record without the given fields. */
function without(have: ReviewRecord, ...keys: (keyof ReviewRecord)[]): ReviewRecord {
  const out = { ...have };
  for (const k of keys) delete out[k];
  return out;
}

const cfgOf = (deps: Pick<ReviewDeps, 'review'>) => deps.review ?? REVIEW_DEFAULTS;
const eventsById = async (deps: Pick<SourcesDeps, 'events'>) => new Map((await deps.events.events()).map((e) => [e.eventId, e]));

export async function saveReview(deps: SourcesDeps, videoId: string, change: (have: ReviewRecord, c: StoredCandidate) => ReviewRecord | null, extra: Partial<StoredCandidate> = {}): Promise<StoredCandidate | null> {
  return deps.live.inTransaction(null, async (tx) => {
    const [c] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
    if (!c) return null;
    const review = change(c.review ?? {}, c);
    if (!review) return c;
    await deps.streams.saveCandidate(tx, { videoId, review, ...extra }, BY_CLAUDE, deps.clock.now());
    return { ...c, ...extra, review };
  });
}

// ---- the owner's tap ----

/** `replaced` = the title of the video the yes took the place of. */
export type DecideResult = { ok: true; state: CandidateState; replaced?: string } | { ok: false; refusal: ReviewRefusal };

const refusalOf = (code: SourcesRefusal): ReviewRefusal => (code === 'chain-full' ? 'full' : code === 'not-found' ? 'not-found' : 'failed');

/** The rest of a tap: the judge's mark goes, a refusal stays on the card. */
async function settled(deps: SourcesDeps, videoId: string, result: DecideResult): Promise<DecideResult> {
  await saveReview(deps, videoId, (have) => (result.ok ? { ...without(have, 'acted', 'actedAt', 'refusal', 'replaced', 'check', 'doubt'), ...(result.replaced !== undefined ? { replaced: result.replaced } : {}) } : { ...have, refusal: result.refusal }));
  return result;
}

/** rejected → waiting again, for the same event. */
async function backToWaiting(deps: SourcesDeps, c: StoredCandidate, eventId: string, actor: Actor): Promise<SourcesRefusal | null> {
  const again = await requeueCandidate(deps, { videoId: c.videoId, actor });
  if (!again.ok) return again.code;
  const proposed = await proposeCandidate(deps, { videoId: c.videoId, actor, eventId });
  return proposed.ok ? null : proposed.code;
}

export async function decideByOwner(deps: ReviewDeps, input: { videoId: string; eventId: string; choice: ReviewChoice; actor: Actor }): Promise<DecideResult> {
  const { videoId, eventId, choice, actor } = input;
  if (actor.kind !== 'owner' || !CANDIDATE_ID_PATTERN.test(videoId)) return { ok: false, refusal: 'failed' };
  const [c] = await deps.streams.candidates({ videoIds: [videoId] });
  if (!c) return { ok: false, refusal: 'not-found' };
  if (c.eventId !== eventId) return { ok: false, refusal: 'changed' };
  if (c.state === 'archive') return { ok: false, refusal: 'archived' };
  const done = (state: CandidateState) => settled(deps, videoId, { ok: true, state });
  const refuse = (refusal: ReviewRefusal) => settled(deps, videoId, { ok: false, refusal });
  const onSite = c.state === 'approved' || c.state === 'active';

  if (onSite && c.review?.doubt !== undefined && choice !== 'undo') {
    // The judge doubts what the autopilot published: «Лишити» or «Зняти».
    if (choice === 'yes') return done(c.state);
    const off = await undoApproval(deps, { videoId, actor });
    if (!off.ok) return refuse(refusalOf(off.code));
    const rejected = await rejectCandidate(deps, { videoId, actor, reason: NO_NOTE });
    return rejected.ok ? done('rejected') : refuse(refusalOf(rejected.code));
  }
  if (choice === 'undo') {
    if (c.state === 'rejected') {
      const failed = await backToWaiting(deps, c, eventId, actor);
      return failed ? refuse(refusalOf(failed)) : done('proposed');
    }
    if (!onSite && c.state !== 'dead') return { ok: true, state: c.state };
    const undone = await undoApproval(deps, { videoId, actor });
    return undone.ok ? done('proposed') : refuse(refusalOf(undone.code));
  }
  if (choice === 'no') {
    // An old card of a video already on the site: `undo` is the way off, never a stale «Ні».
    if (onSite || c.state === 'rejected' || c.state === 'dead') return { ok: true, state: c.state };
    const rejected = await rejectCandidate(deps, { videoId, actor, reason: NO_NOTE });
    return rejected.ok ? done('rejected') : refuse(refusalOf(rejected.code));
  }
  if (onSite) return { ok: true, state: c.state };
  if (c.state === 'dead') return refuse('ended');
  const event = (await eventsById(deps)).get(eventId);
  if (!event) return refuse('not-found');
  if (deps.clock.now() > event.moment + deps.cfg.windowAfterMs) return refuse('late');
  if (c.state === 'rejected') {
    const failed = await backToWaiting(deps, c, eventId, actor);
    if (failed) return refuse(refusalOf(failed));
  }
  // A tap may come long after the question: look at the video now, so a finished stream never gets into a chain.
  const [fresh] = await recheckCandidates(deps, [videoId]);
  if (fresh?.state === 'rejected') return refuse('ended');
  const approved = await approveCandidate(deps, { videoId, eventId, actor, makeRoom: true });
  if (!approved.ok) return refuse(refusalOf(approved.code));
  const { replaced } = approved.value;
  return settled(deps, videoId, { ok: true, state: 'approved', ...(replaced !== undefined ? { replaced } : {}) });
}

// ---- the judge ----

/** Asks YouTube once about the channels of these videos; a failure leaves them without facts and nothing else changes. */
async function learnChannels(deps: ReviewDeps, rows: readonly StoredCandidate[]): Promise<void> {
  const facts = deps.youtube?.channelFacts;
  const missing = rows.filter((c) => c.channelId && !isFacebookId(c.videoId) && !c.review?.channel);
  const ids = [...new Set(missing.map((c) => c.channelId as string))].slice(0, 50);
  if (!facts || !ids.length) return;
  const got = await countedCall(deps, 'candidates', () => facts(ids));
  if (!got.ok) return;
  for (const c of missing) {
    const channel = got.value.facts.get(c.channelId as string);
    if (channel) await saveReview(deps, c.videoId, (have) => ({ ...have, channel }));
  }
}

/** Takes up to `max` items that want a look for `holder`, in the order of the plan; nobody else gets them meanwhile. */
export async function claimForJudge(deps: ReviewDeps, holder: string, max: number): Promise<{ items: StoredCandidate[]; until: number }> {
  const r = cfgOf(deps);
  const now = deps.clock.now();
  const until = now + r.claimMs;
  const events = await eventsById(deps);
  const eventOf = (c: StoredCandidate) => (c.eventId ? events.get(c.eventId) : undefined);
  const wanted = await itemsForJudge(deps, events);
  const ids = wanted.slice(0, max).map((c) => c.videoId);
  if (!ids.length) return { items: [], until };
  await learnChannels(deps, wanted.slice(0, max));
  const items = await deps.live.inTransaction(null, async (tx) => {
    const out: StoredCandidate[] = [];
    for (const c of await deps.streams.candidates({ videoIds: ids }, tx)) {
      if (!wantsLook(c, eventOf(c), now, deps.cfg, r)) continue;
      const review: ReviewRecord = { ...c.review, claim: { by: holder, until } };
      await deps.streams.saveCandidate(tx, { videoId: c.videoId, review }, BY_CLAUDE, now);
      out.push({ ...c, review });
    }
    return out;
  });
  const at = new Map(ids.map((id, i) => [id, i]));
  return { items: items.sort((a, b) => (at.get(a.videoId) ?? 0) - (at.get(b.videoId) ?? 0)), until };
}

export interface LoadedPlan {
  /** Waiting videos that have a place, worth a question or a look, in that order (`reviewPlan`). */
  plan: StoredCandidate[];
  /** Everything that is on the site. */
  published: StoredCandidate[];
  sourcesOf: ReviewPlanInput<StoredCandidate>['sourcesOf'];
}

export async function loadPlan(deps: ReviewDeps, events: ReadonlyMap<string, LiveEvent>): Promise<LoadedPlan> {
  const r = cfgOf(deps);
  const now = deps.clock.now();
  const all = await deps.streams.candidates({ states: ['proposed', 'approved', 'active', 'rejected'] });
  const candidates = all.filter((c) => {
    const e = events.get(c.eventId ?? '');
    return e && now >= e.moment - r.askBeforeMs && now <= e.moment + r.askAfterMs;
  });
  const known = [...events.values()];
  const groups = new Map([...new Set(candidates.map((c) => c.eventId as string))].map((id) => [id, new Set(groupOf(known, id).map((e) => e.eventId))]));
  const eventIds = [...new Set([...groups.values()].flatMap((g) => [...g]))];
  const channelIds = [...new Set(candidates.flatMap((c) => (c.channelId ? [c.channelId] : [])))];
  const { sources, byHand } = eventIds.length ? await placesAt(deps, eventIds) : { sources: [], byHand: new Set<string>() };
  const channels = new Map((channelIds.length ? await deps.streams.channels({ channelIds }) : []).map((c) => [c.channelId, c]));
  const channelOf = (c: StoredCandidate) => channels.get(c.channelId ?? '');
  const sourcesOf = (eventId: string) => sources.filter((s) => groups.get(eventId)?.has(s.eventId));
  const ctx = placeContext(deps, known, byHand);
  const fits = (c: StoredCandidate) => placeFor(placeRequestOf(deps, c, channelOf(c), known), sourcesOf(c.eventId as string), ctx).ok;
  const plan = reviewPlan({ candidates, events, sourcesOf, fits, listed: (c) => tierOf(channelOf(c)) !== 'unknown', now, cfg: deps.cfg, r });
  return { plan, published: all.filter((c) => c.state === 'approved' || c.state === 'active'), sourcesOf };
}

/** The owner changed the source of an autopilot's publication (hid it, forced it, moved it in the chain): it is theirs now. */
const ownersNow = (s: LiveSource | undefined): boolean => !s || s.hidden === true || s.override != null || s.order < PUSH_ONLY_ORDER || s.order >= UNKNOWN_ORDER;

/** Of the autopilot's publications to check, those the owner has not touched. */
async function untouchedChecks(deps: ReviewDeps, rows: readonly StoredCandidate[], tx?: Tx): Promise<StoredCandidate[]> {
  const ids = rows.flatMap((c) => c.sourceId ?? []);
  const sources = new Map((ids.length ? await deps.live.sources({ sourceIds: ids }, tx) : []).map((s) => [s.sourceId, s]));
  return rows.filter((c) => !c.foundBy.includes('owner') && !ownersNow(sources.get(c.sourceId ?? '')));
}

/**
 * What the judge should look at now, in this order: waiting videos of a country with nothing, its own published videos,
 * the first check of what the autopilot published by itself, the other waiting videos, the checks of that around midnight.
 * The mode `off` = nothing.
 */
export async function itemsForJudge(deps: ReviewDeps, events?: ReadonlyMap<string, LiveEvent>, loaded?: LoadedPlan): Promise<StoredCandidate[]> {
  if ((await deps.streams.mode()) === 'off') return [];
  const byId = events ?? (await eventsById(deps));
  const now = deps.clock.now();
  const eventOf = (c: StoredCandidate) => (c.eventId ? byId.get(c.eventId) : undefined);
  const r = cfgOf(deps);
  const { plan, published, sourcesOf } = loaded ?? (await loadPlan(deps, byId));
  const wanted = (rows: readonly StoredCandidate[]) => rows.filter((c) => wantsLook(c, eventOf(c), now, deps.cfg, r));
  const waiting = wanted(plan);
  const bare = waiting.filter((c) => !sourcesOf(c.eventId ?? '').some(isCelebration));
  const again = wanted(published);
  const checks = (await untouchedChecks(deps, again.filter(isCheck))).sort(nearestFirst(byId, now));
  const first = (c: StoredCandidate) => relookMarks(c, eventOf(c), now, r).includes('later');
  return [...bare, ...again.filter((c) => !isCheck(c)), ...checks.filter(first), ...waiting.filter((c) => !bare.includes(c)), ...checks.filter((c) => !first(c))];
}

export const nearestFirst = (events: ReadonlyMap<string, Pick<LiveEvent, 'moment'>>, now: number) => (a: StoredCandidate, b: StoredCandidate) => {
  const d = (c: StoredCandidate) => Math.abs((events.get(c.eventId ?? '')?.moment ?? Infinity) - now);
  return d(a) - d(b) || (a.videoId < b.videoId ? -1 : 1);
};

/** Lets a claim go without a verdict (the judge failed); a failed look counts, so a broken video is not asked for ever. */
export async function releaseClaim(deps: SourcesDeps, videoId: string, holder: string): Promise<void> {
  await saveReview(deps, videoId, (have) => {
    if (have.claim?.by !== holder) return null;
    return { ...without(have, 'claim'), looks: (have.looks ?? 0) + 1, at: deps.clock.now() };
  });
}

export type VerdictOutcome = 'recorded' | 'published' | 'rejected' | 'removed' | 'not-claimed';

/** Writes one verdict of the claim holder and does what the owner's setting allows. */
export async function applyVerdict(deps: ReviewDeps, input: { videoId: string; opinion: ReviewOpinion; holder: string; city?: string }): Promise<VerdictOutcome> {
  const { videoId, opinion, holder } = input;
  const r = cfgOf(deps);
  const events = await eventsById(deps);
  const now = deps.clock.now();
  let accepted = false;
  let marks: ReturnType<typeof relookMarks> = [];
  let check = false;
  const c = await saveReview(deps, videoId, (have, row) => {
    if (have.claim?.by !== holder || have.claim.until <= now) return null;
    accepted = true;
    marks = relookMarks(row, events.get(row.eventId ?? ''), now, r);
    check = isCheck(row);
    return { ...without(have, 'claim'), opinion, at: now, looks: (have.looks ?? 0) + 1, ...(marks.length ? { relooks: [...(have.relooks ?? []), ...marks] } : {}) };
  });
  if (!accepted || !c || !c.eventId) return 'not-claimed';
  if (input.city) await fillCity(deps, c, input.city, [...events.values()]);
  const by = { decider: await deps.streams.decider(), mode: await deps.streams.mode() };
  if (c.state === 'approved' || c.state === 'active') {
    if (!marks.length || !clearlyWrong(opinion, r)) return 'recorded';
    if (by.decider !== 'night') {
      // The owner decides alone: what the autopilot published is asked about, nothing is taken off.
      if (check && by.mode !== 'off') await saveReview(deps, videoId, (have, row) => (isCheck(row) ? { ...have, doubt: now } : null));
      return 'recorded';
    }
    return (await judgeMoves(deps, videoId, 'removed')) ? 'removed' : 'recorded';
  }
  const action = judgeAction(c, opinion, events.get(c.eventId), now, deps.cfg, by, r);
  if (action === 'reject') return (await judgeMoves(deps, videoId, 'rejected')) ? 'rejected' : 'recorded';
  if (action !== 'publish') return 'recorded';
  const published = await approveCandidate(deps, { videoId, eventId: c.eventId, actor: CLAUDE_ACTOR, auto: true, judge: true });
  if (!published.ok) return 'recorded';
  await saveReview(deps, videoId, (have) => ({ ...have, acted: 'published', actedAt: deps.clock.now() }));
  return 'published';
}

/** The city the judge saw fills a missing one: of the event's own country, by its whole name. It never moves the video. */
async function fillCity(deps: SourcesDeps, c: StoredCandidate, name: string, events: readonly LiveEvent[]): Promise<void> {
  const event = events.find((e) => e.eventId === c.eventId);
  if (!event || c.city || c.state !== 'proposed') return;
  const channel = c.channelId ? (await deps.streams.channels({ channelIds: [c.channelId] }))[0] : undefined;
  if (!cityMissing(deps.cities, [c.title, channel?.name ?? c.channelTitle], event, events)) return;
  const city = cityByName(deps.cities, name, event, events);
  if (city) await saveReview(deps, c.videoId, (have) => have, { city: { key: city.key, name: city.name } });
}

/** The judge's no: a waiting video is rejected, a video it or the autopilot published goes off the site. Setting and state are read again. */
function judgeMoves(deps: ReviewDeps, videoId: string, acted: 'rejected' | 'removed'): Promise<boolean> {
  return deps.live.inTransaction(null, async (tx: Tx) => {
    const now = deps.clock.now();
    if (acted === 'removed') await deps.live.state(tx);
    const [have] = await deps.streams.candidates({ videoIds: [videoId] }, tx);
    if (!have || (await deps.streams.decider(tx)) !== 'night') return false;
    const review: ReviewRecord = { ...have.review, acted, actedAt: now };
    if (acted === 'removed') {
      const its = have.review?.acted === 'published' || (isCheck(have) && (await untouchedChecks(deps, [have], tx)).length === 1);
      if (!have.sourceId || !have.eventId || !its || !autopilotMayTouch(have.stateChangedBy) || (have.state !== 'approved' && have.state !== 'active')) return false;
      await revertApproval(deps, tx, CLAUDE_ACTOR, have, { videoId, sourceId: have.sourceId, eventId: have.eventId, state: 'rejected', previousEventId: have.eventId }, null);
      await deps.streams.saveCandidate(tx, { videoId, reason: 'claude', review }, BY_CLAUDE, now);
      return true;
    }
    if (!transition(have.state, 'rejected', 'server').ok) return false;
    const next: StoredCandidate = { ...have, state: 'rejected', reason: 'claude', review };
    await deps.streams.saveCandidate(tx, next, BY_CLAUDE, now);
    await journalCandidate(deps.journal, tx, { actor: CLAUDE_ACTOR, at: now, before: have, after: next, revertOf: null });
    return true;
  });
}

// ---- reads ----

/** On the site, and the judge asks the owner whether to take it off. */
export const doubted = (c: Pick<StoredCandidate, 'state' | 'review'>): boolean => c.review?.doubt !== undefined && (c.state === 'approved' || c.state === 'active');

/** `Дакар, Сенегал`; a video of a city outside the catalog names that city. */
export const placeName = (p: ReviewPlace | undefined, c: Pick<StoredCandidate, 'eventId' | 'city'>): string => (p ? `${c.city?.name.uk ?? p.city}, ${p.country}` : (c.eventId ?? ''));
const iso = (t: number | null | undefined) => (t == null ? null : new Date(t).toISOString());

/** One item as the judge reads it. Title and channel are what strangers wrote. */
export function agentItem(c: StoredCandidate, place: ReviewPlace | undefined, event: Pick<LiveEvent, 'moment'>, now: number): AgentReviewItem {
  return {
    videoId: c.videoId,
    title: c.title ?? null,
    channel: c.channelTitle ?? null,
    place: c.city?.name.uk ?? place?.city ?? '',
    country: place?.country ?? '',
    localTime: localTimeAt(place?.midnightUtc ?? event.moment, now),
    minutesToMidnight: Math.round((event.moment - now) / MIN),
    startedAt: iso(c.startedAt),
    viewers: c.viewers ?? null,
    channelFacts: c.review?.channel ? { ...c.review.channel, since: iso(c.review.channel.since)?.slice(0, 10) ?? null } : null,
    countryIso: place?.iso ?? '',
    look: (c.review?.looks ?? 0) + 1,
    published: c.state === 'approved' || c.state === 'active',
    pictures: pictureUrls(c.videoId),
  };
}

/** The picture of a stream, large, else small. YouTube gives the cover here, or a frame of the beginning when there is none. */
export const pictureUrls = (videoId: string): string[] => ['hq720_live', 'hqdefault_live'].map((n) => `https://i.ytimg.com/vi/${videoId}/${n}.jpg`);

export async function claimQueue(deps: ReviewDeps, holder: string): Promise<{ items: AgentReviewItem[]; claimedUntil: string }> {
  const { items, until } = await claimForJudge(deps, holder, cfgOf(deps).claimMax);
  const [places, events, now] = [await deps.places(), await eventsById(deps), deps.clock.now()];
  return {
    items: items.flatMap((c) => {
      const event = events.get(c.eventId ?? '');
      return event ? [agentItem(c, places.get(event.eventId), event, now)] : [];
    }),
    claimedUntil: new Date(until).toISOString(),
  };
}

/** The admin block: every waiting video whose midnight is ahead (or just passed), and what was decided lately. */
export async function reviewQueue(deps: ReviewDeps, judge: ReviewQueueValue['judge']): Promise<ReviewQueueValue> {
  const r = cfgOf(deps);
  const now = deps.clock.now();
  const [places, events] = [await deps.places(), await eventsById(deps)];
  let guesses = new Set<string>();
  const card = (c: StoredCandidate, e: LiveEvent): ReviewCard => ({
    videoId: c.videoId,
    eventId: e.eventId,
    state: c.state,
    reason: c.reason,
    place: placeName(places.get(e.eventId), c),
    countryIso: places.get(e.eventId)?.iso ?? '',
    midnight: new Date(e.moment).toISOString(),
    title: c.title ?? null,
    channel: c.channelTitle ?? null,
    startedAt: iso(c.startedAt),
    live: c.liveBroadcastContent === 'live',
    viewers: c.viewers ?? null,
    replaced: c.review?.replaced ?? null,
    opinion: c.review?.opinion ?? null,
    byJudge: c.review?.acted !== undefined,
    ...(isFacebookId(c.videoId) ? { facebookUrl: facebookUrl(c.videoId) } : {}),
    ...(guesses.has(c.videoId) ? { clockGuess: true as const } : {}),
    ...(doubted(c) ? { doubt: true as const } : {}),
  });
  const cards = (rows: StoredCandidate[]) =>
    rows.flatMap((c) => {
      const e = events.get(c.eventId ?? '');
      return e ? [card(c, e)] : [];
    });
  const waiting = (await deps.streams.candidates({ states: ['proposed'] })).filter((c) => {
    const e = events.get(c.eventId ?? '');
    return !!e && !e.hidden && now <= e.moment + deps.cfg.windowAfterMs;
  });
  const reviewed = await deps.streams.candidates({ states: ['approved', 'active', 'rejected'], reviewed: true });
  const doubts = reviewed.filter(doubted).sort(nearestFirst(events, now));
  const decided = reviewed
    // What the autopilot published and the judge only checks was nobody's decision here.
    .filter((c) => !c.review?.check)
    .filter((c) => now - (c.stateChangedAt ?? 0) <= r.decidedShownMs && (c.state !== 'rejected' || c.reason === 'owner' || c.reason === 'claude'))
    .sort((a, b) => (b.stateChangedAt ?? 0) - (a.stateChangedAt ?? 0));
  const SHOWN = 50;
  // The plan's order; what the plan leaves out (a twin, a place with enough) goes last and can still be approved.
  const order = new Map((await loadPlan(deps, events)).plan.map((c, i) => [c.videoId, i]));
  const at = (c: StoredCandidate) => order.get(c.videoId) ?? SHOWN * 10;
  const nearest = nearestFirst(events, now);
  guesses = await clockGuesses(deps, waiting, [...events.values()]);
  return {
    now: new Date(now).toISOString(),
    decider: await deps.streams.decider(),
    judge,
    waiting: cards([...doubts, ...waiting.sort((a, b) => at(a) - at(b) || nearest(a, b))].slice(0, SHOWN)),
    decided: cards(decided.slice(0, SHOWN)),
  };
}

/** Events ahead that have no celebration on the site yet, by midnight. */
export async function streamGaps(deps: ReviewDeps, hours?: number): Promise<AgentGapsResponse> {
  const now = deps.clock.now();
  const until = hours === undefined ? Infinity : now + hours * 60 * MIN;
  const events = (await deps.events.events()).filter((e) => !e.hidden && e.moment > now && e.moment <= until).sort((a, b) => a.moment - b.moment || (a.eventId < b.eventId ? -1 : 1));
  const sources = await deps.live.sources();
  const waiting = await deps.streams.candidates({ states: ['new', 'proposed'] });
  const places = await deps.places();
  const gaps = events.flatMap((e): AgentGap[] => {
    const own = sources.filter((s) => s.eventId === e.eventId && s.override !== 'ended');
    if (own.some(isCelebration)) return [];
    const place = places.get(e.eventId);
    return [
      {
        eventId: e.eventId,
        city: place?.city ?? '',
        country: place?.country ?? '',
        iso: place?.iso ?? '',
        midnightUtc: new Date(e.moment).toISOString(),
        waiting: waiting.filter((c) => c.eventId === e.eventId).length,
        reserveOnly: own.some((s) => !!s.videoId && s.dead !== true && s.hidden !== true && s.override !== 'hidden'),
      },
    ];
  });
  return { items: gaps.slice(0, AGENT_GAPS_MAX), total: gaps.length };
}
