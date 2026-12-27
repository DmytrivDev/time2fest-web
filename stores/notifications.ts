/**
 * Сповіщення (дошка `Desk-Notif-New`, рішення власника 2026-11-09). Типи: трансляція з графіка почалась, штамп у паспорті,
 * відповідь у чаті, досягнення паспорта (країни, пояси), серія за свято. Тип `seat` («Перший ряд») прибрано разом із
 * рядом (рішення 2026-11-12): старі такі сповіщення й перемикач зі сховища відкидаються (`merge`).
 * Список на пристрої (нові зверху, прочитані — нижче); налаштування — «усі» і кожен тип окремо.
 * Шов (`docs/backend/frontend-seam.md`): цей стор — «сервер» імітації. Створює сповіщення
 * `lib/api/sim/NotificationsGenerator`; інтерфейс читає його лише через `lib/api/hooks/notifications` →
 * `lib/api/sim/notifications` (компонентам імпортувати стор заборонено правилом eslint).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  DEFAULT_NOTIF_SETTINGS,
  NOTIF_KINDS,
  NOTIF_SWITCHES,
  NOTIF_TOGGLE_KINDS,
  newestFirst,
  type Notif,
  type NotifKind,
  type NotifSwitch,
  type NotifToggleKind,
  type NotifWithout,
} from '@/lib/api/contracts/notifications';
import { safeJsonStorage } from '@/lib/storage/safe';

export const NOTIF_STORAGE_KEY = 't2f:notif:v1';
// Типи — з контракту шва; реекспорт для імітації (тестова панель, демо, скидання пристрою).
export { NOTIF_KINDS, NOTIF_TOGGLE_KINDS, type Notif, type NotifKind, type NotifToggleKind };

interface NotifState {
  items: Notif[];
  /** Усі ключі, що колись були створені (сезон): запис, обрізаний за межею 60, не воскресає (AC-9). */
  seen: string[];
  enabled: boolean;
  kinds: Record<NotifSwitch, boolean>;
  push(n: NotifWithout<'read' | 'createdAt'> & { createdAt?: number }): void;
  markRead(id: string): void;
  markAllRead(): void;
  clear(): void;
  setEnabled(v: boolean): void;
  setKind(kind: NotifSwitch, v: boolean): void;
}
const isToggleKind = (k: NotifKind): k is NotifToggleKind => (NOTIF_TOGGLE_KINDS as readonly string[]).includes(k);

/** Скільки пам’ятати. */
const MAX_ITEMS = 60;

export const useNotifStore = create<NotifState>()(
  persist(
    (set, get) => ({
      items: [],
      seen: [],
      enabled: true,
      kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds },
      push: (n) => {
        const s = get();
        if ((isToggleKind(n.kind) && (!s.enabled || !s.kinds[n.kind])) || s.seen.includes(n.id) || s.items.some((x) => x.id === n.id)) return;
        set({ items: newestFirst([{ ...n, createdAt: n.createdAt ?? Date.now(), read: false } as Notif, ...s.items]).slice(0, MAX_ITEMS), seen: [...s.seen, n.id] });
      },
      markRead: (id) => set((s) => ({ items: s.items.map((x) => (x.id === id ? { ...x, read: true } : x)) })),
      markAllRead: () => set((s) => ({ items: s.items.map((x) => ({ ...x, read: true })) })),
      clear: () => set({ items: [], seen: [] }),
      setEnabled: (enabled) => set({ enabled }),
      setKind: (kind, v) => set((s) => ({ kinds: { ...s.kinds, [kind]: v } })),
    }),
    {
      name: NOTIF_STORAGE_KEY,
      version: 1,
      storage: safeJsonStorage<Pick<NotifState, 'items' | 'seen' | 'enabled' | 'kinds'>>('local'),
      partialize: (s) => ({ items: s.items, seen: s.seen, enabled: s.enabled, kinds: s.kinds }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<NotifState>;
        const known = (k: unknown): k is NotifKind => (NOTIF_KINDS as readonly unknown[]).includes(k);
        const toggle = (k: unknown): k is NotifSwitch => (NOTIF_SWITCHES as readonly unknown[]).includes(k);
        const kinds = { ...DEFAULT_NOTIF_SETTINGS.kinds };
        for (const [k, v] of Object.entries(p.kinds ?? {})) if (toggle(k)) kinds[k] = v;
        const items = Array.isArray(p.items) ? p.items.filter((x) => known(x?.kind)) : [];
        const seen = [...new Set([...(Array.isArray(p.seen) ? p.seen.filter((k) => typeof k === 'string') : []), ...items.map((x) => x.id)])];
        return { ...current, ...p, kinds, items, seen };
      },
    },
  ),
);
