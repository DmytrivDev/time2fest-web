/**
 * Internal chat events (SPEC-15 AC-27, [А15]), application ring. "Reply to a message" is published exactly once per new
 * reply to another subject's message (never for an idempotent repeat, never for a reply to oneself). Readers: SPEC-19/21
 * (notifications). Publication never throws and never fails the send; a failure is logged without subject data (NFR-7),
 * pattern `presence/events.ts`.
 */
export const CHAT_REPLY_TOPIC = 'chat.reply';

/** Payload of the internal event "reply to a message". */
export interface ChatReplyPayload {
  /** Subject of the original message's author (who is answered). */
  toSubject: string;
  /** Subject of the one who replied. */
  fromSubject: string;
  /** The new reply message. */
  messageId: string;
  /** The message replied to. */
  replyToId: string;
  room: string;
}

export interface ChatEventPorts {
  /** The internal event publisher (absent without the event log). */
  internal(): { publish(tx: Record<string, never>, topic: string, payload: unknown): Promise<unknown> } | undefined;
  log: { warn(fields: Record<string, unknown>): void };
}

export async function publishReply(ports: ChatEventPorts, payload: ChatReplyPayload): Promise<void> {
  const warn = (fields: Record<string, unknown>) => {
    try {
      ports.log.warn(fields);
    } catch {
      // A logger never throws.
    }
  };
  try {
    const internal = ports.internal();
    if (internal) await internal.publish({}, CHAT_REPLY_TOPIC, payload);
    else warn({ event: 'chat-reply-event', result: 'not-configured' });
  } catch {
    warn({ event: 'chat-reply-event', result: 'unavailable' });
  }
}
