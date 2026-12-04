/**
 * Guest-merge handlers (SPEC-10 W30, AC-23, AC-24): when a guest signs in (code or Google), each row moves the
 * guest's data of one capability to the account. Rows are added by the waves that own the data: SPEC-11 registers
 * `bans`, `passes`, `profile` (`rights/links.ts`); SPEC-14 registers `stamps` (`presence/links.ts`); SPEC-17 registers `orders` (`payments/links.ts`). A test injects its own rows through `Deps.authLinks`.
 * Contract of a row: idempotent for `(fromSubject, toSubject)`; may throw — the merge then records a retry row and
 * raises `log` `auth/link-retry`, and the sign-in still completes. Sorted by `key`.
 */
import type { Deps } from '../endpoints/types';
import { assertRegistry } from '../platform/registry';
import { notificationsOf, presenceLinkPortsOf, ratingOf, rightsLinkPortsOf } from '../endpoints/deps';
import { createNotificationsLink } from '../notifications/links';
import { createRatingLink } from '../rating/links';
import { createOrdersLink } from '../payments/links';
import { rightsDbOf } from '../auth/pool';
import { createPresenceLinks } from '../presence/links';
import { createRightsLinks } from '../rights/links';

export interface AuthLinkInput {
  /** The guest's subject id (being removed). */
  fromSubject: string;
  /** The account's subject id. */
  toSubject: string;
  deps: Deps;
}

export interface AuthLinkHandler {
  /** Stable name (`[a-z0-9-]{1,48}`): the idempotency key, the retry row and the alarm detail use it. */
  key: string;
  link(input: AuthLinkInput): Promise<void>;
}

export const authLinkRegistry: readonly AuthLinkHandler[] = [
  ...createRightsLinks<Deps>((deps) => rightsLinkPortsOf(deps)),
  ...createPresenceLinks<Deps>((deps) => presenceLinkPortsOf(deps)),
  createNotificationsLink<Deps>((deps) => {
    const { store, publisher } = notificationsOf(deps);
    return { store, publisher, clock: { now: () => deps.clock.now() } };
  }),
  createRatingLink<Deps>((deps) => ({ store: ratingOf(deps).store, clock: { now: () => deps.clock.now() } })),
  createOrdersLink<Deps>((deps) => ({ db: () => rightsDbOf(deps) })),
].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

assertRegistry('authLinks', authLinkRegistry, (h) => h.key);
