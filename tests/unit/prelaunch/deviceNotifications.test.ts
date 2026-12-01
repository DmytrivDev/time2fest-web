import { describe, expect, it, vi } from 'vitest';
import { createDeviceNotifications, NOTIF_STORAGE_KEY, parseStored } from '@/lib/prelaunch/deviceNotifications';
import { liveReminders } from '@/lib/prelaunch/reminders';
import { getData } from '@/lib/data/load';

function memStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m };
}

const item = (id: string, kind: 'live' | 'stamp' = 'live') => ({ id, kind, params: { city: 'Токіо', country: 'Японія', time: '17:00' }, href: '/country/japan/', flag: 'JP', createdAt: 1 });

describe('device notifications (prelaunch)', () => {
  it('saves settings and reads them back from localStorage (another instance)', async () => {
    const storage = memStorage();
    const a = createDeviceNotifications({ storage, target: null });
    const saved = await a.updateSettings({ kinds: { live: false } });
    expect(saved.ok && saved.value.kinds.live).toBe(false);
    const b = createDeviceNotifications({ storage, target: null });
    const got = await b.getSettings();
    expect(got.ok && got.value).toMatchObject({ enabled: true, kinds: { live: false, stamp: true } });
    expect(JSON.parse(storage.map.get(NOTIF_STORAGE_KEY)!).v).toBe(1);
  });

  it('creates a reminder once per event key and emits it', async () => {
    const storage = memStorage();
    const svc = createDeviceNotifications({ storage, target: null });
    const seen = vi.fn();
    svc.subscribe(seen);
    expect(svc.remind(item('live:e1'))).toBe(true);
    expect(svc.remind(item('live:e1'))).toBe(false);
    await svc.markRead('all');
    expect(svc.remind(item('live:e1'))).toBe(false);
    const list = await svc.list();
    expect(list.ok && list.value.map((x) => [x.id, x.read])).toEqual([['live:e1', true]]);
    expect(seen).toHaveBeenCalledWith({ type: 'added', item: { ...item('live:e1'), read: false } });
  });

  it('does not create a reminder when its kind or everything is off', async () => {
    const svc = createDeviceNotifications({ storage: memStorage(), target: null });
    await svc.updateSettings({ kinds: { live: false } });
    expect(svc.remind(item('live:e2'))).toBe(false);
    await svc.updateSettings({ kinds: { live: true }, enabled: false });
    expect(svc.remind(item('live:e2'))).toBe(false);
    const list = await svc.list();
    expect(list.ok && list.value).toEqual([]);
  });

  it('works without storage and ignores broken data', () => {
    expect(parseStored('{oops').items).toEqual([]);
    expect(parseStored(JSON.stringify({ v: 2, items: [item('x')] })).items).toEqual([]);
    const svc = createDeviceNotifications({ storage: null, target: null });
    expect(svc.remind(item('live:e3'))).toBe(true);
  });

  it('builds live reminders only inside the 15-minute window', () => {
    const data = getData();
    const e = [...data.eventsById.values()][0]!;
    const opts = { locale: 'uk' as const, countryHref: (iso: string) => `/c/${iso}/` };
    expect(liveReminders(e.midnightMs - 60 * 60_000, [e.id], data, opts)).toEqual([]);
    const [n] = liveReminders(e.midnightMs - 10 * 60_000, [e.id], data, opts);
    expect(n).toMatchObject({ id: `live:${e.id}`, kind: 'live', flag: e.countryIso, href: `/c/${e.countryIso}/` });
  });
});
