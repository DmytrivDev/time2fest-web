/**
 * Admin first-screen slots (AC-26, AC-28): sorted by `key`, whose number prefix is the display
 * order. The test slice exists only in the `test` class — in every other class it is not even listed.
 * Every slot belongs to one tab of the first screen (`?tab=`); the first tab is the default.
 */
import type { ReactNode } from 'react';
import { assertRegistry } from '../platform/registry';
import type { EnvClass } from '../platform/env';

/** What a slice component receives; `fail` is read by the test slice only. */
export interface SliceProps {
  fail: boolean;
}
export type SliceComponent = (props: SliceProps) => ReactNode | Promise<ReactNode>;

/** The tabs of the first screen, in display order; the first is shown when `?tab=` is absent or unknown. */
export const adminTabs = [
  { key: 'site', label: 'Стан сайту' },
  { key: 'stats', label: 'Статистика' },
  { key: 'survey', label: 'Опитування' },
  { key: 'live', label: 'Ефір і джерела' },
  { key: 'payments', label: 'Оплати' },
  { key: 'chat', label: 'Чат і модерація' },
  { key: 'presence', label: 'Присутність' },
  { key: 'ops', label: 'Моніторинг і тривоги' },
] as const;
export type AdminTabKey = (typeof adminTabs)[number]['key'];

/** The tab named by a `?tab=` value; anything else → the first tab. */
export function tabOf(value: unknown): AdminTabKey {
  const v = Array.isArray(value) ? value[0] : value;
  return adminTabs.find((t) => t.key === v)?.key ?? adminTabs[0].key;
}

export interface AdminSlotRow {
  key: string;
  /** The first-screen tab the slot is shown on. */
  tab: AdminTabKey;
  order: number;
  /** Ukrainian title shown above the slice and in the error placeholder. */
  label: string;
  /** Loads the slice component (the one place that names it); the test slice is never imported statically. */
  load: () => Promise<SliceComponent | undefined>;
  testOnly?: true;
  /** Shown first on its tab, ahead of the `order` sequence (the site switches on «Стан сайту»). */
  tabFirst?: true;
}

export const adminSlotRegistry: readonly AdminSlotRow[] = [
  { key: '03-review', tab: 'live', order: 3, label: 'Чекають твого рішення', load: () => import('../admin/ReviewSlice').then((m) => m.ReviewSlice) },
  { key: '05-festival', tab: 'site', order: 5, label: 'Стан свята', load: () => import('../admin/FestivalSlice').then((m) => m.FestivalSlice) },
  { key: '07-stats', tab: 'stats', order: 7, label: 'Статистика', load: () => import('../admin/StatsSlice').then((m) => m.StatsSlice) },
  { key: '08-survey', tab: 'survey', order: 8, label: 'Опитування', load: () => import('../admin/SurveySlice').then((m) => m.SurveySlice) },
  { key: '10-corrections', tab: 'site', order: 10, label: 'Поправки подій', load: () => import('../admin/CorrectionsSlice').then((m) => m.CorrectionsSlice) },
  { key: '15-live', tab: 'live', order: 15, label: 'Ефір', load: () => import('../admin/LiveSlice').then((m) => m.LiveSlice) },
  { key: '17-streams', tab: 'live', order: 17, label: 'Джерела', load: () => import('../admin/StreamsSlice').then((m) => m.StreamsSlice) },
  { key: '20-unattended', tab: 'ops', order: 20, label: 'Режим без нагляду', load: () => import('../admin/UnattendedSlice').then((m) => m.UnattendedSlice) },
  { key: '30-moderation', tab: 'chat', order: 30, label: 'Модерація й AI', load: () => import('../admin/ModerationSlice').then((m) => m.ModerationSlice) },
  { key: '33-chat', tab: 'chat', order: 33, label: 'Чат', load: () => import('../admin/ChatSlice').then((m) => m.ChatSlice) },
  { key: '35-bans', tab: 'chat', order: 35, label: 'Бани', load: () => import('../admin/BansSlice').then((m) => m.BansSlice) },
  { key: '37-presence', tab: 'presence', order: 37, label: 'Присутність', load: () => import('../admin/PresenceSlice').then((m) => m.PresenceSlice) },
  { key: '40-site', tab: 'site', order: 40, label: 'Перемикачі сайту', load: () => import('../admin/SiteStateSlice').then((m) => m.SiteStateSlice), tabFirst: true },
  { key: '45-payments', tab: 'payments', order: 45, label: 'Новорічний пас і платежі', load: () => import('../admin/SiteStateSlice').then((m) => m.PaymentsSlice) },
  { key: '50-ops', tab: 'ops', order: 50, label: 'Моніторинг', load: () => import('../admin/OpsSlice').then((m) => m.OpsSlice) },
  { key: '90-test', tab: 'ops', order: 90, label: 'Тестовий зріз', load: () => import('../admin/TestSlice').then((m) => m.TestSlice), testOnly: true },
];

assertRegistry('admin-slots', adminSlotRegistry, (r) => r.key);

/** The slots shown in the given class, in display order. */
export function visibleSlots(cls: EnvClass, rows: readonly AdminSlotRow[] = adminSlotRegistry): AdminSlotRow[] {
  return rows.filter((r) => !r.testOnly || cls === 'test').sort((a, b) => a.order - b.order);
}

/** The slots of one tab shown in the given class, in display order. */
export function slotsOfTab(cls: EnvClass, tab: AdminTabKey, rows: readonly AdminSlotRow[] = adminSlotRegistry): AdminSlotRow[] {
  const slots = visibleSlots(cls, rows).filter((r) => r.tab === tab);
  return [...slots.filter((r) => r.tabFirst), ...slots.filter((r) => !r.tabFirst)];
}

/** `globalThis` key of the test door `admin-test-slice` (`{ fail: true }` makes the test slice throw). */
export const ADMIN_TEST_SLICE_FAIL = Symbol.for('t2f.adminTestSliceFail');

/** Sets the flag the test slice reads (the test door only). */
export function setAdminTestSliceFail(fail: boolean): void {
  (globalThis as Record<symbol, unknown>)[ADMIN_TEST_SLICE_FAIL] = fail;
}

/** Whether the test slice must throw after mount. */
export function adminTestSliceFails(): boolean {
  return (globalThis as Record<symbol, unknown>)[ADMIN_TEST_SLICE_FAIL] === true;
}
