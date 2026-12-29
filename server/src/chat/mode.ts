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

/**
 * The verdict thresholds of a chat message, day and night the same (owner, 2026-12-29: no manual moderation). The owner's
 * mark goes from 0 (worst) to 100 (fine), the AI's score the other way (0 … 1): a mark below `passPercent` is rejected at
 * once, an equal one passes. `review` (the owner queue) is left only for a score no model gives, which the test door sets.
 */
export function chatThresholds(passPercent: number): { review: number; block: number } {
  const worst = 1 - passPercent / 100;
  return { review: worst + 1e-6, block: worst + 3e-6 };
}
