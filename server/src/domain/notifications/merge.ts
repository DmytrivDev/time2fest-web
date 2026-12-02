/**
 * SPEC-19 W5 (AC-12, [А14]): merging a guest's inbox into the account's. Items are the union by key; read = read in
 * either; the settings are the account's unless they are the defaults, then the guest's. The union is not trimmed
 * here: storage keeps every key (the primary key is the tombstone, AC-9) and the list shows the newest 60.
 */
import { NOTIF_LIST_MAX } from '@time2fest/contracts';
import type { Notif, NotifSettings } from '@time2fest/contracts';
import { isDefaultSettings } from './settings';

export function newestFirst(a: Notif, b: Notif): number {
  return b.createdAt - a.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function mergeItems(account: readonly Notif[], guest: readonly Notif[]): Notif[] {
  const byKey = new Map<string, Notif>();
  for (const item of [...account, ...guest]) {
    const seen = byKey.get(item.id);
    byKey.set(item.id, seen ? ({ ...seen, read: seen.read || item.read } as Notif) : item);
  }
  return [...byKey.values()].sort(newestFirst);
}

export function newest(items: readonly Notif[], max: number = NOTIF_LIST_MAX): Notif[] {
  return [...items].sort(newestFirst).slice(0, max);
}

export function mergeSettings(account: NotifSettings, guest: NotifSettings): NotifSettings {
  return isDefaultSettings(account) ? guest : account;
}
