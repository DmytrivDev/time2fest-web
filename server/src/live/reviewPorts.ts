/** Ports of the stream review (SPEC-21b), ring 2: the owner's phone, the cloud agent's start, the reserve judge. */
import type { AgentReviewItem, ReviewOpinion } from '@time2fest/contracts';
import type { OutMessage } from './reviewMessages';

export type TelegramAnswer<T> = { ok: true; value: T } | { ok: false; status?: number; retryAfterMs?: number; /** The request certainly never left this machine. */ notSent?: true };

export interface TelegramTap {
  updateId: number;
  callbackId: string;
  fromId: string;
  chatId: string;
  chatType: string;
  messageId: number;
  data: unknown;
}

export interface ReviewTelegram {
  send(chatId: string, m: OutMessage, silent: boolean): Promise<TelegramAnswer<number>>;
  edit(chatId: string, messageId: number, m: OutMessage): Promise<TelegramAnswer<true>>;
  answer(callbackId: string, text: string, alert: boolean): Promise<void>;
  /** Taps after `offset`, and the offset that confirms every update read. */
  taps(offset: number | undefined, signal: AbortSignal): Promise<TelegramAnswer<{ taps: TelegramTap[]; next: number | undefined }>>;
}

/** Starts one session of the cloud agent; `count` = how many videos wait. */
export type FireResult = { ok: true } | { ok: false; status?: number; retryAfterMs?: number };
export type FireJudge = (count: number) => Promise<FireResult>;

export interface ReviewPicture {
  jpeg: Uint8Array;
  minutesAgo: number;
}
export type ApiJudge = (item: AgentReviewItem, pictures: readonly ReviewPicture[]) => Promise<ReviewOpinion | null>;
export type PictureSource = (videoId: string) => Promise<Uint8Array | null>;
