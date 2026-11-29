/** Reply/report/reaction targets (SPEC-15 AC-23, [А15]): a target must be a visible regular message of the same room. */
export interface TargetMessage {
  room: string;
  kind: string;
  moderation: string;
  deleted?: boolean;
}

export function targetOk(msg: TargetMessage | null | undefined, room: string): boolean {
  if (!msg) return false;
  if (msg.kind === 'system') return false;
  if (msg.moderation === 'hidden') return false;
  if (msg.deleted) return false;
  return msg.room === room;
}
