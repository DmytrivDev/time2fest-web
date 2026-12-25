/**
 * Which YouTube source a process gets (SPEC-12 AC-39, SPEC-22b): one decision for every YouTube consumer — the live
 * poller, the SPEC-21a sources watch (candidates, playlists, channels) and the search agent all read the same
 * `LiveWiring.statuses` built from this.
 *
 * - `test`: always the fake (AC-39); a source only with `T2F_YOUTUBE_BASE_URL`, no key.
 * - `rehearsal`: the real API when `T2F_YOUTUBE_API_KEY` is set there (SPEC-21b: the search is tried on the test site before
 *   the night), within `rehearsalDailyUnits` / `rehearsalDailySearches` and never on the blackout days; else the fake.
 * - `production`: the real YouTube Data API with `T2F_YOUTUBE_API_KEY`; `T2F_YOUTUBE_BASE_URL` stays optional
 *   (default `https://www.googleapis.com`). Without the key: no source, so no poller and no watch, and one startup
 *   line with a code only (`youtube_key_missing`) — never the key or the URL.
 */
import type { EnvClass } from '../platform/env';
import { createYoutubeDataSource, DEFAULT_YOUTUBE_BASE_URL, type YoutubeSource } from './youtubeData';
import { createYoutubeFakeSource } from './youtubeFake';

export type YoutubeAdapter = 'fake' | 'real';

export function youtubeAdapterFor(cls: EnvClass, vars: Readonly<Record<string, unknown>>): YoutubeAdapter {
  if (cls === 'rehearsal') return text(vars.T2F_YOUTUBE_API_KEY) !== undefined ? 'real' : 'fake';
  return cls === 'production' ? 'real' : 'fake';
}

export interface YoutubeWiring {
  adapter: YoutubeAdapter;
  source?: YoutubeSource;
  /** Set when the class wants a source but cannot have one; the caller logs it once at startup. */
  missing?: 'youtube_key_missing';
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

export function youtubeWiringFor(cls: EnvClass, vars: Readonly<Record<string, unknown>>): YoutubeWiring {
  const adapter = youtubeAdapterFor(cls, vars);
  const base = text(vars.T2F_YOUTUBE_BASE_URL);
  if (adapter === 'fake') return base !== undefined ? { adapter, source: createYoutubeFakeSource(base) } : { adapter };
  const apiKey = text(vars.T2F_YOUTUBE_API_KEY);
  if (apiKey === undefined) return { adapter, missing: 'youtube_key_missing' };
  return { adapter, source: createYoutubeDataSource({ baseUrl: base ?? DEFAULT_YOUTUBE_BASE_URL, apiKey }) };
}
