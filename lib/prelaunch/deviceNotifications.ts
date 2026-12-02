/**
 * Передстартова збірка: домен «Сповіщення» на пристрої (сервера сповіщень немає до SPEC-19). Той самий контракт
 * (`lib/api/contracts/notifications`), що й `sim`/`http`: налаштування й вхідні — у `localStorage` (ключ із версією),
 * події — у межах вкладки й між вкладками (подія `storage`). Нагадування створює `components/prelaunch/ReminderWatcher`
 * через `remind` — як сервер: вимкнений вид не створюється, одна подія — одне сповіщення (стабільний `id`).
 * SPEC-19 при першому вході переносить налаштування звідси на сервер (`side-session-notes/.../handoff-spec19.md`).
 */
import {
  applyNotifEvent,
  applyNotifSettingsPatch,
  DEFAULT_NOTIF_SETTINGS,
  NOTIF_KINDS,
  NOTIF_TOGGLE_KINDS,
  type Notif,
  type NotifEvent,
  type NotificationsService,
  type NotifKind,
  type NotifWithout,
  type NotifSettings,
} from '@/lib/api/contracts/notifications';
import { ok } from '@/lib/api/result';

/** Ключ `localStorage`; нова версія формату — новий ключ (`t2f:notif:v2`) з перенесенням. */
export const NOTIF_STORAGE_KEY = 't2f:notif:v1';
/** Вхідні — останні 60 (як `GET /api/me/notifications`). */
export const INBOX_LIMIT = 60;
/** Ключі вже створених нагадувань (без дублів після «прочитано» й обрізання вхідних). */
const FIRED_LIMIT = 300;

export interface StoredNotifications {
  v: 1;
  settings: NotifSettings;
  items: Notif[];
  fired: string[];
}

export interface DeviceNotificationsService extends NotificationsService {
  /** Створити сповіщення, якщо вид увімкнено і цього `id` ще не було. Повертає, чи створено. */
  remind(item: NotifWithout<'read'>): boolean;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function emptyState(): StoredNotifications {
  return { v: 1, settings: { enabled: DEFAULT_NOTIF_SETTINGS.enabled, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds } }, items: [], fired: [] };
}

const isKind = (k: unknown): k is NotifKind => (NOTIF_KINDS as readonly unknown[]).includes(k);

/** Прочитати збережене; зіпсоване чи чужої версії — типове (вхідні порожні, усе ввімкнено). */
export function parseStored(raw: string | null): StoredNotifications {
  const base = emptyState();
  if (!raw) return base;
  try {
    const x = JSON.parse(raw) as Partial<StoredNotifications> | null;
    if (!x || x.v !== 1) return base;
    const kinds = { ...base.settings.kinds };
    for (const k of NOTIF_TOGGLE_KINDS) if (typeof x.settings?.kinds?.[k] === 'boolean') kinds[k] = x.settings.kinds[k];
    const items = Array.isArray(x.items)
      ? x.items.filter((n): n is Notif => !!n && typeof n.id === 'string' && isKind(n.kind) && typeof n.createdAt === 'number').slice(0, INBOX_LIMIT)
      : [];
    const fired = Array.isArray(x.fired) ? x.fired.filter((f): f is string => typeof f === 'string').slice(-FIRED_LIMIT) : [];
    return { v: 1, settings: { enabled: typeof x.settings?.enabled === 'boolean' ? x.settings.enabled : true, kinds }, items, fired };
  } catch {
    return base;
  }
}

function browserStorage(): Store | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function createDeviceNotifications(options: { storage?: Store | null; target?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null } = {}): DeviceNotificationsService {
  const storage = options.storage !== undefined ? options.storage : browserStorage();
  const target = options.target !== undefined ? options.target : typeof window === 'undefined' ? null : window;
  const listeners = new Set<(e: NotifEvent) => void>();
  // Без сховища (приватне вікно, заблоковано) — лише в пам’яті вкладки.
  let memory: StoredNotifications = emptyState();

  const read = (): StoredNotifications => {
    if (!storage) return memory;
    try {
      return parseStored(storage.getItem(NOTIF_STORAGE_KEY));
    } catch {
      return memory;
    }
  };
  const write = (next: StoredNotifications) => {
    memory = next;
    try {
      storage?.setItem(NOTIF_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // місця немає чи заблоковано — лишається в пам’яті вкладки
    }
  };
  const emit = (e: NotifEvent) => {
    for (const l of [...listeners]) l(e);
  };

  const onStorage = (ev: Event) => {
    const key = (ev as StorageEvent).key;
    if (key !== null && key !== NOTIF_STORAGE_KEY) return;
    const s = read();
    emit({ type: 'snapshot', items: s.items });
    emit({ type: 'settings', settings: s.settings });
  };

  return {
    async list() {
      return ok(read().items);
    },
    subscribe(onEvent) {
      if (listeners.size === 0) target?.addEventListener('storage', onStorage);
      listeners.add(onEvent);
      return () => {
        if (!listeners.delete(onEvent) || listeners.size > 0) return;
        target?.removeEventListener('storage', onStorage);
      };
    },
    async markRead(t) {
      const s = read();
      write({ ...s, items: applyNotifEvent(s.items, { type: 'read', target: t }) as Notif[] });
      emit({ type: 'read', target: t });
      return ok(undefined);
    },
    async getSettings() {
      return ok(read().settings);
    },
    async updateSettings(patch) {
      const s = read();
      const settings = applyNotifSettingsPatch(s.settings, patch);
      write({ ...s, settings });
      emit({ type: 'settings', settings });
      return ok(settings);
    },
    remind(item) {
      const s = read();
      if (item.kind === 'pay' || item.kind === 'account' ? false : !s.settings.enabled || !s.settings.kinds[item.kind]) return false;
      if (s.fired.includes(item.id) || s.items.some((x) => x.id === item.id)) return false;
      const added = { ...item, read: false } as Notif;
      write({ ...s, items: [added, ...s.items].slice(0, INBOX_LIMIT), fired: [...s.fired, item.id].slice(-FIRED_LIMIT) });
      emit({ type: 'added', item: added });
      return true;
    },
  };
}

let shared: DeviceNotificationsService | null = null;

/** Один сервіс на вкладку: його бере реєстр (`getService('notifications')`) і `ReminderWatcher`. */
export function deviceNotifications(): DeviceNotificationsService {
  shared ??= createDeviceNotifications();
  return shared;
}
