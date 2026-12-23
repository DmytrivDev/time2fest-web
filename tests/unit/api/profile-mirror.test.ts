// The account's nick must reach the chat (found on the mirror 2026-12-23: in `http` the chat asked for a nick before every message).
import { beforeEach, describe, expect, it } from 'vitest';
import { lastGuestNick, mirrorProfile } from '@/lib/api/hooks/profileMirror';
import { useGuestStore } from '@/stores/guest';

describe('mirrorProfile', () => {
  beforeEach(() => useGuestStore.setState({ nick: undefined, flagCode: undefined, detectedFlag: 'UA' }));

  it('the server nick and flag reach the store the chat reads', () => {
    mirrorProfile({ nick: 'Test Streamer', flagCode: 'FR', detectedFlag: null });
    expect(useGuestStore.getState()).toMatchObject({ nick: 'Test Streamer', flagCode: 'FR', detectedFlag: 'UA' });
  });

  it('another person on the device: no nick on the server clears the old one', () => {
    mirrorProfile({ nick: 'Old', flagCode: 'FR', detectedFlag: 'FR' });
    mirrorProfile({ nick: null, flagCode: null, detectedFlag: null });
    expect(useGuestStore.getState().nick).toBeUndefined();
    expect(useGuestStore.getState().flagCode).toBeUndefined();
  });

  it('a guest nick is still offered after signing in; an account nick is not', () => {
    mirrorProfile({ nick: 'Guest1', flagCode: 'FR', detectedFlag: 'FR' }, false);
    mirrorProfile({ nick: null, flagCode: null, detectedFlag: null }, true);
    expect(lastGuestNick()).toBe('Guest1');
    mirrorProfile({ nick: 'Account1', flagCode: 'FR', detectedFlag: 'FR' }, true);
    mirrorProfile({ nick: null, flagCode: null, detectedFlag: null }, false);
    expect(lastGuestNick()).toBeUndefined();
  });

  it('the same values write nothing', () => {
    mirrorProfile({ nick: 'A1', flagCode: 'FR', detectedFlag: 'UA' });
    let writes = 0;
    const off = useGuestStore.subscribe(() => (writes += 1));
    mirrorProfile({ nick: 'A1', flagCode: 'FR', detectedFlag: 'UA' });
    off();
    expect(writes).toBe(0);
  });
});
