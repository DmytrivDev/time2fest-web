/**
 * Адаптер `sim` домену «Стрімери» (SPEC-27): кілька демо-стрімерів із сценарію чату, ціна паса для стрімера, свій запис і
 * запрошення - усе в сховищі пристрою, щоб можливість було видно без сервера.
 * Демо-запрошення: `STREAMER` (готове), `USEDCASE` (ним скористався інший), `REVXKEDX` (скасоване), `EXPREDXX` (прострочене).
 */
import { normalizeEmail } from '@/lib/auth/email';
import { safeGet, safeRemove, safeSet } from '@/lib/storage/safe';
import { useAuthStore } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import {
  AVATAR_MAX_BYTES,
  AVATAR_TYPES,
  CHANNEL_NAME_MAX,
  checkApply,
  normalizeChannelUrl,
  STREAMER_BEAT_MS,
  type MyStreamer,
  type StreamerInvitePublic,
  type StreamerPublic,
  type StreamersService,
} from '../contracts/streamers';
import { fail, ok } from '../result';

export const SIM_STREAMERS_STORAGE_KEY = 't2f:sim-streamers:v1';
/** Ціна імітації: у чинному сайті ціна лише з довідника сервера. */
export const SIM_STREAMER_PRICE_CENTS = 1900;
export const SIM_STREAMER_PRICE_VERSION = 1;
export const SIM_INVITE_READY = 'STREAMER';

interface SimState {
  /** Пошта акаунта → запис стрімера. */
  mine: Record<string, MyStreamer>;
  /** Код запрошення → пошта того, хто ним скористався. */
  used: Record<string, string>;
}

let productOn = true;
/** Тести: паса для стрімера немає в продажу. */
export function setSimStreamerProduct(on: boolean): void {
  productOn = on;
}

function read(): SimState {
  try {
    const raw = JSON.parse(safeGet('local', SIM_STREAMERS_STORAGE_KEY) ?? '{}') as Partial<SimState>;
    return { mine: raw.mine ?? {}, used: raw.used ?? {} };
  } catch {
    return { mine: {}, used: {} };
  }
}
const write = (s: SimState) => safeSet('local', SIM_STREAMERS_STORAGE_KEY, JSON.stringify(s));
export function resetSimStreamers(): void {
  safeRemove('local', SIM_STREAMERS_STORAGE_KEY);
  productOn = true;
}

const myEmail = (): string | null => {
  const user = useAuthStore.getState().user;
  return user ? normalizeEmail(user.email) : null;
};
/** Чи є пас для стрімера в акаунта (сервер: рядок `streamers`). */
export const simIsStreamer = (email: string): boolean => read().mine[normalizeEmail(email)] !== undefined;
/** «Вебхук» чи запрошення: акаунт стає стрімером. */
export function grantSimStreamer(email: string, source: MyStreamer['source'], channel: MyStreamer['channel'] = null): void {
  const s = read();
  const key = normalizeEmail(email);
  s.mine[key] ??= { source, channel, avatar: null, hidden: false };
  write(s);
}

/** Намальована картинка демо-стрімера (без чужих фото). */
const face = (bg: string, ink: string, shape: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${bg}"/><g fill="${ink}">${shape}</g></svg>`)}`;

const DEMO: readonly StreamerPublic[] = [
  {
    authorId: 'u_karim',
    nick: 'Karim',
    flagCode: 'EG',
    avatar: face('#3b2a7a', '#fce286', '<circle cx="32" cy="25" r="12"/><path d="M10 64c2-15 11-23 22-23s20 8 22 23z"/>'),
    channel: { name: 'Karim Live', url: 'https://www.twitch.tv/karimlive', platform: 'twitch' },
    online: true,
  },
  {
    authorId: 'u_hiro',
    nick: 'Hiro',
    flagCode: 'JP',
    avatar: face('#0f4c5c', '#ffffff', '<path d="M32 10l6 15 16 1-12 10 4 16-14-9-14 9 4-16L10 26l16-1z"/>'),
    channel: { name: 'Hiro Tokyo Nights', url: 'https://www.youtube.com/@hirotokyonights', platform: 'youtube' },
    online: true,
  },
  { authorId: 'u_ana', nick: 'Ana Clara', flagCode: 'BR', channel: { name: 'Ana joga e conversa até o sol nascer', url: 'https://anaclara.example.com/live', platform: 'other' }, online: true },
  { authorId: 'u_jess', nick: 'Jess', flagCode: 'AU', avatar: face('#7a1f3d', '#ffd1dc', '<path d="M32 54S8 40 8 24a12 12 0 0124-4 12 12 0 0124 4c0 16-24 30-24 30z"/>'), online: true },
  { authorId: 'u_pierre', nick: 'Pierre', flagCode: 'FR', channel: { name: 'Pierre en direct', url: 'https://www.twitch.tv/pierreendirect', platform: 'twitch' }, online: false },
];

const INVITES: Record<string, Omit<StreamerInvitePublic, 'mine'>> = {
  [SIM_INVITE_READY]: { status: 'ready', nick: 'NovaPlays', channelName: 'Nova Plays' },
  APPRQVED: { status: 'ready', nick: 'NovaPlays', channelName: 'Nova Plays', origin: 'application' },
  USEDCASE: { status: 'used', nick: 'NovaPlays', channelName: 'Nova Plays' },
  REVXKEDX: { status: 'revoked', nick: 'NovaPlays', channelName: 'Nova Plays' },
  EXPREDXX: { status: 'expired', nick: 'NovaPlays', channelName: 'Nova Plays' },
};

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read'));
    r.readAsDataURL(blob);
  });

export function createSimStreamers(): StreamersService {
  const patchMine = (patch: Partial<MyStreamer>) => {
    const email = myEmail();
    if (!email) return fail('unauthorized', { reason: 'sign-in-required' });
    const s = read();
    const cur = s.mine[email];
    if (!cur) return fail('forbidden', { reason: 'not-streamer' });
    s.mine[email] = { ...cur, ...patch };
    write(s);
    return ok(s.mine[email]);
  };

  return {
    async directory() {
      const email = myEmail();
      const mine = email ? read().mine[email] : undefined;
      const g = useGuestStore.getState();
      const own: StreamerPublic[] =
        mine && !mine.hidden && g.nick
          ? [{ authorId: g.id, nick: g.nick, flagCode: g.flagCode ?? 'earth', ...(mine.avatar ? { avatar: mine.avatar } : {}), ...(mine.channel ? { channel: mine.channel } : {}), online: true }]
          : [];
      return ok({
        at: Date.now(),
        streamers: [...own, ...DEMO],
        ...(productOn ? { product: { price: { amount: SIM_STREAMER_PRICE_CENTS, currency: 'USD' as const }, priceVersion: SIM_STREAMER_PRICE_VERSION } } : {}),
      });
    },
    async me() {
      const email = myEmail();
      return ok(email ? (read().mine[email] ?? null) : null);
    },
    async update({ channel }) {
      if (channel === null) return patchMine({ channel: null });
      const name = channel.name.trim();
      if (!name || [...name].length > CHANNEL_NAME_MAX) return fail('validation', { reason: 'channel-name' });
      const url = normalizeChannelUrl(channel.url);
      return url ? patchMine({ channel: { name, url, platform: channel.platform } }) : fail('validation', { reason: 'channel-url' });
    },
    async putAvatar(image) {
      if (!(AVATAR_TYPES as readonly string[]).includes(image.type)) return fail('validation', { reason: 'avatar-type' });
      if (image.size > AVATAR_MAX_BYTES) return fail('validation', { reason: 'avatar-size' });
      return patchMine({ avatar: await toDataUrl(image) });
    },
    removeAvatar: async () => patchMine({ avatar: null }),
    async beat() {
      const email = myEmail();
      return email && read().mine[email] ? ok({ nextBeatMs: STREAMER_BEAT_MS }) : fail('forbidden', { reason: 'not-streamer' });
    },
    async inviteLookup(code) {
      const invite = INVITES[code];
      if (!invite) return fail('not_found');
      const by = read().used[code];
      return ok({ ...invite, ...(by ? { status: 'used' as const } : {}), mine: by !== undefined && by === myEmail() });
    },
    async inviteClaim(code) {
      const email = myEmail();
      if (!email) return fail('unauthorized', { reason: 'sign-in-required' });
      const invite = INVITES[code];
      if (!invite) return fail('not_found');
      const s = read();
      const by = s.used[code];
      if (by === email) return ok({ status: 'activated' as const, nickApplied: true });
      if (by || invite.status === 'used') return fail('conflict', { reason: 'invite-used' });
      if (invite.status !== 'ready') return fail('conflict', { reason: `invite-${invite.status}` });
      if (s.mine[email]) return fail('conflict', { reason: 'streamer-owned' });
      s.used[code] = email;
      write(s);
      grantSimStreamer(email, 'invite');
      const auth = useAuthStore.getState();
      auth.grantPass(email, Date.now());
      const g = useGuestStore.getState();
      const nickApplied = !g.nick;
      if (nickApplied) useGuestStore.setState({ nick: invite.nick });
      return ok({ status: 'activated' as const, nickApplied });
    },
    // Імітація заявку не зберігає: демо не має де її показати власнику.
    async apply(input) {
      const checked = checkApply(input);
      return checked.ok ? ok({ status: 'received' as const }) : fail('validation', { reason: Object.keys(checked.errors)[0] });
    },
  };
}
