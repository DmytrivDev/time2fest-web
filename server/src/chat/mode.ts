/**
 * The unattended mode as the chat sees it (SPEC-16 [П-6], [А8]; AC-43 … AC-45), application ring. Chat never writes
 * the mode: it only consumes the internal event `unattended.changed` (`apply`, from the subscriber row
 * `chat-unattended`) and reads the stored state (`refresh`: at boot and every 10 s by the slow-mode ticker, which also
 * heals a missed event). Every state carries the mode's version; an older one never replaces a newer one, so an event
 * and a read racing each other settle on the latest transition.
 *
 * While the mode is on (rules elsewhere read `unattended()`): the unattended verdict thresholds (`chatThresholds`),
 * new authors held in every room (`holdsNewAuthors`), the night slow mode of `world` (`domain/chat/slowMode.ts`) and
 * the night report rule (reports). Owner manual values are never written.
 */
import type { ModerationSettings } from '../domain/moderation/settings';
import type { ModePort } from './ports';

/** One known state of the mode. */
export interface ModeState {
  on: boolean;
  version: number;
}

export interface ChatMode extends ModePort {
  /** Applies a state (event or read); ignored when older than the known one. Returns whether `unattended()` changed. */
  apply(state: ModeState): boolean;
  /** Reads the stored state through the source and applies it; a failed read keeps the known state. */
  refresh(): Promise<void>;
  /** Replaces the source of `refresh` (composition; tests). */
  setSource(read: () => Promise<ModeState>): void;
}

/** The `unattended.changed` payload as the chat needs it, or `null` when it is not one. */
export function modeStateOf(payload: unknown): ModeState | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const p = payload as Record<string, unknown>;
  if (typeof p.on !== 'boolean' || typeof p.version !== 'number' || !Number.isFinite(p.version)) return null;
  return { on: p.on, version: p.version };
}

export function createChatMode(read: () => Promise<ModeState> = async () => ({ on: false, version: 0 })): ChatMode {
  let source = read;
  let known: ModeState = { on: false, version: -1 };
  const apply = (state: ModeState): boolean => {
    if (state.version < known.version) return false;
    const changed = state.on !== known.on;
    known = { on: state.on, version: state.version };
    return changed;
  };
  return {
    unattended: () => known.on,
    apply,
    async refresh() {
      let state: ModeState;
      try {
        state = await source();
      } catch {
        return;
      }
      apply(state);
    },
    setSource(next) {
      source = next;
    },
  };
}

/** The verdict thresholds of a chat message ([П-4], AC-43): the unattended pair while the mode is on, else none (day pair). */
export function chatThresholds(
  mode: ModePort,
  settings: Pick<ModerationSettings, 'unattendedReviewThreshold' | 'unattendedBlockThreshold'>,
): { review: number; block: number } | undefined {
  if (!mode.unattended()) return undefined;
  return { review: settings.unattendedReviewThreshold, block: settings.unattendedBlockThreshold };
}
