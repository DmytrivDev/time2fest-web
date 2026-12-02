/**
 * Subject data of notifications (SPEC-19 AC-13): the row `notifications` of `registries/subjectData.ts`. Export =
 * items (newest first) and settings; erase and anonymise = delete both (nothing here has to be kept).
 */
import type { SubjectDataHandler } from '../platform/subjectData';
import type { NotificationsStore } from './ports';

export const NOTIFICATIONS_CAPABILITY = 'notifications';

export function createNotificationsSubjectData(store: () => NotificationsStore): SubjectDataHandler {
  return {
    capability: NOTIFICATIONS_CAPABILITY,
    export: (subjectId) => store().exportFor(subjectId),
    erase: (subjectId) => store().eraseFor(subjectId),
    anonymise: (subjectId) => store().eraseFor(subjectId),
  };
}
