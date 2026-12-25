/**
 * Admin settings (owner only; agents may not read it). `agentPublish` (AC-19): while it is off,
 * an agent's attempt to publish is kept as a proposal. Absent counts as on (the default).
 */
import type { GlobalConfig } from 'payload';
import { ownerOnly } from '../access/policies';

export const ADMIN_SETTINGS = 'admin-settings';

export const adminSettings: GlobalConfig = {
  slug: ADMIN_SETTINGS,
  label: 'Налаштування адмінки',
  access: { read: ownerOnly, update: ownerOnly, readVersions: ownerOnly },
  fields: [
    { name: 'agentPublish', type: 'checkbox', defaultValue: true },
    // SPEC-21b: written by `live/sources.ts` (`setStreamsMode`), checked in the domain, not in the database.
    { name: 'streamsMode', type: 'text', defaultValue: 'review', admin: { hidden: true } },
    { name: 'streamsDecider', type: 'text', defaultValue: 'self', admin: { hidden: true } },
  ],
};
