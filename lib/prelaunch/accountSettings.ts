'use client';

/**
 * Налаштування кабінету (`/account/` → «Налаштування») на передстартовому сайті: формат часу 12/24 год і «Країна й часовий
 * пояс». Пристрій пам’ятає вибір у сторі кабінету (`stores/account`, localStorage) — тож він діє на кожній сторінці й після
 * перезавантаження ще до відповіді сервера; для того, хто увійшов, головне — `settings` профілю на сервері
 * (`/api/me/profile`): щойно профіль прийшов чи змінився, стор пристрою бере його значення (інший пристрій, інша вкладка).
 *
 * Чому так (передстарт 1.2, далі — усі налаштування): кабінет показує стор пристрою, а `http` адаптер профілю пише лише на
 * сервер і стор не чіпає (`sim` чіпає — тому в демо цього не було видно). Тож запис — спершу на пристрій, потім на сервер;
 * відмова сервера — назад (`saveDeviceSettings`), а профіль сервера копіюється на пристрій (`useDeviceSettings`).
 */
import { useEffect } from 'react';
import type { ProfileSettings } from '@/lib/api/contracts/profile';
import { profileActions, useProfile, useSession } from '@/lib/api/hooks/auth';
import type { ApiResult } from '@/lib/api/result';
import type { Dataset, Zone } from '@/lib/data/types';
import { utcLabel, type ViewerZoneChoice } from '@/lib/i18n/time';
import { DEFAULT_ACCOUNT, useAccountStore, type AccountSettings } from '@/stores/account';

/** Налаштування профілю, які живуть і на сервері, і на пристрої (`googleLinked` — не налаштування, його не чіпаємо). */
export const DEVICE_SETTING_KEYS = [
  'hour12',
  'homeCountry',
  'homeZoneId',
  'showPassport',
  'showPath',
  'passportHints',
  'quietDefault',
] as const satisfies readonly (keyof AccountSettings & keyof ProfileSettings)[];
export type DeviceSettingKey = (typeof DEVICE_SETTING_KEYS)[number];
export type DeviceSettingsPatch = Partial<Pick<AccountSettings, DeviceSettingKey>>;

/**
 * Зміна налаштувань: одразу на пристрої, потім на сервері (`run` — обгортка стану «Зберігаємо…», `useSave().run`);
 * відмова — значення, які ніхто не встиг змінити знову, повертаються назад.
 */
export async function saveDeviceSettings(
  patch: DeviceSettingsPatch,
  run: <T>(p: Promise<ApiResult<T>>) => Promise<ApiResult<T>> = (p) => p,
): Promise<ApiResult<unknown>> {
  const keys = Object.keys(patch) as DeviceSettingKey[];
  const st = useAccountStore.getState();
  const before = Object.fromEntries(keys.map((k) => [k, st[k]])) as DeviceSettingsPatch;
  useAccountStore.setState(patch);
  const res = await run(profileActions.update({ settings: patch }));
  if (!res.ok) {
    const now = useAccountStore.getState();
    const back = Object.fromEntries(keys.filter((k) => now[k] === patch[k]).map((k) => [k, before[k]]));
    if (Object.keys(back).length) useAccountStore.setState(back);
  }
  return res;
}

/** Що з налаштувань пристрою читає сторінка (час, пояс). */
export interface DeviceView {
  hour12: boolean;
  homeCountry: string | null;
  homeZoneId: string | null;
}

/**
 * Налаштування пристрою для сторінки: до гідратації — типові (як у статичному HTML: 24 год, пояс пристрою), далі — вибір
 * людини; для того, хто увійшов, профіль із сервера переписує пристрій.
 */
export function useDeviceSettings(hydrated: boolean): DeviceView {
  const hour12 = useAccountStore((st) => st.hour12);
  const homeCountry = useAccountStore((st) => st.homeCountry);
  const homeZoneId = useAccountStore((st) => st.homeZoneId);
  const signedIn = (useSession().session?.user ?? null) !== null;
  const server = useProfile()?.settings;
  const key = server ? JSON.stringify(DEVICE_SETTING_KEYS.map((k) => server[k] ?? null)) : null;
  useEffect(() => {
    if (!signedIn || !server) return;
    const st = useAccountStore.getState();
    const patch: Record<string, unknown> = {};
    for (const k of DEVICE_SETTING_KEYS) if (server[k] !== undefined && st[k] !== server[k]) patch[k] = server[k];
    if (Object.keys(patch).length) useAccountStore.setState(patch as DeviceSettingsPatch);
    // `key` — знімок значень профілю: новий об’єкт з тими самими значеннями нічого не міняє.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, key]);
  return hydrated
    ? { hour12, homeCountry, homeZoneId }
    : { hour12: DEFAULT_ACCOUNT.hour12, homeCountry: DEFAULT_ACCOUNT.homeCountry, homeZoneId: DEFAULT_ACCOUNT.homeZoneId };
}

/** Чинний формат часу (передстарт 1.2). */
export function useHour12(hydrated: boolean): boolean {
  return useDeviceSettings(hydrated).hour12;
}

/**
 * Пояси з нецілим зсувом → пояс IANA з тим самим зсувом у ніч свята (для цілих годин — `Etc/GMT∓N`). Пояс у каталозі —
 * зсув у північ 2027-01-01 (`scripts/build_schedule.py`), тож і обраний пояс — це саме цей зсув.
 */
const FRACTIONAL_ZONES: Record<string, string> = {
  'utc+1345': 'Pacific/Chatham',
  'utc+1030': 'Australia/Adelaide',
  'utc+0930': 'Australia/Darwin',
  'utc+0845': 'Australia/Eucla',
  'utc+0630': 'Asia/Yangon',
  'utc+0545': 'Asia/Kathmandu',
  'utc+0530': 'Asia/Kolkata',
  'utc+0430': 'Asia/Kabul',
  'utc+0330': 'Asia/Tehran',
  'utc-0330': 'America/St_Johns',
  'utc-0930': 'Pacific/Marquesas',
};

/** Назва IANA для поясу каталогу: «utc+0200» → `Etc/GMT-2` (знак у `Etc` навпаки), «utc+0545» → `Asia/Kathmandu`. */
export function zoneTimeZone(zone: Pick<Zone, 'id' | 'offsetMinutes'>): string {
  const named = FRACTIONAL_ZONES[zone.id];
  if (named) return named;
  if (zone.offsetMinutes === 0) return 'UTC';
  const h = Math.round(zone.offsetMinutes / 60);
  return `Etc/GMT${h > 0 ? '-' : '+'}${Math.abs(h)}`;
}

/**
 * Обрані країна й пояс → пояс часу сторінки з містом поясу мовою сторінки (`data` — каталог мовою сторінки). Країни не
 * обрано (або її немає в каталозі) — `null`: час за поясом пристрою, як і був. Пояс не з цієї країни — перший її пояс.
 */
export function homeZoneChoice(
  data: Dataset,
  homeCountry: string | null,
  homeZoneId: string | null,
): (ViewerZoneChoice & { iso: string; zoneId: string }) | null {
  if (!homeCountry) return null;
  const country = data.countriesByIso.get(homeCountry);
  if (!country) return null;
  const zoneId = homeZoneId && country.zoneIds.includes(homeZoneId) ? homeZoneId : country.zoneIds[0];
  const zone = zoneId ? data.zonesById.get(zoneId) : undefined;
  if (!zone) return null;
  const inZone = data.cities.filter((c) => c.countryIso === country.iso && c.zoneId === zone.id);
  const city = inZone.find((c) => c.isCountryMain) ?? inZone[0];
  return {
    iso: country.iso,
    zoneId: zone.id,
    timeZone: zoneTimeZone(zone),
    label: city?.name.uk ?? (country.zoneIds.length > 1 ? utcLabel(zone.offsetMinutes) : country.name.uk),
  };
}
