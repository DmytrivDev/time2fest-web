/** The project's own account (owner decision 2026-12-30): the session flag and the chat badge, only for that one id. */
import { describe, expect, it } from 'vitest';
import { parseSession } from '@time2fest/contracts';
import { ownerIdOf } from '../../src/auth/owner';
import { toSession, type BaSession, type PassViewPort } from '../../src/auth/response';
import type { AuthInstance } from '../../src/auth/instance';
import { messageWireOf } from '../../src/chat/wire';
import type { ChatMessageRow } from '../../src/chat/ports';

const auth = { $context: Promise.resolve({ internalAdapter: { findAccounts: async () => [] } }) } as unknown as AuthInstance;
const passes: PassViewPort = { view: async () => ({ hasPass: false, passOn: null, passSince: null, devicePass: null }) };
const found = (id: string): BaSession => ({
  session: { createdAt: '2026-12-30T10:00:00Z', expiresAt: '2027-01-30T10:00:00Z' },
  user: { id, email: 'someone@example.test', isAnonymous: false },
});

describe('owner account', () => {
  it('reads the id from the environment; empty or absent = nobody', () => {
    expect(ownerIdOf({ vars: { T2F_OWNER_USER_ID: 'owner-user-1' } })).toBe('owner-user-1');
    expect(ownerIdOf({ vars: { T2F_OWNER_USER_ID: '' } })).toBeUndefined();
    expect(ownerIdOf({ vars: {} })).toBeUndefined();
  });

  it('flags only that account in the session', async () => {
    const own = await toSession(auth, found('owner-user-1'), 'device-1', passes, 'owner-user-1');
    expect(own.owner).toBe(true);
    expect(parseSession(own)).not.toBeNull();
    expect(await toSession(auth, found('someone-else'), 'device-1', passes, 'owner-user-1')).not.toHaveProperty('owner');
    expect(await toSession(auth, null, 'device-1', passes, 'owner-user-1')).not.toHaveProperty('owner');
    expect(await toSession(auth, found('owner-user-1'), 'device-1', passes)).not.toHaveProperty('owner');
  });

  it('keeps the owner badge on the wire', () => {
    const row = { id: 'm1', room: 'world', kind: 'regular', createdAt: 1, moderation: 'ok', authorId: 'a1', nick: 'Time2Fest', flagCode: 'ua', badges: ['owner', 'pass', 'x'], deletedAt: null, authorDeleted: false, system: null, lang: null, text: 'hi', replyTo: null, depth: null } as unknown as ChatMessageRow;
    expect(messageWireOf(row).author?.badges).toEqual(['owner', 'pass']);
  });
});
