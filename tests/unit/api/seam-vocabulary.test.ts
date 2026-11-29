/** Шов: словник SPEC-01 (причини, поля, `refunded`, `hide`). Типові твердження перевіряє кореневий `tsc`, час виконання — тут. */
import { describe, expect, it } from 'vitest';
import type { Session } from '@/lib/api/contracts/auth';
import type { ChatEvent, ChatSendReason, ChatService, ChatTranslateReason } from '@/lib/api/contracts/chat';
import {
  isFinalOrder,
  type CheckoutCancelReason,
  type CheckoutStartReason,
  type CheckoutStartRequest,
  type Order,
  type OrderStatus,
} from '@/lib/api/contracts/checkout';
import { applyStreamEvent } from '@/lib/api/contracts/live';
import type { PassportClaimReason } from '@/lib/api/contracts/passport';
import type { ChangeEmailReason, LinkGoogleReason, ProfileSettings, ScheduleReason, UnlinkGoogleReason } from '@/lib/api/contracts/profile';
import type { RatingVoteReason } from '@/lib/api/contracts/rating';
import type { ToastCheckReason } from '@/lib/api/contracts/toasts';
import { createSimProfile } from '@/lib/api/sim/profile';
import { getData } from '@/lib/data/load';
import type { Author, ChatMessage, ReactionId, StreamChain, StreamSource, SystemPayload } from '@/lib/data/types';
import { CHAT_REACTION_IDS, type ChatMessageWire, type ChatReactionId } from '@time2fest/contracts';

// ── Типові твердження (тест падає в `tsc`, а не у vitest) ───────────────────────────────────────────────────────
export const sendReason: ChatSendReason = 'chat-closed';
export const translateReason: ChatTranslateReason = 'translate-limit';
export const startReasons: readonly CheckoutStartReason[] = [
  'pass-owned',
  'payments-off',
  'banned',
  'price-changed',
  'toasts-closed',
  'tier-off',
  'countries',
];
export const cancelReason: CheckoutCancelReason = 'already-paid';
export const claimReasons: readonly PassportClaimReason[] = ['claim-closed', 'no-presence', 'unknown-event'];
export const toastReason: ToastCheckReason = 'moderation';
export const googleReason: LinkGoogleReason = 'google-taken';
export const scheduleReason: ScheduleReason = 'schedule-full';
export const changeEmailReasons: readonly ChangeEmailReason[] = ['email', 'same-email', 'taken'];
export const unlinkReason: UnlinkGoogleReason = 'last-method';
export const voteReason: RatingVoteReason = 'not-rated';

export const systemKinds: readonly SystemPayload[] = [
  { kind: 'country-midnight', countries: [], eventIds: [] },
  { kind: 'greetings-counter', count: 1, flagCodes: [], eventId: 'e' },
  { kind: 'slow-mode', seconds: 5 },
  { kind: 'poll-open', pollId: 'p' },
  { kind: 'rating-leader', eventId: 'e', city: 'c', flagCode: 'UA', score: 5 },
  { kind: 'toast-midnight', zoneId: 'z', offsetMinutes: 0, countryIsos: [], toasters: [] },
  { kind: 'announcement', text: 't' },
  { kind: 'time-pending', eventId: 'e' },
];

// SPEC-15 AC-42: нові необов'язкові поля шва й рівність словника реакцій з контрактом (двобічна, інакше tsc падає).
export const chatLang: Pick<ChatMessage, 'lang'>[] = [{}, { lang: 'uk' }];
export const authorDeleted: Pick<Author, 'deleted'>[] = [{}, { deleted: true }];
type Eq<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const reactionIdsEqual: Eq<ReactionId, ChatReactionId> = true;

// SPEC-16 AC-4, AC-42: `held` на шві й дроті, латка з `createdAt`, переклад без `text`/`from`.
export const moderationEqual: Eq<ChatMessage['moderation'], ChatMessageWire['moderation']> = true;
export const heldMessage: Pick<ChatMessage, 'moderation'> = { moderation: 'held' };
export const personalUpdate: ChatEvent = { type: 'update', room: 'world', id: 'm1', patch: { moderation: 'ok', createdAt: 1 } };
export const translateParams: Eq<Parameters<ChatService['translate']>, [messageId: string, to: string]> = true;

const product = { kind: 'pass' } as const;
export const reqWithout: CheckoutStartRequest = { product, returnPath: '/', clientId: 'c' };
export const reqWith: CheckoutStartRequest = { ...reqWithout, priceVersion: 3 };
export const orderExtras: readonly Pick<Order, 'price' | 'priceVersion'>[] = [{}, { price: { amount: 5, currency: 'USD' }, priceVersion: 3 }];
export const sessionExtras: readonly Pick<Session, 'passNight'>[] = [{}, { passNight: '2026-27' }];
export const settingsExtras: readonly Pick<ProfileSettings, 'reminderEmails'>[] = [{}, { reminderEmails: true }];

const data = getData();
const [eventId, chain] = [...data.chainsByEventId.entries()][0]!;
export const versionedChain: StreamChain = { ...chain, version: 2 };
export const overriddenSource: StreamSource = { ...chain.sources[0]!, override: true };

describe('словник шва', () => {
  it('SPEC-15: lang і author.deleted — необов’язкові, реакції збігаються з контрактом', () => {
    expect(chatLang[1]!.lang).toBe('uk');
    expect(authorDeleted[1]!.deleted).toBe(true);
    expect(new Set(CHAT_REACTION_IDS).size).toBe(25);
  });

  it('SPEC-16: held і латка з createdAt', () => {
    expect(heldMessage.moderation).toBe('held');
    expect(personalUpdate.type === 'update' && personalUpdate.patch.createdAt).toBe(1);
  });

  it('isFinalOrder: refunded не кінцевий, решта — як було', () => {
    const final: OrderStatus[] = ['paid', 'declined', 'cancelled', 'expired'];
    const open: OrderStatus[] = ['open', 'pending', 'refunded'];
    for (const s of final) expect(isFinalOrder(s)).toBe(true);
    for (const s of open) expect(isFinalOrder(s)).toBe(false);
  });

  it('applyStreamEvent: hide прибирає джерело (SPEC-12 AC-18)', () => {
    const chains = data.chainsByEventId;
    const hidden = chain.sources[0]!.id;
    const next = applyStreamEvent(chains, { type: 'hide', eventId, sourceId: hidden, version: 1 }, 0).chains;
    expect(next.get(eventId)!.sources.some((s) => s.id === hidden)).toBe(false);
  });

  it('AC-27: sim-профіль не має ключа reminderEmails', async () => {
    const res = await createSimProfile().get();
    expect(res.ok).toBe(true);
    if (res.ok) expect('reminderEmails' in res.value.settings).toBe(false);
  });
});
