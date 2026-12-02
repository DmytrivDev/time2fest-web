'use client';

/**
 * Перенесення налаштувань сповіщень пристрою (`t2f:notif:v1`, SPEC-19 [А15], AC-34, EC-10).
 * Раз за завантаження: читаємо ключ (розбір із запасним шляхом), якщо сервер віддає типові налаштування, а локальні
 * відрізняються — один `updateSettings`; ключ видаляємо завжди; вхідні й прочитане не переносимо.
 */
import { useEffect } from 'react';
import { DEFAULT_NOTIF_SETTINGS, NOTIF_TOGGLE_KINDS, type NotifSettings, type NotifSettingsPatch } from '@time2fest/contracts';
import type { NotificationsService } from '@/lib/api/contracts/notifications';
import { getService } from '@/lib/api/services';

export const NOTIF_STORAGE_KEY = 't2f:notif:v1';

type Store = Pick<Storage, 'getItem' | 'removeItem'>;

/** Лише налаштування з розібраного ключа; зіпсоване чи чужої версії — `null`. */
export function parseLocalSettings(raw: string | null): NotifSettings | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw) as { v?: unknown; settings?: { enabled?: unknown; kinds?: Record<string, unknown> } } | null;
    if (!x || x.v !== 1 || !x.settings) return null;
    const kinds = { ...DEFAULT_NOTIF_SETTINGS.kinds };
    for (const k of NOTIF_TOGGLE_KINDS) {
      const v = x.settings.kinds?.[k];
      if (typeof v === 'boolean') kinds[k] = v;
    }
    return { enabled: typeof x.settings.enabled === 'boolean' ? x.settings.enabled : true, kinds };
  } catch {
    return null;
  }
}

const same = (a: NotifSettings, b: NotifSettings) => a.enabled === b.enabled && NOTIF_TOGGLE_KINDS.every((k) => a.kinds[k] === b.kinds[k]);

/**
 * Повертає, чи надіслано `PATCH`. Якщо сервер недоступний (не вдалося прочитати налаштування) — ключ лишається
 * до наступного завантаження, щоб не втратити вибір людини.
 */
export async function migrateDeviceSettings(deps: { storage: Store | null; service: Pick<NotificationsService, 'getSettings' | 'updateSettings'> }): Promise<boolean> {
  const { storage, service } = deps;
  let raw: string | null;
  try {
    raw = storage ? storage.getItem(NOTIF_STORAGE_KEY) : null;
  } catch {
    return false;
  }
  if (raw === null) return false;
  const remove = () => {
    try {
      storage?.removeItem(NOTIF_STORAGE_KEY);
    } catch {
      /* сховище недоступне — нічого робити */
    }
  };
  const local = parseLocalSettings(raw);
  if (!local || same(local, DEFAULT_NOTIF_SETTINGS)) {
    remove();
    return false;
  }
  const server = await service.getSettings().catch(() => null);
  if (!server || !server.ok) return false;
  let sent = false;
  if (same(server.value, DEFAULT_NOTIF_SETTINGS)) {
    const patch: NotifSettingsPatch = { enabled: local.enabled, kinds: local.kinds };
    sent = true;
    await service.updateSettings(patch).catch(() => null);
  }
  remove();
  return sent;
}

let started = false;

/** Один запуск на завантаження сторінки (оболонка `SiteShell` монтується на кожній сторінці). */
export function useNotifMigration(): void {
  useEffect(() => {
    if (started) return;
    started = true;
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    if (!storage) return;
    void migrateDeviceSettings({ storage, service: getService('notifications') });
  }, []);
}
