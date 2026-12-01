/** First-screen tabs: every slot on a known tab, `?tab=` parsing falls back to the first tab. */
import { describe, expect, it } from 'vitest';
import { adminSlotRegistry, adminTabs, slotsOfTab, tabOf } from '../../src/registries/adminSlots';

describe('admin first-screen tabs', () => {
  it('the first tab is «Стан сайту»; unknown or absent ?tab= falls back to it', () => {
    expect(adminTabs[0]).toEqual({ key: 'site', label: 'Стан сайту' });
    expect(tabOf(undefined)).toBe('site');
    expect(tabOf('nope')).toBe('site');
    expect(tabOf('payments')).toBe('payments');
    expect(tabOf(['ops', 'site'])).toBe('ops');
  });

  it('every slot sits on a known tab and every tab has a slot', () => {
    const keys = new Set(adminTabs.map((t) => t.key));
    for (const row of adminSlotRegistry) expect(keys.has(row.tab)).toBe(true);
    for (const t of adminTabs) expect(slotsOfTab('production', t.key).length).toBeGreaterThan(0);
  });

  it('«Стан сайту» opens with the site switches', () => {
    expect(slotsOfTab('production', 'site')[0]?.key).toBe('40-site');
  });

  it('the test slice is on the monitoring tab only in the test class', () => {
    expect(slotsOfTab('test', 'ops').map((s) => s.key)).toContain('90-test');
    expect(slotsOfTab('production', 'ops').map((s) => s.key)).not.toContain('90-test');
  });
});
