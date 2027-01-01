/**
 * Root Payload endpoints of the owner (SPEC-07 AC-51 … AC-53, AC-75, AC-77; C9), served under
 * `/cms-api/<path>` (Payload's REST handler matches root `endpoints` there). Payload glue (ring 4), thin:
 * the slice is `scheduler/festival.ts`, the clock actions `timekeeping/control.ts`.
 *
 * - `GET /cms-api/festival-state` → `{ ok, value: FestivalStateView }` in every class, read only.
 * - `POST /cms-api/clock` `{ action: 'set', at } | { action: 'real' } | { action: 'restart-night' }`
 *   → `{ ok, value: { now, speed, virtual, epoch } }`. Registered ONLY in `rehearsal` and `test`: in
 *   `production` the path does not exist, so Payload answers it exactly like an unknown path (AC-52).
 * Both: behind the Access gate (the proxy's identity marker, checked again here like every guarded
 * Payload endpoint) and the `owner` role, else 403 with nothing read or changed (AC-53, AC-77). The
 * POST also needs `content-type: application/json` (S4-01: a cross-site form cannot send it without
 * a preflight; the proxy checks Origin) and a body of at most 1 KB matching the strict C9 schema.
 * Speed is not an admin action: it exists only in the `ops` CLI (spec07-q1).
 *
 * SPEC-08 (AC-10, AC-16, AC-17, AC-19 … AC-21), every class, the same gate, role, JSON and 1 KB rules:
 * - `POST /cms-api/site/switch` `SiteSwitchBody` → toggle-with-reason, mode always `manual`;
 * - `POST /cms-api/site/product` `SiteProductBody` → the choice of a product the products port lists;
 * - `GET /cms-api/site/view` → `{ state, paymentsPause, products, selections }` for the owner's slice.
 * A write runs in one transaction on the request (record, journal row, outbox event). Refusals:
 * `invalid` → 400 `validation` (with `reason`, e.g. `unknown-product`), `forbidden` → 403. No endpoint
 * accepts an amount: a price is always the listed product's.
 *
 * SPEC-12 (AC-50 … AC-56): `GET /cms-api/live/view` and `POST /cms-api/live/<action>` (`admin/liveEndpoints.ts`), every
 * class, the same gate, role, JSON and 1 KB rules (shared through `admin/cmsHttp.ts`).
 *
 * SPEC-21a (AC-31 … AC-33, AC-37): `GET /cms-api/stream-agent/{channels,candidates}`, `POST /cms-api/stream-agent/candidates`
 * (`agent-api/streamAgentEndpoints.ts`), the `stream-agent` role only, rate-limited, propose only.
 *
 * SPEC-13b (AC-30, AC-31, AC-66): `GET /cms-api/ops/overview` and `POST /cms-api/ops/settings` (`admin/opsEndpoints.ts`), owner only.
 *
 * SPEC-15 (AC-35, AC-36): `GET|POST /cms-api/chat/announcements`, `POST /cms-api/chat/announcements/remove`
 * (`admin/chatEndpoints.ts`), owner only, World only, audit journal.
 */
import type { ClockControlValue } from '@time2fest/contracts';
import { ClockControlBodySchema, SiteProductBodySchema, SiteSwitchBodySchema } from '@time2fest/contracts/schemas';
import type { Endpoint, PayloadRequest } from 'payload';
import { clockControlDepsOf, festivalDepsOf, processDeps } from '../adapters/processDeps';
import { resolveActor } from '../audit/journal';
import { siteOf } from '../endpoints/deps';
import type { Deps } from '../endpoints/types';
import type { EnvClass } from '../platform/env';
import { festivalState } from '../scheduler/festival';
import { chooseProduct, toggle, type SiteResult } from '../site/service';
import { readSnapshot } from '../site/snapshot';
import { CLOCK_CONTROL_CLASSES, controlClock } from '../timekeeping/control';
import { fail, isOwner, jsonBodyOf, NO_STORE } from './cmsHttp';
import { liveEndpoints } from './liveEndpoints';
import { opsEndpoints } from './opsEndpoints';
import { statsEndpoints } from './statsEndpoints';
import { surveyEndpoints } from './surveyEndpoints';
import { bansEndpoints } from './bansEndpoints';
import { chatEndpoints } from './chatEndpoints';
import { presenceEndpoints } from './presenceEndpoints';
import { streamsEndpoints } from './streamsEndpoints';
import { streamAgentEndpoints } from '../agent-api/streamAgentEndpoints';
import { reviewAgentEndpoints } from '../agent-api/reviewAgentEndpoints';
import { reviewEndpoints } from './reviewEndpoints';

function festivalStateEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/festival-state',
    method: 'get',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const deps = await resolve();
      // The owner's view is authoritative: re-read the shared clock instead of trusting this process's cache
      // (a process without the background refresher, or a change made a moment ago on another instance).
      await deps.sharedClock?.refresh().catch(() => undefined);
      const view = await festivalState(festivalDepsOf(deps, async () => req.payload));
      return Response.json({ ok: true, value: view }, { headers: NO_STORE });
    },
  };
}

function clockEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/clock',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, ClockControlBodySchema);
      if (body === null) return fail('validation');
      const control = clockControlDepsOf(await resolve());
      if (!control) return fail('forbidden');
      try {
        const result = await controlClock(control, 'owner', { ...resolveActor(req.user, req.context), kind: 'owner' }, body);
        if (!result.ok) return fail(result.code);
        const { now, speed, virtual, epoch } = result.value;
        const value: ClockControlValue = { now, speed, virtual, epoch };
        return Response.json({ ok: true, value }, { headers: NO_STORE });
      } catch {
        // The change is one transaction: a failed store wrote nothing.
        return fail('unavailable');
      }
    },
  };
}

/** A site service result as the owner's answer. */
function siteAnswer(result: SiteResult): Response {
  if (!result.ok) return result.reason === 'forbidden' ? fail('forbidden') : fail('validation', result.detail);
  return Response.json({ ok: true, value: { version: result.version, changed: result.changed } }, { headers: NO_STORE });
}

/** The owner from the request, as the journal names them. */
const ownerActor = (req: PayloadRequest) => ({ ...resolveActor(req.user, req.context), kind: 'owner' as const });

function siteSwitchEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/site/switch',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, SiteSwitchBodySchema);
      if (body === null) return fail('validation');
      const site = siteOf(await resolve());
      try {
        // The request is the transaction: the record, its journal row and the outbox event commit together.
        return siteAnswer(await toggle(site, req, ownerActor(req), body, 'manual'));
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function siteProductEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/site/product',
    method: 'post',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const body = await jsonBodyOf(req, SiteProductBodySchema);
      if (body === null) return fail('validation');
      const site = siteOf(await resolve());
      try {
        return siteAnswer(await chooseProduct(site, req, ownerActor(req), body));
      } catch {
        return fail('unavailable');
      }
    },
  };
}

function siteViewEndpoint(resolve: () => Promise<Deps>): Endpoint {
  return {
    path: '/site/view',
    method: 'get',
    handler: async (req) => {
      if (!isOwner(req)) return fail('forbidden');
      const site = siteOf(await resolve());
      try {
        // Sequential: the reads may share one database session (pg refuses concurrent queries on a client).
        const read = await readSnapshot(site.snapshot);
        const record = await site.store.read();
        const products = await site.products.list();
        if (!read.ok) return fail('unavailable', read.reason);
        const value = { state: read.state, paymentsPause: record.paymentsPause, products, selections: record.productSelections };
        return Response.json({ ok: true, value }, { headers: NO_STORE });
      } catch {
        return fail('unavailable');
      }
    },
  };
}

/**
 * The root endpoints of class `cls`. `resolve` gives the process deps (tests may pass their own).
 * `POST /clock` exists only where clock control exists (`rehearsal`, `test`).
 */
export function cmsEndpointsFor(cls: EnvClass, resolve: () => Promise<Deps> = processDeps): Endpoint[] {
  const endpoints = [festivalStateEndpoint(resolve)];
  if (CLOCK_CONTROL_CLASSES.includes(cls)) endpoints.push(clockEndpoint(resolve));
  // SPEC-08: the owner's site-state endpoints exist in every class.
  endpoints.push(siteProductEndpoint(resolve), siteSwitchEndpoint(resolve), siteViewEndpoint(resolve));
  // SPEC-12: the owner's live-air endpoints exist in every class.
  endpoints.push(...liveEndpoints(resolve));
  // SPEC-21a: the owner's stream sources endpoints (slice «Джерела», `admin/streamsEndpoints.ts`) exist in every class.
  endpoints.push(...streamsEndpoints(resolve));
  // SPEC-21a: the stream agent's three addresses (`agent-api/streamAgentEndpoints.ts`), propose only, every class.
  endpoints.push(...streamAgentEndpoints(resolve));
  // SPEC-21b: the review of found streams - the owner's one-tap queue and the cloud judge's addresses.
  endpoints.push(...reviewEndpoints(resolve), ...reviewAgentEndpoints(resolve));
  // SPEC-13b: the owner's monitoring overview and `ops-settings` change exist in every class (`admin/opsEndpoints.ts`).
  endpoints.push(...opsEndpoints(resolve));
  // The owner's «Статистика» page (2026-12-30): the ready snapshot and the switch (`admin/statsEndpoints.ts`).
  endpoints.push(...statsEndpoints(resolve));
  // The answers of the survey after the celebration (2027-01-01): read only.
  endpoints.push(...surveyEndpoints(resolve));
  // SPEC-11: the owner's ban slice endpoints (ban, unban, list; `admin/bansEndpoints.ts`) exist in every class.
  endpoints.push(...bansEndpoints(resolve));
  // SPEC-14: the owner's presence slice endpoints (list, add downtime; `admin/presenceEndpoints.ts`) exist in every class.
  endpoints.push(...presenceEndpoints(resolve));
  // SPEC-15: the owner's chat announcement endpoints (list, publish, remove; `admin/chatEndpoints.ts`) exist in every class.
  // SPEC-16 [П-7]: the same file adds the owner queue, per-room slow mode and chat moderation settings endpoints.
  endpoints.push(...chatEndpoints(resolve));
  return endpoints;
}
