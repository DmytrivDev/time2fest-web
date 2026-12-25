/**
 * `GET|POST /api/webhooks/youtube` (SPEC-21b): the hub's check of a subscription and its notifications. No session, no
 * cookie. GET echoes the challenge only for a channel we watch. POST: the signature over the exact bytes, then only a
 * title about the New Year (or the right camera of a webcam channel) of a watched channel is taken. With ~5 000 channels
 * several notifications come every second and almost none is about the New Year, so the title is tested before any read of
 * the database. A taken video is stored unchecked: the next pass of the watch (within a minute) checks up to fifty in one
 * call. A refused or useless notification still answers 204: the hub would only repeat it. In the mode «стоп» nothing is taken.
 */
import { channelOfTopic, parsePush, pushSecretOf, verifyPush, YOUTUBE_PUSH_PATH } from '../adapters/youtubePush';
import { isNewYearTitle, webcamTitleFits, WEBCAM_KIND } from '../domain/live/autopilot';
import { addUnchecked, type SourcesDeps } from '../live/sources';
import type { StoredStreamChannel } from '../live/ports';
import { failure } from './pipeline';
import type { Ctx, Outcome, RouteRow } from './types';

const CHALLENGE = /^[\w.~-]{1,256}$/;
const nothing = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

async function watched(deps: SourcesDeps, channelId: string): Promise<StoredStreamChannel | undefined> {
  const [c] = await deps.streams.channels({ channelIds: [channelId] });
  return c && c.state === 'watched' && !c.blacklisted ? c : undefined;
}

/** The years a title may name now: the New Year nearest to today (no read of the events). */
const yearsNear = (now: number): number[] => {
  const d = new Date(now);
  const last = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return [last, last + 1];
};

const WEBCAMS_KEPT_MS = 10 * 60_000;
/** The webcam channels (a few dozen): their titles say nothing of the New Year. Kept a while per clock (one per process). */
const webcams = new WeakMap<object, { at: number; ids: Set<string> }>();
async function isWebcamChannel(deps: SourcesDeps, channelId: string): Promise<boolean> {
  const now = deps.clock.now();
  let kept = webcams.get(deps.clock);
  if (!kept || now < kept.at || now - kept.at >= WEBCAMS_KEPT_MS) {
    kept = { at: now, ids: new Set((await deps.streams.channels({ kind: WEBCAM_KIND, state: 'watched' })).map((c) => c.channelId)) };
    webcams.set(deps.clock, kept);
  }
  return kept.ids.has(channelId);
}

/** What the notification led to (a code for the log). */
export async function takePush(deps: SourcesDeps, xml: string): Promise<'added' | 'known' | 'other' | 'off'> {
  const push = parsePush(xml);
  if (!push) return 'other';
  const newYear = isNewYearTitle(push.title, yearsNear(deps.clock.now()));
  if (!newYear && !(await isWebcamChannel(deps, push.channelId))) return 'other';
  const channel = await watched(deps, push.channelId);
  if (!channel || !(channel.kind === WEBCAM_KIND ? webcamTitleFits(push.title, channel.titleMatch ?? null) : newYear)) return 'other';
  if ((await deps.streams.mode()) === 'off') return 'off';
  if ((await deps.streams.candidates({ videoIds: [push.videoId] })).length > 0) return 'known';
  await addUnchecked(deps, push.videoId, push.channelId);
  return 'added';
}

/** Lazily, as in `registries/revertHandlers.ts`: the composition root imports the route table. */
const sourcesOf = async (ctx: Ctx): Promise<SourcesDeps> => (await import('../container')).sourcesDepsOf(ctx.deps);

const common = {
  path: YOUTUBE_PUSH_PATH,
  needs: ['db'] as const,
  noDeviceCookie: true as const,
  sameOriginExempt: true as const,
  rateLimit: 'youtube-push',
};

export const youtubePushRoutes: readonly RouteRow[] = [
  {
    ...common,
    key: 'youtube-push',
    method: 'POST',
    rawBody: true,
    maxBodyBytes: 65_536,
    async handler(ctx: Ctx): Promise<Outcome> {
      const raw = ctx.rawBody ?? Buffer.alloc(0);
      const secret = pushSecretOf(ctx.env.vars);
      if (secret === undefined || !verifyPush(raw, ctx.req.headers.get('x-hub-signature'), secret)) {
        ctx.log.info({ event: 'metric', metric: 'live.push', result: 'bad-signature' });
        return nothing();
      }
      ctx.log.info({ event: 'metric', metric: 'live.push', result: await takePush(await sourcesOf(ctx), raw.toString('utf8')) });
      return nothing();
    },
  },
  {
    ...common,
    key: 'youtube-push-check',
    method: 'GET',
    async handler(ctx: Ctx): Promise<Outcome> {
      const q = ctx.url.searchParams;
      const channelId = channelOfTopic(q.get('hub.topic'));
      const challenge = q.get('hub.challenge') ?? '';
      if (q.get('hub.mode') !== 'subscribe' || !channelId || !CHALLENGE.test(challenge) || !(await watched(await sourcesOf(ctx), channelId))) return failure('not_found');
      return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
    },
  },
];
