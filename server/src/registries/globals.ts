/**
 * Global registry: sorted, unique rows, one line per global. Every global is hardened by
 * `payload.config.ts` (the second Payload check, AC-5).
 */
import type { GlobalConfig } from 'payload';
import { assertRegistry } from '../platform/registry';
import { adminSettings } from '../globals/adminSettings';
import { chatModerationSettings } from '../globals/chatModerationSettings';
import { clockState } from '../globals/clockState';
import { liveState } from '../globals/liveState';
import { moderationSettings } from '../globals/moderationSettings';
import { opsSettings } from '../globals/opsSettings';
import { siteState } from '../globals/siteState';
import { unattendedState } from '../globals/unattendedState';

export interface GlobalRow {
  key: string;
  global: GlobalConfig;
}

export const globalRegistry: readonly GlobalRow[] = [
  { key: 'admin-settings', global: adminSettings },
  { key: 'chat-moderation-settings', global: chatModerationSettings },
  { key: 'clock-state', global: clockState },
  { key: 'live-state', global: liveState },
  { key: 'moderation-settings', global: moderationSettings },
  { key: 'ops-settings', global: opsSettings },
  { key: 'site-state', global: siteState },
  { key: 'unattended-state', global: unattendedState },
];

assertRegistry('globals', globalRegistry, (r) => r.key);
