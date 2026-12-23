/**
 * The local copy of the profile's nick and flag (SPEC-27 mirror walk, 2026-12-23). The chat composer, the "How should we sign
 * you" window and the quiet mode read `useGuestStore`; in `http` nobody wrote there, so the chat asked for a nick before
 * every message. The server's profile is the truth: each snapshot goes into the store, a cleared nick (another person
 * on this device) clears it too. In `sim` the profile comes from the same store, so nothing changes.
 */
import { useGuestStore } from '@/stores/guest';
import type { Profile } from '../contracts/profile';

/** The nick a signed-out visitor used in the chat: signing in releases it on the server, the new account's form offers it. */
let guestNick: string | undefined;
export const lastGuestNick = (): string | undefined => guestNick;

export function mirrorProfile(p: Pick<Profile, 'nick' | 'flagCode' | 'detectedFlag'>, signedIn = false): void {
  const g = useGuestStore.getState();
  const nick = p.nick?.trim() || undefined;
  const flagCode = p.flagCode ?? undefined;
  if (nick) guestNick = signedIn ? undefined : nick;
  // The device's own detection stays when the server has none.
  const detectedFlag = p.detectedFlag ?? g.detectedFlag;
  if (g.nick === nick && g.flagCode === flagCode && g.detectedFlag === detectedFlag) return;
  useGuestStore.setState({ nick, flagCode, detectedFlag });
}
