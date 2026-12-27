/**
 * The review of found streams (SPEC-21b): a yes / no / undo of one tap (Telegram, admin) and the judge's verdict.
 * Zod-free types and constants; schemas live in `streamReview.schemas.ts`.
 */
import type { CandidateReason, CandidateState } from './streams';

/** Who decides about a waiting video: `self` = the owner only, `night` = a sure verdict of the judge acts by itself. */
export const STREAMS_DECIDERS = ['self', 'night'] as const;
export type StreamsDecider = (typeof STREAMS_DECIDERS)[number];

export const REVIEW_VERDICTS = ['fit', 'not', 'unsure'] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** What the picture was: a real frame of the stream, a made cover, or not clear. */
export const REVIEW_PICTURES = ['frame', 'cover', 'unclear'] as const;
export type ReviewPicture = (typeof REVIEW_PICTURES)[number];

export const REVIEW_SHOWS_MAX = 120;

export interface ReviewOpinion {
  verdict: ReviewVerdict;
  picture: ReviewPicture;
  /** What is seen, in Ukrainian, for the owner. */
  shows: string;
  /** 0 … 1. */
  confidence: number;
}

export const REVIEW_CHOICES = ['yes', 'no', 'undo'] as const;
export type ReviewChoice = (typeof REVIEW_CHOICES)[number];

/** `POST /cms-api/streams/decide`. */
export interface ReviewDecideBody {
  videoId: string;
  choice: ReviewChoice;
  /** The event the owner saw on the card: a card of another event is refused. */
  eventId: string;
}

/** `POST /cms-api/streams/decider`. */
export interface ReviewDeciderBody {
  decider: StreamsDecider;
}

/** Why a tap changed nothing. */
export const REVIEW_REFUSALS = ['not-found', 'changed', 'ended', 'late', 'full', 'archived', 'failed'] as const;
export type ReviewRefusal = (typeof REVIEW_REFUSALS)[number];

export interface ReviewCard {
  videoId: string;
  eventId: string;
  state: CandidateState;
  reason: CandidateReason | null;
  /** `Дакар, Сенегал`. */
  place: string;
  countryIso: string;
  /** The midnight (moment) of the event, UTC ISO. */
  midnight: string;
  title: string | null;
  channel: string | null;
  /** The stream has been on since; `null` = not known or not started. */
  startedAt: string | null;
  live: boolean;
  /** People watching at the last check; `null` = not known. */
  viewers: number | null;
  /** The title of the video the owner's yes took the place of. */
  replaced: string | null;
  opinion: ReviewOpinion | null;
  /** Decided by the judge, not by the owner. */
  byJudge: boolean;
  /** A Facebook live: the address to open. No picture and no check: the server cannot see whether it is on. */
  facebookUrl?: string;
  /** The event rests on a guess of the city's clock: a country of several clocks, a city outside the catalog. */
  clockGuess?: true;
  /** It is on the site and the judge says it is wrong: `no` takes it off, `yes` leaves it. */
  doubt?: true;
}

/** `GET /cms-api/streams/queue`. */
export interface ReviewQueueValue {
  now: string;
  decider: StreamsDecider;
  /** Is a judge configured, and which. */
  judge: 'cloud' | 'api' | 'none';
  waiting: ReviewCard[];
  /** Decided lately: undone with one tap. */
  decided: ReviewCard[];
}

// ---- Agent: `GET /cms-api/stream-agent/review-queue`, `POST /cms-api/stream-agent/verdict` ----

export interface AgentReviewItem {
  videoId: string;
  title: string | null;
  channel: string | null;
  place: string;
  country: string;
  /** Local date and time of the place now, `YYYY-MM-DD HH:mm`, counted from its midnight. */
  localTime: string;
  /** Minutes to midnight there; negative = it has passed. */
  minutesToMidnight: number;
  startedAt: string | null;
  /** People watching at the last check. */
  viewers: number | null;
  /** The channel by YouTube's own data; `null` = not known. `since` = `YYYY-MM-DD`, `country` = ISO code. */
  channelFacts: { subscribers: number | null; since: string | null; country: string | null } | null;
  /** The country of the place, ISO code. */
  countryIso: string;
  /** The number of this look, from 1. */
  look: number;
  /** It is on the site now, published after an earlier verdict: is it still right? */
  published: boolean;
  /** The picture YouTube shows for the video, often its cover and not the present moment; the second is the fallback. */
  pictures: string[];
}

export interface AgentReviewQueueResponse {
  items: AgentReviewItem[];
  /** The claim ends at: a later verdict is refused. */
  claimedUntil: string;
}

export const VERDICT_CITY_MAX = 80;

export interface AgentVerdictBody extends ReviewOpinion {
  videoId: string;
  /** The city seen or read, in English. Fills a missing one only; an unknown name is ignored. */
  city?: string;
}

// ---- Agent: `GET /cms-api/stream-agent/gaps?hours=` ----

export const AGENT_GAPS_MAX = 60;

export interface AgentGap {
  eventId: string;
  city: string;
  country: string;
  iso: string;
  midnightUtc: string;
  /** Candidates of the event that wait for a yes. */
  waiting: number;
  /** It has a reserve source only (TV, webcam). */
  reserveOnly: boolean;
}

export interface AgentGapsResponse {
  items: AgentGap[];
  /** All the gaps, also those cut off. */
  total: number;
}
