/**
 * Адаптер `sim` домену «Профіль» (`docs/backend/frontend-seam.md`, E3): делегує сторам гостя (`nick`, прапор, графік) і
 * кабінету (`stores/account`). Поведінка — та сама, що була в компонентах (кабінет, крок «Як тебе показувати»).
 */
import { fail, ok } from '../result';
import type { Profile, ProfileService, ProfileSettings } from '../contracts/profile';
import { ACCOUNT_EXPORT_FORMAT, SPECIAL_FLAG_CODES } from '@time2fest/contracts';
import { validateNick } from '@time2fest/rules/text';
import { CHAT_SCRIPT } from '@/lib/chat-sim/script';
import { scheduleToggleResult, validateScheduleIds } from '@/lib/schedule/countryZone';
import { codeInfoOf, sendFailure, verifyFailure } from './auth';
import { GOOGLE_DELAY_MS, isEmail, normalizeEmail } from '@/lib/auth/sim';
import { DEFAULT_ACCOUNT, useAccountStore } from '@/stores/account';
import { accountHasPass, passPlace, useAuthStore, type AuthCode } from '@/stores/auth';
import { useGuestStore } from '@/stores/guest';
import { useTestControls } from '@/stores/testControls';
import { isScheduleShareId, SURVEY_GROUPS } from '@time2fest/contracts';
import { loadShares, saveShares, simShareId } from './scheduleShare';

/** Ключі налаштувань, що живуть у сховищі акаунта (поле шва без сховища сюди не потрапляє). */
type SettingKey = keyof typeof DEFAULT_ACCOUNT & keyof ProfileSettings;
const SETTING_KEYS = Object.keys(DEFAULT_ACCOUNT).filter((k) => k !== 'googleLinked') as SettingKey[];

/** Зміна пошти, що чекає коду: той самий об’єкт, поки код у «сервері» не змінився. */
let pendingCache: { code: AuthCode | null; out: Profile['pendingEmail'] } = { code: null, out: null };
function pendingEmailNow(): Profile['pendingEmail'] {
  const c = useAuthStore.getState().code;
  if (pendingCache.code !== c) {
    const info = c?.purpose === 'email-change' ? codeInfoOf(c) : null;
    pendingCache = { code: c, out: info ? { email: info.email, sentAt: info.sentAt, resendAt: info.resendAt, expiresAt: info.expiresAt, attemptsLeft: info.attemptsLeft } : null };
  }
  return pendingCache.out;
}

function profileNow(): Profile {
  const g = useGuestStore.getState();
  const a = useAccountStore.getState();
  const settings = Object.fromEntries(SETTING_KEYS.map((k) => [k, a[k]])) as unknown as ProfileSettings;
  return {
    nick: g.nick ?? null,
    flagCode: g.flagCode ?? null,
    detectedFlag: g.detectedFlag ?? null,
    settings,
    schedule: g.schedule,
    googleLinked: a.googleLinked,
    pendingEmail: pendingEmailNow(),
  };
}

/** Той самий об’єкт, поки поля профілю не змінились (стор гостя змінюється часто — чат, пропозиції — профіль ні). */
let cached: Profile | null = null;
function profileCached(): Profile {
  const next = profileNow();
  const same =
    cached &&
    cached.nick === next.nick &&
    cached.flagCode === next.flagCode &&
    cached.detectedFlag === next.detectedFlag &&
    cached.schedule === next.schedule &&
    cached.googleLinked === next.googleLinked &&
    cached.pendingEmail === next.pendingEmail &&
    SETTING_KEYS.every((k) => cached!.settings[k] === next.settings[k]);
  if (!same) cached = next;
  return cached!;
}

const FLAG_OK = (c: string): boolean => /^[A-Z]{2}$/.test(c) || (SPECIAL_FLAG_CODES as readonly string[]).includes(c);

/** Графік — лише з пасом (як сервер: `forbidden`). */
const hasPass = (): boolean => passPlace(useAuthStore.getState()) !== null;

/** Власник посилань на графік: акаунт за поштою, без входу — гість цього браузера. */
const shareOwner = (): string => useAuthStore.getState().user?.email ?? 'guest';

export function createSimProfile(): ProfileService {
  return {
    async get() {
      return ok(profileCached());
    },
    peek: () => profileCached(),
    subscribe(onChange) {
      let last = profileCached();
      const emit = () => {
        const p = profileCached();
        if (p !== last) {
          last = p;
          onChange(p);
        }
      };
      const offGuest = useGuestStore.subscribe(emit);
      const offAccount = useAccountStore.subscribe(emit);
      const offAuth = useAuthStore.subscribe(emit);
      return () => {
        offGuest();
        offAccount();
        offAuth();
      };
    },
    async update(patch) {
      const g = useGuestStore.getState();
      // Відмови як на сервері, до будь-якої зміни.
      if (patch.nick !== undefined) {
        const own = g.nick?.trim().toLowerCase();
        const taken = CHAT_SCRIPT.authors.map((a) => a.nick).filter((n) => n.toLowerCase() !== own);
        const issue = validateNick(patch.nick, taken);
        if (issue) return fail('validation', { reason: issue });
      }
      if (patch.flagCode !== undefined && !FLAG_OK(patch.flagCode)) return fail('validation', { reason: 'invalid-input' });
      if (Object.keys(patch.settings ?? {}).some((k) => !(SETTING_KEYS as readonly string[]).includes(k) && k !== 'reminderEmails')) {
        return fail('validation', { reason: 'invalid-input' });
      }
      if (patch.detectedFlag) g.setDetectedFlag(patch.detectedFlag);
      if (patch.nick !== undefined) g.setNick(patch.nick, patch.flagCode);
      else if (patch.flagCode) g.setFlag(patch.flagCode);
      const acc = useAccountStore.getState();
      for (const [k, v] of Object.entries(patch.settings ?? {})) acc.set(k as SettingKey, v as never);
      return ok(profileNow());
    },
    async setSchedule(eventIds) {
      if (!hasPass()) return fail('forbidden');
      if (!validateScheduleIds(eventIds)) return fail('validation', { reason: 'invalid-input' });
      useGuestStore.getState().setSchedule([...eventIds]);
      return ok(useGuestStore.getState().schedule);
    },
    async toggleSchedule(eventId) {
      if (!hasPass()) return fail('forbidden');
      if (!validateScheduleIds([eventId])) return fail('validation', { reason: 'invalid-input' });
      if (scheduleToggleResult(useGuestStore.getState().schedule, eventId) === 'full') return fail('conflict', { reason: 'schedule-full' });
      useGuestStore.getState().toggleSchedule(eventId);
      return ok(useGuestStore.getState().schedule);
    },
    async replaceSchedule(outIso, eventId) {
      if (!hasPass()) return fail('forbidden');
      if (!validateScheduleIds([eventId])) return fail('validation', { reason: 'invalid-input' });
      useGuestStore.getState().replaceSchedule(outIso, eventId);
      return ok(useGuestStore.getState().schedule);
    },
    async changeEmail(raw) {
      if (useTestControls.getState().authUnavailable) return fail('unavailable');
      const email = normalizeEmail(raw);
      const auth = useAuthStore.getState();
      if (!auth.user) return fail('unauthorized');
      if (!isEmail(email)) return fail('validation', { reason: 'email' });
      if (email === auth.user.email) return fail('validation', { reason: 'same-email' });
      if (auth.accounts.includes(email)) return fail('conflict', { reason: 'taken' });
      const now = Date.now();
      const res = auth.requestCode(email, 'signin', 'email-change', now);
      if (!res.ok) return sendFailure(res, now);
      return ok(profileNow());
    },
    async confirmEmailChange(code) {
      if (useTestControls.getState().authUnavailable) return fail('unavailable');
      const pending = useAuthStore.getState().code;
      if (!pending || pending.purpose !== 'email-change') return fail('conflict', { reason: 'expired' });
      const res = useAuthStore.getState().checkCode(pending.email, code, 'email-change', Date.now());
      if (!res.ok) return verifyFailure(res);
      useAuthStore.getState().changeEmail(res.email);
      return ok(profileNow());
    },
    async cancelEmailChange() {
      if (useAuthStore.getState().code?.purpose === 'email-change') useAuthStore.setState({ code: null });
      return ok(profileNow());
    },
    linkGoogle() {
      // Імітований перехід до Google (як раніше в кабінеті).
      return new Promise((resolve) =>
        setTimeout(() => {
          useAccountStore.getState().set('googleLinked', true);
          resolve(ok(profileNow()));
        }, GOOGLE_DELAY_MS),
      );
    },
    async unlinkGoogle() {
      // Як сервер (AC-48): Google — єдиний спосіб входу, коли пошта акаунта не підтверджена.
      const user = useAuthStore.getState().user;
      if (user?.emailUnverified === true && (useAccountStore.getState().googleLinked || user.via === 'google')) return fail('conflict', { reason: 'last-method' });
      useAccountStore.getState().set('googleLinked', false);
      return ok(profileNow());
    },
    async exportData() {
      // Форма файлу — як у сервера (`AccountExport`, `GET /api/me/export`); у `sim` — дані цього браузера.
      const guest = useGuestStore.getState();
      const user = useAuthStore.getState().user;
      if (!user) return fail('unauthorized');
      return ok({
        format: ACCOUNT_EXPORT_FORMAT,
        exportedAt: new Date().toISOString(),
        data: {
          auth: { email: user.email, methods: [user.via] },
          profile: {
            nick: guest.nick,
            flagCode: guest.flagCode,
            schedule: guest.schedule,
            // Як сервер: посилання на графік — у розділі профілю.
            scheduleShares: loadShares()
              .filter((x) => x.owner === user.email)
              .map((x) => ({
                id: x.id,
                showNick: x.showNick,
                createdAt: new Date(x.createdAt).toISOString(),
                disabledAt: x.disabledAt === null ? null : new Date(x.disabledAt).toISOString(),
                opens: x.opens,
              })),
          },
          stamps: guest.stamps,
          passes: accountHasPass(useAuthStore.getState()) ? [{ place: 'device' }] : [],
          settings: Object.fromEntries(Object.entries(useAccountStore.getState()).filter(([, v]) => typeof v !== 'function')),
        },
        kept: [],
      });
    },
    async shareSchedule(showNick) {
      if (!hasPass()) return fail('forbidden');
      const owner = shareOwner();
      const list = loadShares();
      const cur = list.find((x) => x.owner === owner && x.disabledAt === null);
      if (cur) {
        cur.showNick = showNick;
        saveShares(list);
        return ok({ id: cur.id, showNick });
      }
      const id = simShareId();
      saveShares([...list, { id, owner, showNick, createdAt: Date.now(), disabledAt: null, opens: 0 }]);
      return ok({ id, showNick });
    },
    async unshareSchedule() {
      const owner = shareOwner();
      const list = loadShares();
      const cur = list.find((x) => x.owner === owner && x.disabledAt === null);
      if (cur) {
        cur.disabledAt = Date.now();
        saveShares(list);
      }
      return ok(undefined);
    },
    async sharedSchedule(id) {
      if (!isScheduleShareId(id)) return fail('not_found');
      const list = loadShares();
      const row = list.find((x) => x.id === id);
      if (!row) return fail('not_found');
      if (row.disabledAt !== null) return fail('not_found', { reason: 'gone' });
      row.opens += 1;
      saveShares(list);
      // У демо «сервер» — цей браузер: графік, нік і прапор — поточні з його сховища.
      const g = useGuestStore.getState();
      return ok({
        nick: row.showNick ? (g.nick ?? null) : null,
        flagCode: row.showNick ? (g.flagCode ?? null) : null,
        schedule: [...g.schedule],
      });
    },
    // Демо без сервера: групу називає початок токена (`pass…`, `quiet…`), відповіді нікуди не йдуть.
    openSurvey: async (token) => ok({ group: SURVEY_GROUPS.find((g) => token.startsWith(g)) ?? 'active', answered: false }),
    sendSurvey: async () => ok(undefined),
    async deleteAccount() {
      // Як сервер: без входу → `unauthorized`.
      if (!useAuthStore.getState().user) return fail('unauthorized');
      const email = useAuthStore.getState().user?.email ?? '';
      // Посилання на графік ідуть разом з акаунтом (і гостьові цього браузера — гість теж стирається).
      saveShares(loadShares().filter((x) => x.owner !== email && x.owner !== 'guest'));
      useAuthStore.setState((a) => ({
        user: null,
        accounts: a.accounts.filter((x) => x !== email),
        passes: Object.fromEntries(Object.entries(a.passes).filter(([k]) => k !== email)),
      }));
      useGuestStore.getState().resetGuest();
      useAccountStore.getState().reset();
      return ok(undefined);
    },
  };
}
