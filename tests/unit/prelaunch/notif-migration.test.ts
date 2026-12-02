import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_NOTIF_SETTINGS, type NotifSettings } from '@time2fest/contracts';
import { migrateDeviceSettings, NOTIF_STORAGE_KEY, parseLocalSettings } from '@/lib/prelaunch/notifMigration';

function mem(initial?: string) {
  const m = new Map<string, string>();
  if (initial !== undefined) m.set(NOTIF_STORAGE_KEY, initial);
  return { getItem: (k: string) => m.get(k) ?? null, removeItem: (k: string) => void m.delete(k), map: m };
}

const custom: NotifSettings = { enabled: true, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds, live: false } };
const stored = (s: NotifSettings) => JSON.stringify({ v: 1, settings: s, items: [{ id: 'x' }], fired: ['a'] });

function service(server: NotifSettings) {
  return {
    getSettings: vi.fn(async () => ({ ok: true as const, value: server })),
    updateSettings: vi.fn(async () => ({ ok: true as const, value: custom })),
  };
}

describe('device notification settings migration (AC-34, EC-10)', () => {
  it('server defaults + local differs: one PATCH, key removed', async () => {
    const storage = mem(stored(custom));
    const svc = service(DEFAULT_NOTIF_SETTINGS);
    expect(await migrateDeviceSettings({ storage, service: svc })).toBe(true);
    expect(svc.updateSettings).toHaveBeenCalledTimes(1);
    expect(svc.updateSettings).toHaveBeenCalledWith({ enabled: true, kinds: custom.kinds });
    expect(storage.map.has(NOTIF_STORAGE_KEY)).toBe(false);
  });

  it('server already changed (another device): no PATCH, key removed', async () => {
    const storage = mem(stored(custom));
    const svc = service({ enabled: false, kinds: DEFAULT_NOTIF_SETTINGS.kinds });
    expect(await migrateDeviceSettings({ storage, service: svc })).toBe(false);
    expect(svc.updateSettings).not.toHaveBeenCalled();
    expect(storage.map.has(NOTIF_STORAGE_KEY)).toBe(false);
  });

  it('local equals defaults or is corrupt: no request, key removed', async () => {
    for (const raw of [stored(DEFAULT_NOTIF_SETTINGS), '{not json', JSON.stringify({ v: 2 })]) {
      const storage = mem(raw);
      const svc = service(DEFAULT_NOTIF_SETTINGS);
      expect(await migrateDeviceSettings({ storage, service: svc })).toBe(false);
      expect(svc.getSettings).not.toHaveBeenCalled();
      expect(storage.map.has(NOTIF_STORAGE_KEY)).toBe(false);
    }
  });

  it('no key: nothing happens; unreachable server keeps the key for the next load', async () => {
    const svc = service(DEFAULT_NOTIF_SETTINGS);
    expect(await migrateDeviceSettings({ storage: mem(), service: svc })).toBe(false);
    expect(svc.getSettings).not.toHaveBeenCalled();
    const storage = mem(stored(custom));
    const down = { getSettings: vi.fn(async () => ({ ok: false as const, error: { code: 'network', reason: 'x' } })), updateSettings: vi.fn() };
    expect(await migrateDeviceSettings({ storage, service: down as never })).toBe(false);
    expect(storage.map.has(NOTIF_STORAGE_KEY)).toBe(true);
  });

  it('never carries the inbox over (parse returns settings only)', () => {
    expect(parseLocalSettings(stored(custom))).toEqual(custom);
  });
});
