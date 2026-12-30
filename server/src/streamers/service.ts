/**
 * Streamer Pass use cases (SPEC-27), ring 3.
 * - The tier ([С3]): `activatePurchase` / `claim` write the `streamers` row, then make sure the account has a pass (granted
 *   under the same `grant_ref` when it has none). `refund` takes the tier of a grant away; `ensurePass` gives an active
 *   streamer that lost another pass one under the streamer's own ref. Every step is idempotent, in any order of events.
 * - The public directory ([С1], [С2]): one query plus one Redis read, kept a few seconds in process, one load at a time.
 * - The own card, the picture ([С6]), the beat ([С5]), the invitation ([С7], [С8]) and the operator's actions ([С9]).
 * "Now" is the server clock. Codes, links, emails and account ids are never logged (NFR-1).
 */
import { randomBytes, randomInt } from 'node:crypto';
import {
  AVATAR_MAX_BYTES,
  CHANNEL_NAME_MAX,
  STREAMER_BEAT_MS,
  STREAMER_CODE_ALPHABET,
  normalizeChannelUrl,
  normalizeStreamerCode,
  type Money,
  type MyStreamer,
  type MyStreamerPatch,
  type StreamerChannel,
  type StreamerClaimResult,
  type StreamerDirectory,
  type StreamerInvitePublic,
} from '@time2fest/contracts';
import { NICK_MAX, NICK_MIN } from '@time2fest/rules/text';
import type { ApiFailure, ApiSuccess } from '../endpoints/types';
import { cleanGiftText } from '../domain/gifts/text';
import { nickKey } from '../domain/rights/nick';
import { firstOpenSeason, type SeasonCtx } from '../domain/rights/passSeason';
import { AVATAR_MAX_SIDE, imageInfo } from '../domain/streamers/image';
import { inviteStatus, type InviteInput } from '../domain/streamers/invites';
import type { VerdictService } from '../moderation/verdict';
import type { GrantResult, PassHolder, PassSource, RevokeResult } from '../rights/passes';
import type { ProfileService } from '../rights/profiles';
import type { RightsDb, RightsQuery } from '../rights/ports';
import type { StreamersOnline } from './online';
import { streamersStore, type InviteOrigin, type InviteRow, type StreamerRow, type StreamersStore } from './store';

type Result<T> = ApiSuccess<T> | ApiFailure;
const fail = (code: ApiFailure['error']['code'], reason?: string): ApiFailure => ({ ok: false, error: reason === undefined ? { code } : { code, reason } });
const NOT_STREAMER = (): ApiFailure => fail('forbidden', 'not-streamer');
const NOT_FOUND = (): ApiFailure => ({ ok: false, error: { code: 'not_found' } });

/** How long one process answers the directory from memory. */
export const DIRECTORY_TTL_MS = 3_000;
const AVATAR_ID = /^[A-Za-z0-9_-]{16,40}$/;
const CODE_LENGTH = 8;
const CODE_TRIES = 5;

export const newStreamerCode = (): string => Array.from({ length: CODE_LENGTH }, () => STREAMER_CODE_ALPHABET[randomInt(STREAMER_CODE_ALPHABET.length)]!).join('');
export const inviteGrantRef = (inviteId: string): string => `streamer-invite:${inviteId}`;
const INVITE_REF = /^streamer-invite:(.+)$/;
export const avatarPath = (id: string): string => `/api/streamers/avatar/${id}`;

export interface StreamersDeps {
  db(): Promise<RightsDb>;
  now(): number;
  season(): SeasonCtx;
  /** SPEC-19 AC-22 gate of the payments service: the account's verified email or `unauthorized/sign-in-required`. */
  signInGate(input: { subject: string; subjectKind: 'guest' | 'account' }): Promise<Result<string>>;
  /** The Streamer Pass on sale right now (the same conditions as the start), or `null`. */
  sale(): Promise<{ price: Money; priceVersion: number } | null>;
  passes: {
    grantPass(input: { holder: PassHolder; source: PassSource; grantRef: string; issuedAt?: number }): Promise<GrantResult>;
    revokePass(grantRef: string): Promise<RevokeResult>;
  };
  profiles: Pick<ProfileService, 'get' | 'patch'>;
  verdict(): Pick<VerdictService, 'verdict'>;
  newAuthorId(): string;
  online: StreamersOnline;
  /** The project's own account (`T2F_OWNER_USER_ID`). */
  ownerId?: string;
  newId(): string;
  newCode?: () => string;
  store?: StreamersStore;
  log: { info(fields: Record<string, unknown>): void; warn(fields: Record<string, unknown>): void };
}

export type ActivateOutcome = 'activated' | 'already' | 'owned' | 'revoked';
export type OperatorOutcome = 'done' | 'not-found';

export interface ImportedInvite {
  input: InviteInput;
  /** `null` in a dry run for a channel without a code yet. */
  code: string | null;
  created: boolean;
}

export interface InviteLogRow {
  code: string;
  nick: string;
  status: string;
  createdAt: number;
  activatedAt: number | null;
  openedAt: number | null;
  opens: number;
}

export interface StreamersService {
  directory(): Promise<StreamerDirectory>;
  me(accountId: string | null): Promise<MyStreamer | null>;
  patch(accountId: string | null, patch: MyStreamerPatch): Promise<Result<MyStreamer>>;
  putAvatar(accountId: string | null, bytes: Buffer): Promise<Result<MyStreamer>>;
  removeAvatar(accountId: string | null): Promise<Result<MyStreamer>>;
  beat(accountId: string | null): Promise<Result<{ nextBeatMs: number }>>;
  /** The stored picture; a hidden one only for its owner (`shared: false`). `null` - 404. */
  avatar(id: string, viewer: string | null): Promise<{ type: string; bytes: Buffer; shared: boolean } | null>;
  lookup(code: unknown, viewer: string | null): Promise<Result<StreamerInvitePublic>>;
  claim(input: { subject: string; subjectKind: 'guest' | 'account'; code: unknown; country: string }): Promise<Result<StreamerClaimResult>>;

  /** An active streamer; with `exceptRef`, only by another grant. */
  isStreamer(accountId: string, exceptRef?: string): Promise<boolean>;
  activatePurchase(input: { accountId: string; grantRef: string; at: number }): Promise<ActivateOutcome>;
  /** A refunded or disputed order: its tier goes (its pass is revoked by the caller). */
  refund(grantRef: string): Promise<void>;
  /** An active streamer always has a pass ([С3]); a no-op for everybody else. */
  ensurePass(accountId: string): Promise<void>;

  setHidden(nick: string, hidden: boolean): Promise<OperatorOutcome>;
  clearAvatar(nick: string): Promise<OperatorOutcome>;
  revoke(nick: string): Promise<OperatorOutcome>;
  importInvites(rows: readonly InviteInput[], apply: boolean): Promise<ImportedInvite[]>;
  inviteLog(): Promise<InviteLogRow[]>;
  /** The invitation of an approved application, inside the caller's transaction: the channel's own one when it already exists. */
  issueForApplication(q: RightsQuery, input: InviteInput): Promise<InviteRow>;
}

export function createStreamersService(deps: StreamersDeps): StreamersService {
  const store = deps.store ?? streamersStore;
  const newCode = deps.newCode ?? newStreamerCode;
  const openSeason = (): string => firstOpenSeason(deps.now(), deps.season());
  const isActive = (row: StreamerRow | null): row is StreamerRow => row !== null && row.revokedAt === null && row.season >= openSeason();

  let cached: { at: number; value: StreamerDirectory } | undefined;
  let loading: Promise<StreamerDirectory> | undefined;
  /** Grows on every change here: a load that began before the change is not kept. */
  let generation = 0;
  const changed = (): void => {
    generation += 1;
    cached = undefined;
    loading = undefined;
  };

  const wire = (row: StreamerRow): MyStreamer => ({
    source: row.source,
    channel: row.channel,
    avatar: row.avatarId === null ? null : avatarPath(row.avatarId),
    hidden: row.hidden,
  });

  async function load(): Promise<StreamerDirectory> {
    const at = deps.now();
    const db = await deps.db();
    const [rows, online, product] = await Promise.all([store.directory(db, openSeason()), deps.online.online(at), deps.sale()]);
    const missing = rows.filter((r) => r.authorId === null).map((r) => r.accountId);
    const made = await store.ensureAuthorIds(db, missing, deps.newAuthorId, at);
    const streamers = rows.flatMap((r) => {
      const authorId = r.authorId ?? made.get(r.accountId);
      if (authorId === undefined) return [];
      return [
        {
          authorId,
          nick: r.nick,
          flagCode: r.flagCode ?? '',
          ...(r.avatarId !== null ? { avatar: avatarPath(r.avatarId) } : {}),
          ...(r.channel !== null ? { channel: r.channel } : {}),
          ...(deps.ownerId !== undefined && r.accountId === deps.ownerId ? { owner: true as const } : {}),
          online: online.has(r.accountId),
        },
      ];
    });
    return { at, streamers, ...(product !== null ? { product } : {}) };
  }

  async function active(db: RightsQuery, accountId: string | null): Promise<StreamerRow | null> {
    if (accountId === null) return null;
    const row = await store.byAccount(db, accountId);
    return isActive(row) ? row : null;
  }

  async function fresh(db: RightsQuery, accountId: string): Promise<Result<MyStreamer>> {
    changed();
    const row = await active(db, accountId);
    return row === null ? NOT_STREAMER() : { ok: true, value: wire(row) };
  }

  /**
   * The channel name through the nick moderation (AC-6). The nick rules carry the nick length (2-20); a channel name may
   * be 1-40 characters, so outside that range the stricter free-text kind is judged instead - never without a verdict.
   */
  async function nameAllowed(name: string): Promise<boolean> {
    const kind = name.length >= NICK_MIN && name.length <= NICK_MAX ? 'nick' : 'toast';
    return (await deps.verdict().verdict({ kind, text: name })).outcome === 'allow';
  }

  const passSourceOf = (row: Pick<StreamerRow, 'source'>): PassSource => (row.source === 'purchase' ? 'purchase' : 'gift');

  async function grantOwn(row: StreamerRow, at: number): Promise<void> {
    // `pass-owned`: the account keeps the pass it has, only the tier is added.
    await deps.passes.grantPass({ holder: { account: row.accountId }, source: passSourceOf(row), grantRef: row.grantRef, issuedAt: at });
  }

  async function activate(input: { accountId: string; source: StreamerRow['source']; grantRef: string; channel: StreamerChannel | null; at: number }): Promise<ActivateOutcome> {
    const db = await deps.db();
    const done = await store.activate(db, { ...input, season: firstOpenSeason(input.at, deps.season()), openSeason: openSeason() });
    if (done) changed();
    const row = await store.byAccount(db, input.accountId);
    if (row === null) throw new Error('streamers: the row vanished after an activation');
    if (row.grantRef !== input.grantRef) return 'owned';
    if (row.revokedAt !== null) return 'revoked';
    // Also on a repeat: a crash between the row and the pass is healed by the next run.
    await grantOwn(row, input.at);
    return done ? 'activated' : 'already';
  }

  /** [С8]: only into an empty nick, by the profile's own rules. `true` - the profile carries the invitation's nick. */
  async function applyNick(accountId: string, nick: string, country: string): Promise<boolean> {
    try {
      const profile = await deps.profiles.get(accountId, country);
      // The public list has no request of the streamer to detect a flag from: keep the detected one, as the chat shows it.
      if (profile.flagCode === null && profile.detectedFlag !== null) await deps.profiles.patch(accountId, { flagCode: profile.detectedFlag }, country);
      const current = profile.nick;
      if (current !== null && current !== '') return nickKey(current) === nickKey(nick);
      return (await deps.profiles.patch(accountId, { nick }, country)).ok;
    } catch (err) {
      deps.log.warn({ event: 'streamer-invite-nick', result: 'failed', error: err instanceof Error ? err.name : 'error' });
      return false;
    }
  }

  /** The rest of a claim whose code already belongs to `accountId`; safe to repeat. */
  async function finishClaim(db: RightsDb, invite: InviteRow, accountId: string, country: string): Promise<Result<StreamerClaimResult>> {
    const outcome = await activate({ accountId, source: 'invite', grantRef: inviteGrantRef(invite.id), channel: invite.channel, at: deps.now() });
    if (outcome === 'owned') {
      // A purchase won meanwhile: the code stays unused.
      await store.releaseInvite(db, invite.id, accountId);
      return fail('conflict', 'streamer-owned');
    }
    if (outcome === 'revoked') return fail('conflict', 'invite-revoked');
    const nickApplied = await applyNick(accountId, invite.nick, country);
    changed();
    if (outcome === 'activated') deps.log.info({ event: 'metric', metric: 'streamers.claims', result: 'activated' });
    return { ok: true, value: { status: 'activated', nickApplied } };
  }

  async function byNick(nick: string, run: (db: RightsDb, accountId: string) => Promise<void>): Promise<OperatorOutcome> {
    const db = await deps.db();
    const accountId = await store.accountOfNick(db, nick);
    if (accountId === null) return 'not-found';
    await run(db, accountId);
    changed();
    return 'done';
  }

  /** The channel's invitation of this season, or a new one: one code per channel, whoever asks and how many times. */
  async function issue(q: RightsQuery, input: InviteInput, origin: InviteOrigin): Promise<{ row: InviteRow; created: boolean }> {
    const season = openSeason();
    let row = await store.inviteOfChannel(q, season, input.channelUrl);
    for (let i = 0; row === null && i < CODE_TRIES; i += 1) {
      row = await store.insertInvite(q, { ...input, id: deps.newId(), code: newCode(), season, at: deps.now(), origin });
      if (row !== null) return { row, created: true };
      // A parallel import of the same channel, or a code collision (then the next try).
      row = await store.inviteOfChannel(q, season, input.channelUrl);
    }
    if (row === null) throw new Error('streamers: no free invitation code');
    return { row, created: false };
  }

  return {
    async directory() {
      const now = deps.now();
      if (cached !== undefined && now >= cached.at && now - cached.at < DIRECTORY_TTL_MS) return cached.value;
      if (loading === undefined) {
        const born = generation;
        const run = load()
          .then((value) => {
            if (born === generation) cached = { at: value.at, value };
            return value;
          })
          .finally(() => {
            if (loading === run) loading = undefined;
          });
        loading = run;
      }
      return loading;
    },

    async me(accountId) {
      const row = await active(await deps.db(), accountId);
      return row === null ? null : wire(row);
    },

    async patch(accountId, { channel }) {
      const db = await deps.db();
      const row = await active(db, accountId);
      if (row === null || accountId === null) return NOT_STREAMER();
      let next: StreamerChannel | null = null;
      if (channel !== null) {
        const url = normalizeChannelUrl(channel.url);
        if (url === null) return fail('validation', 'channel-url');
        const name = cleanGiftText(channel.name, CHANNEL_NAME_MAX + 1);
        if (name === '' || name.length > CHANNEL_NAME_MAX) return fail('validation', 'channel-name');
        if (name !== row.channel?.name && !(await nameAllowed(name))) return fail('validation', 'channel-name');
        next = { name, url, platform: channel.platform };
      }
      await store.setChannel(db, accountId, next, deps.now());
      return fresh(db, accountId);
    },

    async putAvatar(accountId, bytes) {
      const db = await deps.db();
      if ((await active(db, accountId)) === null || accountId === null) return NOT_STREAMER();
      if (bytes.length > AVATAR_MAX_BYTES) return fail('validation', 'avatar-size');
      const info = imageInfo(bytes);
      if (info === null) return fail('validation', 'avatar-type');
      if (info.width > AVATAR_MAX_SIDE || info.height > AVATAR_MAX_SIDE) return fail('validation', 'avatar-size');
      await store.putAvatar(db, { accountId, id: randomBytes(16).toString('base64url'), type: info.type, width: info.width, height: info.height, bytes, at: deps.now() });
      return fresh(db, accountId);
    },

    async removeAvatar(accountId) {
      const db = await deps.db();
      if ((await active(db, accountId)) === null || accountId === null) return NOT_STREAMER();
      await store.removeAvatar(db, accountId);
      return fresh(db, accountId);
    },

    async beat(accountId) {
      if ((await active(await deps.db(), accountId)) === null || accountId === null) return NOT_STREAMER();
      await deps.online.beat(accountId, deps.now());
      return { ok: true, value: { nextBeatMs: STREAMER_BEAT_MS } };
    },

    async avatar(id, viewer) {
      if (!AVATAR_ID.test(id)) return null;
      const row = await store.avatarById(await deps.db(), id, openSeason());
      if (row === null || (!row.visible && row.accountId !== viewer)) return null;
      return { type: row.type, bytes: row.bytes, shared: row.visible };
    },

    async lookup(raw, viewer) {
      const code = normalizeStreamerCode(raw);
      if (code === null) return NOT_FOUND();
      const db = await deps.db();
      const invite = await store.inviteByCode(db, code);
      if (invite === null) return NOT_FOUND();
      // The opens counter is for the owner's statistics only: its failure never keeps the invitation from opening.
      await store.markInviteOpened(db, invite.id, deps.now()).catch(() => undefined);
      return {
        ok: true,
        value: {
          status: inviteStatus(invite, openSeason()),
          nick: invite.nick,
          ...(invite.channel !== null ? { channelName: invite.channel.name } : {}),
          mine: viewer !== null && invite.usedBy === viewer,
          ...(invite.origin === 'application' ? { origin: 'application' as const } : {}),
        },
      };
    },

    async claim({ subject, subjectKind, code: raw, country }) {
      const gate = await deps.signInGate({ subject, subjectKind });
      if (!gate.ok) return gate;
      const code = normalizeStreamerCode(raw);
      if (code === null) return NOT_FOUND();
      const db = await deps.db();
      const invite = await store.inviteByCode(db, code);
      if (invite === null) return NOT_FOUND();
      if (invite.revokedAt !== null) return fail('conflict', 'invite-revoked');
      const mine = invite.usedAt !== null && invite.usedBy === subject;
      if (invite.usedAt !== null && !mine) return fail('conflict', 'invite-used');
      if (invite.season < openSeason()) return fail('conflict', 'invite-expired');
      if (mine) return finishClaim(db, invite, subject, country);
      if ((await active(db, subject)) !== null) return fail('conflict', 'streamer-owned');
      const claimed = await store.claimInvite(db, invite.id, subject, deps.now());
      if (claimed !== null) return finishClaim(db, claimed, subject, country);
      // Somebody was first: the same account in another tab, another account, or the operator.
      const now = await store.inviteByCode(db, code);
      if (now !== null && now.revokedAt === null && now.usedBy === subject) return finishClaim(db, now, subject, country);
      return fail('conflict', now !== null && now.revokedAt !== null ? 'invite-revoked' : 'invite-used');
    },

    async isStreamer(accountId, exceptRef) {
      const row = await active(await deps.db(), accountId);
      return row !== null && row.grantRef !== exceptRef;
    },

    activatePurchase: ({ accountId, grantRef, at }) => activate({ accountId, source: 'purchase', grantRef, channel: null, at }),

    async refund(grantRef) {
      if ((await store.deactivate(await deps.db(), grantRef, deps.now())) !== null) changed();
    },

    async ensurePass(accountId) {
      const row = await active(await deps.db(), accountId);
      if (row !== null) await grantOwn(row, deps.now());
    },

    setHidden: (nick, hidden) => byNick(nick, (db, accountId) => store.setHidden(db, accountId, hidden, deps.now())),

    clearAvatar: (nick) => byNick(nick, async (db, accountId) => void (await store.removeAvatar(db, accountId))),

    revoke: (nick) =>
      byNick(nick, async (db, accountId) => {
        const row = await store.byAccount(db, accountId);
        if (row === null) return;
        const inviteId = INVITE_REF.exec(row.grantRef)?.[1];
        // The invitation first: the same account must not claim the tier back.
        if (inviteId !== undefined) await store.revokeInvite(db, inviteId, deps.now());
        await store.deactivate(db, row.grantRef, deps.now());
        // A paid pass is not taken without a refund (a refund in Creem takes it); an invitation's pass goes.
        if (inviteId !== undefined) await deps.passes.revokePass(row.grantRef);
      }),

    async importInvites(rows, apply) {
      const db = await deps.db();
      const season = openSeason();
      const out: ImportedInvite[] = [];
      for (const input of rows) {
        if (apply) {
          const { row, created } = await issue(db, input, 'gift');
          out.push({ input, code: row.code, created });
        } else {
          const row = await store.inviteOfChannel(db, season, input.channelUrl);
          out.push({ input, code: row?.code ?? null, created: row === null });
        }
      }
      return out;
    },

    issueForApplication: async (q, input) => (await issue(q, input, 'application')).row,

    async inviteLog() {
      const season = openSeason();
      return (await store.invites(await deps.db())).map((i) => ({ code: i.code, nick: i.nick, status: inviteStatus(i, season), createdAt: i.createdAt, activatedAt: i.usedAt, openedAt: i.openedAt, opens: i.opens }));
    },
  };
}
