/**
 * Saving the moderation settings (SPEC-09 AC-42, AC-43): validate, then write through the store (one journal row, version + 1).
 * SPEC-16 AC-25, [А12]: the owner may also send the unattended thresholds pair (`unattendedReview`, `unattendedBlock`,
 * both together, `0 < review < block ≤ 1`); without it the stored pair is kept.
 */
import { validateSettings, type ModerationSettings, type SettingsField, type SettingsInput } from '../domain/moderation/settings';
import type { Actor, Tx } from '../audit/ports';
import type { ModerationSettingsStore } from './spend';

/** The owner's input: the SPEC-09 four, optionally the unattended pair (SPEC-16). */
export type SaveSettingsInput = SettingsInput & { unattendedReview?: number; unattendedBlock?: number };
export type SaveSettingsField = SettingsField | 'unattendedReview' | 'unattendedBlock';

export type SaveSettingsResult =
  | { ok: true; value: ModerationSettings }
  | { ok: false; code: 'validation'; fields: SaveSettingsField[] };

/** The unattended pair: both or neither; when present, `0 < review < block ≤ 1`. */
function unattendedFields(input: SaveSettingsInput): SaveSettingsField[] {
  const { unattendedReview: review, unattendedBlock: block } = input;
  if (review === undefined && block === undefined) return [];
  const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const fields: SaveSettingsField[] = [];
  if (!finite(block) || !(block > 0) || !(block <= 1)) fields.push('unattendedBlock');
  if (!finite(review) || !(review > 0) || !(review < 1) || !(finite(block) && review < block)) fields.push('unattendedReview');
  return fields;
}

export async function saveSettings(
  store: ModerationSettingsStore,
  tx: Tx | null,
  input: SaveSettingsInput,
  actor: Actor,
): Promise<SaveSettingsResult> {
  const verdict = validateSettings(input);
  const fields: SaveSettingsField[] = [...(verdict.ok ? [] : verdict.fields), ...unattendedFields(input)];
  if (fields.length > 0) return { ok: false, code: 'validation', fields };
  const pair =
    input.unattendedReview !== undefined && input.unattendedBlock !== undefined
      ? { unattendedReviewThreshold: input.unattendedReview, unattendedBlockThreshold: input.unattendedBlock }
      : {};
  const value = await store.write(
    tx,
    {
      reviewThreshold: input.review,
      blockThreshold: input.block,
      nightCeilingUsd: input.nightCeilingUsd,
      monthCeilingUsd: input.monthCeilingUsd,
      ...pair,
    },
    actor,
  );
  return { ok: true, value };
}
