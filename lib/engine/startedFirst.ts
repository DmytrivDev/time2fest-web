/**
 * Трансляція, що запізнилась (SPEC-21b, перевірка 2026-12-26): час за розкладом настав, а YouTube каже «ще не почалась»
 * (`possible` від сервера). Поки в місці є те, що справді йде, людина бачить його, а не заставку «Початок через …»;
 * щойно сервер каже «наживо», головна повертається сама. Чисті функції для плеєра, кімнати й режиму вечірки.
 */
type Ms = number;

/**
 * `expected` після `startsAt` ще не перевірено: сервер перевіряє щопівхвилини біля півночі. Далі дані, певно, без сервера
 * (збірка, збій) — віримо розкладу.
 */
export const START_CHECK_MS = 2 * 60_000;

export interface StartInfo {
  platform: string;
  status: 'live' | 'expected' | 'possible';
  startsAt?: string;
  alwaysOn?: boolean;
}

/** Мала б іти, але підтвердження немає. Facebook ніхто не перевіряє — його це не стосується. */
export function awaitsStart(s: StartInfo, now: Ms): boolean {
  if (s.platform === 'facebook' || s.alwaysOn) return false;
  if (s.status === 'possible') return true;
  if (s.status !== 'expected' || s.startsAt === undefined) return false;
  const at = Date.parse(s.startsAt);
  return Number.isFinite(at) && at <= now && now - at < START_CHECK_MS;
}

/** Перша зі списку, що справді йде; усі лише «мали б» — перша. */
export function firstStarted<T extends StartInfo>(list: readonly T[], now: Ms): T | undefined {
  return list.find((s) => !awaitsStart(s, now)) ?? list[0];
}
