/**
 * The unattended mode as the chat sees it (SPEC-16 [П-6]), application ring. Chat never writes the mode. P4 gives a
 * port that is "off" unless a source is passed; P5 wires the real source (boot read + `unattended.changed`).
 */
import type { ModerationSettings } from '../domain/moderation/settings';
import type { ModePort } from './ports';

export interface ChatMode extends ModePort {
  /** Replaces the source (P5 wiring; tests). */
  setSource(source: () => boolean): void;
}

export function createChatMode(source: () => boolean = () => false): ChatMode {
  let read = source;
  return {
    unattended: () => read(),
    setSource(next) {
      read = next;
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
