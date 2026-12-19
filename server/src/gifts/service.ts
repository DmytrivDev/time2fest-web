/**
 * Gift pass use cases (SPEC-26 [Г4]…[Г9]; AC-3, AC-5…AC-11), ring 3.
 * - `create` — inside the checkout start transaction: the gift row with a fresh 256-bit token ([Г4]).
 * - `markReady` / `markRefunded` — from the Creem processor after the order's commit (idempotent).
 * - `list` — the buyer account's gifts; `link` only while `ready` ([Г5]).
 * - `lookup` — the link holder's view; unknown, unpaid and malformed tokens are one `not_found` (AC-9).
 * - `claim` — a signed-in account with a verified email; `pass-owned` leaves the gift `ready` (AC-7); one conditional
 *   UPDATE decides a race (AC-6); a grant refused after the claim releases it (AC-8); the same account again is
 *   idempotent (the grant is idempotent by `creem:<orderId>`); a refund that raced the grant revokes the new pass.
 * "Now" is the server clock. Tokens, names and signatures are never logged (AC-15).
 */
import { randomBytes } from 'node:crypto';
import { giftLinkOf, isGiftToken, type Gift, type GiftClaimResult, type GiftLocale, type GiftPublic } from '@time2fest/contracts';
import type { ApiFailure, ApiSuccess } from '../endpoints/types';
import { grantRefOf } from '../domain/payments/grantRef';
import { giftPublicStatus, giftStatus } from '../domain/gifts/state';
import type { GiftTexts } from '../domain/gifts/text';
import type { GrantResult, PassHolder, PassSource, RevokeResult } from '../rights/passes';
import type { RightsDb, RightsQuery } from '../rights/ports';
import { giftsStore, type GiftRow, type GiftsStore } from './store';

type Result<T> = ApiSuccess<T> | ApiFailure;
const fail = (code: ApiFailure['error']['code'], reason?: string): ApiFailure => ({ ok: false, error: reason === undefined ? { code } : { code, reason } });
export const giftNotFound = (): ApiFailure => ({ ok: false, error: { code: 'not_found' } });

/** 32 random bytes, base64url (43 chars). */
export const newGiftToken = (): string => randomBytes(32).toString('base64url');

export interface GiftsDeps {
  db(): Promise<RightsDb>;
  now(): number;
  /** `T2F_SEASON_END` in epoch ms: no activation after it ([Г8]). */
  seasonEnd(): number;
  /** SPEC-19 AC-22 gate of the payments service: the account's verified email or `unauthorized/sign-in-required`. */
  signInGate(input: { subject: string; subjectKind: 'guest' | 'account' }): Promise<Result<string>>;
  passes: {
    view(input: { accountId: string | null; device: string }): Promise<{ hasPass: boolean }>;
    passOwnedByEmail(email: string): Promise<boolean>;
    grantPass(input: { holder: PassHolder; source: PassSource; grantRef: string; issuedAt?: number }): Promise<GrantResult>;
    revokePass(grantRef: string): Promise<RevokeResult>;
  };
  newId(): string;
  newToken?: () => string;
  store?: GiftsStore;
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export interface ClaimInput {
  subject: string;
  subjectKind: 'guest' | 'account';
  device: string;
  token: string;
}

export interface GiftsService {
  create(q: RightsQuery, input: { orderId: string; buyerAccountId: string; texts: GiftTexts; locale: GiftLocale; siteOrigin: string; createdAt: number }): Promise<GiftRow>;
  byOrder(orderId: string, q?: RightsQuery): Promise<GiftRow | null>;
  markReady(orderId: string, paidAt: number): Promise<boolean>;
  markRefunded(orderId: string, at: number): Promise<GiftRow | null>;
  list(accountId: string | null): Promise<Result<Gift[]>>;
  lookup(token: unknown): Promise<Result<GiftPublic>>;
  claim(input: ClaimInput): Promise<Result<GiftClaimResult>>;
}

/** The buyer's wire view of a row. */
export function giftWire(row: GiftRow): Gift {
  const status = giftStatus(row);
  return {
    id: row.id,
    orderId: row.orderId,
    status,
    ...(row.recipientName !== null ? { recipientName: row.recipientName } : {}),
    ...(row.signature !== null ? { signature: row.signature } : {}),
    locale: row.locale,
    createdAt: row.createdAt,
    ...(row.paidAt !== null ? { paidAt: row.paidAt } : {}),
    ...(row.activatedAt !== null ? { activatedAt: row.activatedAt } : {}),
    refunded: row.refundedAt !== null,
    ...(status === 'ready' ? { link: giftLinkOf(row.siteOrigin, row.locale, row.token) } : {}),
  };
}

export function createGiftsService(deps: GiftsDeps): GiftsService {
  const store = deps.store ?? giftsStore;
  const newToken = deps.newToken ?? newGiftToken;

  /** Grant the claimed gift's pass; `pass-owned` → release the claim. A refund that raced the grant revokes it again. */
  async function grantFor(db: RightsDb, row: GiftRow, accountId: string): Promise<Result<GiftClaimResult>> {
    const grantRef = grantRefOf(row.orderId);
    const grant = () => deps.passes.grantPass({ holder: { account: accountId }, source: 'gift', grantRef, issuedAt: row.paidAt ?? deps.now() });
    let res = await grant();
    // A parallel claim of the same account may have just granted THIS gift's pass: the account's own-pass check then sees
    // it as «another pass». It is committed by now, so one more grant finds it by `grantRef` — never release then (AC-6).
    if (res.kind === 'pass-owned') res = await grant();
    if (res.kind === 'pass-owned') {
      await store.release(db, row.id, accountId);
      deps.log.info({ event: 'gift-claim', result: 'pass-owned-released', giftId: row.id });
      return fail('conflict', 'pass-owned');
    }
    const after = await store.byOrder(db, row.orderId);
    if (after !== null && after.refundedAt !== null) {
      await deps.passes.revokePass(grantRef);
      return fail('conflict', 'gift-revoked');
    }
    // The gift's pass belongs to somebody else (their claim won): this account gets nothing.
    if (res.pass.attachedUserId !== accountId) return fail('conflict', 'gift-used');
    if (res.pass.revokedAt !== null) return fail('conflict', 'gift-revoked');
    if (res.created) deps.log.info({ event: 'metric', metric: 'gifts.claims', result: 'activated' });
    return { ok: true, value: { status: 'activated' } };
  }

  return {
    async create(q, input) {
      return store.insert(q, {
        id: deps.newId(),
        orderId: input.orderId,
        token: newToken(),
        buyerAccountId: input.buyerAccountId,
        recipientName: input.texts.recipientName,
        signature: input.texts.signature,
        locale: input.locale,
        siteOrigin: input.siteOrigin,
        createdAt: input.createdAt,
      });
    },

    async byOrder(orderId, q) {
      return store.byOrder(q ?? (await deps.db()), orderId);
    },

    async markReady(orderId, paidAt) {
      return store.markReady(await deps.db(), orderId, paidAt);
    },

    async markRefunded(orderId, at) {
      return store.markRefunded(await deps.db(), orderId, at);
    },

    async list(accountId) {
      if (accountId === null) return { ok: true, value: [] };
      const rows = await store.ofBuyer(await deps.db(), accountId);
      return { ok: true, value: rows.map(giftWire) };
    },

    async lookup(token) {
      if (!isGiftToken(token)) return giftNotFound();
      const row = await store.byToken(await deps.db(), token);
      if (row === null) return giftNotFound();
      const status = giftPublicStatus(row, deps.now(), deps.seasonEnd());
      if (status === null) return giftNotFound();
      return {
        ok: true,
        value: { status, ...(row.recipientName !== null ? { recipientName: row.recipientName } : {}), ...(row.signature !== null ? { signature: row.signature } : {}), locale: row.locale },
      };
    },

    async claim({ subject, subjectKind, device, token }) {
      if (!isGiftToken(token)) return giftNotFound();
      const gate = await deps.signInGate({ subject, subjectKind });
      if (!gate.ok) return gate;
      const email = gate.value;
      const accountId = subject;
      const db = await deps.db();
      const row = await store.byToken(db, token);
      if (row === null || row.paidAt === null) return giftNotFound();
      if (row.activatedAt !== null) {
        // The same account again (a retry, a crash before the grant): idempotent; anybody else: used.
        if (row.activatedBy === accountId) return grantFor(db, row, accountId);
        return fail('conflict', 'gift-used');
      }
      if (row.revokedAt !== null) return fail('conflict', 'gift-revoked');
      if (deps.now() >= deps.seasonEnd()) return fail('conflict', 'gift-expired');
      // AC-7: a person who already holds a pass keeps the link alive for somebody else.
      if ((await deps.passes.view({ accountId, device })).hasPass || (await deps.passes.passOwnedByEmail(email))) {
        return fail('conflict', 'pass-owned');
      }
      const claimed = await store.claim(db, row.id, accountId, deps.now());
      if (claimed === null) {
        const now = await store.byToken(db, token);
        if (now !== null && now.activatedBy === accountId) return grantFor(db, now, accountId);
        return fail('conflict', now !== null && now.revokedAt !== null && now.activatedAt === null ? 'gift-revoked' : 'gift-used');
      }
      return grantFor(db, claimed, accountId);
    },
  };
}
