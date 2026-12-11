/**
 * Guest cleanup (SPEC-10 W41, AC-5), ring 3 — ports only, wall clock. Hourly under the lease `ops-auth`: guests with
 * no session activity for 30 days (at most 500 per run) are exported through every subject-data handler; a guest is
 * deleted with its sessions only when no handler except `auth` returned anything for it. A failed export keeps the
 * guest (retried next hour); deletion goes through Better Auth's internal adapter (the store re-checks staleness).
 * The job walks the stale guests with a keyset cursor (oldest first) and starts over only after a short batch, so
 * guests kept for other data never starve the rest (S10-09).
 * SPEC-11 W29 ([П-5], AC-31, AC-50): `profile`/`bans` data does not keep a guest; `held` (an `auth_link_retries` row
 * from it, or an active unattached pass on its device) does; after a removal `afterGuestRemoved` erases its rights rows.
 * SPEC-20 (AC-11, FR-PRIV-06): a guest kept for its data but inactive for 13 months is erased through the whole
 * subject-data registry (`eraseSubject`, which also deletes the guest); a failed erase keeps it for the next run.
 */
import { GUEST_PRUNE_BATCH, holdsOtherData, isStale, staleBefore } from '../domain/auth/guestPrune';
import { guestExpiryBefore } from '../domain/privacy/retention';
import type { SubjectDataResult } from '../platform/subjectData';
import type { Logger } from '../ports';
import type { OpsLease } from './ports';

export const GUEST_PRUNE_EVERY_MS = 3_600_000;
/** Longer than the run period: the holder renews it every hour. */
const LEASE_TTL_MS = 90 * 60_000;

export type GuestPruneOutcome = { result: 'idle' | 'not-held' } | { result: 'pruned'; removed: number; kept: number; failed: number };

export interface GuestPruneJob {
  run(now: number): Promise<GuestPruneOutcome>;
  release(): Promise<void>;
}

/** The sign-in side of the job (`auth/subjectData.ts` `createAuthGuestStore`). */
export interface GuestPruneStore {
  /** Stale guests ordered by (last activity, id), strictly after `after` (an earlier row's `cursor`) when given. */
  staleGuests(beforeMs: number, limit: number, after?: string): Promise<{ id: string; lastActiveAtMs: number; cursor?: string }[]>;
  deleteIfStale(id: string, beforeMs: number): Promise<boolean>;
}

export interface GuestPruneJobDeps {
  lease: OpsLease;
  guests: GuestPruneStore;
  /** `export` of one subject across the subject-data registry (inside the auth scope). */
  exportSubject(subjectId: string): Promise<SubjectDataResult>;
  /** The capabilities whose own data does not keep a guest. */
  ownCapability: string | readonly string[];
  /** Something else keeps the guest (retry row, unattached device pass). */
  held?(guestId: string): Promise<boolean>;
  /** Runs after the guest was deleted (its profile and bans rows; nick released). */
  afterGuestRemoved?(guestId: string): Promise<void>;
  /** Erases a guest with data through every subject-data handler, the guest itself last (SPEC-20 AC-11); true = done. */
  eraseSubject?(guestId: string): Promise<boolean>;
  log: Logger;
}

export function createGuestPruneJob(deps: GuestPruneJobDeps): GuestPruneJob {
  let lastRunAt: number | undefined;
  /** Where the next run continues; reset after a batch shorter than the limit (the walk wrapped). */
  let cursor: string | undefined;
  return {
    async run(now) {
      if (lastRunAt !== undefined && Math.abs(now - lastRunAt) < GUEST_PRUNE_EVERY_MS) return { result: 'idle' };
      if (!(await deps.lease.acquire('ops-auth', LEASE_TTL_MS))) return { result: 'not-held' };
      lastRunAt = now;
      const before = staleBefore(now);
      let removed = 0;
      let kept = 0;
      let failed = 0;
      let expired = 0;
      const expireBefore = guestExpiryBefore(now);
      const batch = await deps.guests.staleGuests(before, GUEST_PRUNE_BATCH, cursor);
      cursor = batch.length < GUEST_PRUNE_BATCH ? undefined : batch[batch.length - 1]?.cursor;
      for (const guest of batch) {
        if (!isStale(guest.lastActiveAtMs, now)) continue;
        const exported = await deps.exportSubject(guest.id).catch(() => null);
        if (exported === null || !exported.ok) {
          failed += 1;
          continue;
        }
        const expiring = deps.eraseSubject !== undefined && guest.lastActiveAtMs < expireBefore;
        const keptBy = holdsOtherData(exported.results, deps.ownCapability) ? true : deps.held ? await deps.held(guest.id).catch(() => null) : false;
        if (keptBy === null) {
          failed += 1;
          continue;
        }
        if (keptBy && expiring) {
          // 13 months without activity: the Privacy policy's limit for a guest session, whatever it holds.
          if (await deps.eraseSubject!(guest.id).catch(() => false)) expired += 1;
          else failed += 1;
          continue;
        }
        if (keptBy) {
          kept += 1;
          continue;
        }
        if (await deps.guests.deleteIfStale(guest.id, before)) {
          removed += 1;
          await deps.afterGuestRemoved?.(guest.id).catch(() => deps.log.warn({ event: 'auth-guest-prune', outcome: 'rights-not-erased' }));
        }
      }
      if (failed > 0) deps.log.warn({ event: 'auth-guest-prune', outcome: 'export-failed', failed });
      return expired > 0 ? { result: 'pruned', removed, kept, failed, expired } : { result: 'pruned', removed, kept, failed };
    },
    async release() {
      await deps.lease.release('ops-auth').catch(() => {});
    },
  };
}
