/**
 * SPEC-22b (2026-12-22): після `versions upload --tag full-site` повного сайту в Worker t2f-prelaunch викладання
 * передстарту (`workers/prelaunch/scripts/deploy.mjs`) відмовляє без `--over-full-site`.
 */
import { describe, expect, it } from 'vitest';
// @ts-expect-error — .mjs без типів
import { FULL_SITE_TAG, OVER_FULL_SITE_FLAG, findFullSiteVersion, guardDecision } from '../../../workers/prelaunch/scripts/fullSiteGuard.mjs';

const prelaunch = { id: 'a1', metadata: { created_on: '2026-12-20T08:00:00Z' }, annotations: { 'workers/triggered_by': 'upload' } };
const full = { id: 'f1', metadata: { created_on: '2026-12-24T10:00:00Z' }, annotations: { 'workers/tag': FULL_SITE_TAG, 'workers/triggered_by': 'version_upload' } };

describe('запобіжник повного сайту в deploy.mjs', () => {
  it('знаходить версію з міткою full-site', () => {
    expect(findFullSiteVersion([prelaunch])).toBeNull();
    expect(findFullSiteVersion([prelaunch, full])).toEqual({ id: 'f1', created: '2026-12-24T10:00:00Z' });
  });

  it('без повної версії — викладає', () => {
    expect(guardDecision({ listed: { ok: true, versions: [prelaunch] }, flag: false })).toEqual({ allow: true });
  });

  it('з повною версією — відмова без прапорця, з прапорцем — дозвіл із приміткою', () => {
    const no = guardDecision({ listed: { ok: true, versions: [prelaunch, full] }, flag: false });
    expect(no.allow).toBe(false);
    expect('reason' in no && no.reason).toContain(OVER_FULL_SITE_FLAG);
    const yes = guardDecision({ listed: { ok: true, versions: [prelaunch, full] }, flag: true });
    expect(yes).toMatchObject({ allow: true });
    expect('note' in yes && yes.note).toContain('f1');
  });

  it('список версій недоступний чи не масив — відмова без прапорця', () => {
    expect(guardDecision({ listed: { ok: false, error: 'код 1' }, flag: false }).allow).toBe(false);
    expect(guardDecision({ listed: { ok: true, versions: { x: 1 } }, flag: false }).allow).toBe(false);
    expect(guardDecision({ listed: { ok: false, error: 'код 1' }, flag: true }).allow).toBe(true);
  });
});
