/**
 * Channel names the site subscribes to (SPEC-16 AC-1, [А15]), ring 1 — pure.
 *
 * Built with the same rule the publisher uses (`channelName`, class prefix before the stem), so in class
 * `test` with prefix `spec_16_` the site gets `site:spec_16_state`, and in every other class (prefix `''`)
 * the bare names. The personal prefix is the personal channel's name without the subject id
 * (`user:spec_16_#` / `user:#`). The site never builds a name itself (AC-2).
 */
import type { SiteChannels } from '@time2fest/contracts';
import { channelName, isChannelPrefix, type ChannelClassRow } from '../realtime/channels';

/** Registry keys of the channels the site uses. */
export const SITE_CHANNEL_KEYS = {
  siteState: 'site:state',
  liveStreams: 'live:streams',
  liveViewers: 'live:viewers',
  personal: 'user',
} as const;

function fixedName(rows: readonly ChannelClassRow[], key: string, prefix: string): string {
  const row = rows.find((r) => r.key === key);
  const name = row === undefined ? undefined : channelName(row, undefined, prefix);
  if (name === undefined) throw new Error(`realtime: ${key} has no channel name`);
  return name;
}

function personalPrefixOf(rows: readonly ChannelClassRow[], prefix: string): string {
  const row = rows.find((r) => r.key === SITE_CHANNEL_KEYS.personal);
  if (row === undefined || row.shape !== 'personal' || !isChannelPrefix(prefix)) {
    throw new Error('realtime: user has no channel prefix');
  }
  const rest = `${prefix}${row.stem}`;
  return row.namespace === null ? rest : `${row.namespace}:${rest}`;
}

/**
 * The site's channel names under `prefix` from the class's channel rows. Throws at wiring time when a row
 * is missing or the prefix is malformed (a process that cannot name its channels must not boot).
 */
export function siteChannelsOf(rows: readonly ChannelClassRow[], prefix: string): SiteChannels {
  return {
    siteState: fixedName(rows, SITE_CHANNEL_KEYS.siteState, prefix),
    liveStreams: fixedName(rows, SITE_CHANNEL_KEYS.liveStreams, prefix),
    liveViewers: fixedName(rows, SITE_CHANNEL_KEYS.liveViewers, prefix),
    personalPrefix: personalPrefixOf(rows, prefix),
  };
}

/**
 * A16-06: the names for a late-wired prefix (`deps.realtime` is wired after the site). They are memoised only once the
 * prefix is known; while `prefix()` is undefined every call computes the bare names again, so an early read never
 * freezes prefix-less names for the process lifetime.
 */
export function lazySiteChannels(rows: readonly ChannelClassRow[], prefix: () => string | undefined): () => SiteChannels {
  let memo: SiteChannels | undefined;
  return () => {
    if (memo !== undefined) return memo;
    const known = prefix();
    if (known === undefined) return siteChannelsOf(rows, '');
    memo = siteChannelsOf(rows, known);
    return memo;
  };
}
