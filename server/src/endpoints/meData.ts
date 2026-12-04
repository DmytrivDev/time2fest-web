/**
 * Account self-deletion and the data export file (SPEC-20 part, pulled forward 2026-12-04, owner decision 4.12).
 * Account-only routes of the session's own subject (like `meAccount.ts`): without a session, or for a guest →
 * `unauthorized`. The subject is only ever the session's; no body or path carries an id.
 * - `POST /api/me/delete {}`: same-origin (`10-origin`, a mutating row); `me-delete` limit. Every subject-data handler
 *   erases in a safe order: all rows except `auth` first (in parallel, as `runSubjectData` does), and the `auth` row
 *   last — it deletes the user, its sign-in methods and every session (all devices signed out, `erased` published).
 *   If any handler of the first step fails, the user is kept, so the person can sign in and try again; every handler
 *   is idempotent, so a retry finishes the work. An active pass is not refunded (owner 2026-12-03); orders are
 *   anonymised, not deleted (`payments/subjectData.ts`, accounting 3 years). The answer clears the sign-in cookies.
 *   A second call after success has no session → `unauthorized`.
 * - `GET /api/me/export`: `me-export` limit; the bare `AccountExport` JSON as an attachment (errors keep the envelope).
 * Logs name capabilities only, never an email or id.
 */
import { ACCOUNT_EXPORT_FORMAT, type AccountExport } from '@time2fest/contracts';
import { accountDeleteBody } from '@time2fest/contracts/schemas';
import { AUTH_CAPABILITY, runSubjectDataInScope } from '../auth/subjectData';
import { envelope } from '../auth/response';
import type { SubjectDataDeclaration, SubjectDataRow } from '../platform/subjectData';
import { subjectDataRegistry } from '../registries/subjectData';
import { authOf } from './deps';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

const DELETE_BODY_MAX_BYTES = 256;

function accountOf(ctx: Ctx): string | undefined {
  return ctx.subject !== undefined && ctx.subjectKind === 'account' ? ctx.subject : undefined;
}

const rowsOf = (ctx: Ctx): readonly SubjectDataRow[] => ctx.deps.subjectData ?? subjectDataRegistry;
const isDeclaration = (r: SubjectDataRow): r is SubjectDataDeclaration => 'declarative' in r && r.declarative === true;

/** `Set-Cookie` lines that drop every Better Auth cookie of this browser (the session rows are already gone). */
async function clearedAuthCookies(ctx: Ctx): Promise<Headers> {
  const headers = new Headers();
  const cookies = (await authOf(ctx.deps).instance().$context).authCookies as Record<
    string,
    { name: string; options?: { path?: string; secure?: boolean; sameSite?: string; httpOnly?: boolean } }
  >;
  for (const c of Object.values(cookies)) {
    if (typeof c?.name !== 'string') continue;
    const o = c.options ?? {};
    const attrs = [`${c.name}=`, 'Max-Age=0', `Path=${o.path ?? '/'}`];
    if (o.httpOnly !== false) attrs.push('HttpOnly');
    if (o.secure === true || c.name.startsWith('__Secure-') || c.name.startsWith('__Host-')) attrs.push('Secure');
    if (typeof o.sameSite === 'string') attrs.push(`SameSite=${o.sameSite[0]?.toUpperCase() ?? ''}${o.sameSite.slice(1).toLowerCase()}`);
    headers.append('set-cookie', attrs.join('; '));
  }
  return headers;
}

async function deleteAccount(ctx: Ctx): Promise<Outcome> {
  const account = accountOf(ctx);
  if (account === undefined) return failure('unauthorized');
  const rows = rowsOf(ctx);
  const first = await runSubjectDataInScope(ctx.deps, 'erase', account, rows.filter((r) => r.capability !== AUTH_CAPABILITY));
  if (!first.ok) {
    ctx.log.error({ event: 'account-delete', outcome: 'failed', step: 'data', failed: first.failed });
    return failure('unavailable', { reason: 'erase-failed' });
  }
  const last = await runSubjectDataInScope(ctx.deps, 'erase', account, rows.filter((r) => r.capability === AUTH_CAPABILITY));
  if (!last.ok) {
    ctx.log.error({ event: 'account-delete', outcome: 'failed', step: 'auth', failed: last.failed });
    return failure('unavailable', { reason: 'erase-failed' });
  }
  ctx.log.info({ event: 'account-delete', outcome: 'ok' });
  return envelope({ deleted: true }, 200, await clearedAuthCookies(ctx));
}

async function exportAccount(ctx: Ctx): Promise<Outcome> {
  const account = accountOf(ctx);
  if (account === undefined) return failure('unauthorized');
  const rows = rowsOf(ctx);
  const res = await runSubjectDataInScope(ctx.deps, 'export', account, rows);
  if (!res.ok) {
    ctx.log.error({ event: 'account-export', outcome: 'failed', failed: res.failed });
    return failure('unavailable', { reason: 'export-failed' });
  }
  const now = new Date(ctx.clock.now());
  const file: AccountExport = {
    format: ACCOUNT_EXPORT_FORMAT,
    exportedAt: now.toISOString(),
    data: Object.fromEntries(Object.entries(res.results).map(([k, v]) => [k, v ?? null])),
    kept: rows.filter(isDeclaration).map(({ capability, retention, description }) => ({ capability, retention, description })),
  };
  const name = `time2fest-data-${now.toISOString().slice(0, 10)}.json`;
  return new Response(JSON.stringify(file, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'content-disposition': `attachment; filename="${name}"`,
      'x-content-type-options': 'nosniff',
    },
  });
}

/** `POST /api/me/delete`; listed in `meAccountRoutes` (one sorted list of the account rows). */
export const meDeleteRoute: RouteRow = {
  key: 'me-delete',
  method: 'POST',
  path: '/api/me/delete',
  needs: ['db'],
  body: accountDeleteBody,
  maxBodyBytes: DELETE_BODY_MAX_BYTES,
  rateLimit: 'me-delete',
  handler: deleteAccount,
};

/** `GET /api/me/export`; listed in `meAccountRoutes`. */
export const meExportRoute: RouteRow = {
  key: 'me-export',
  method: 'GET',
  path: '/api/me/export',
  needs: ['db'],
  rateLimit: 'me-export',
  handler: exportAccount,
};
