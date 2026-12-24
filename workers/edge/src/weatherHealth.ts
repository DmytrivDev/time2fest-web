// Стан джерела погоди й тривога в Telegram (власник 2026-12-25). Три погані збори поспіль чи пряма відмова (403/429) - MET Norway
// «лежить»: збір іде із запасного сервісу (якщо є ключ), а MET Norway пробуємо раз на 10 хв; дві вдалі проби - повертаємось.
// Повідомлень щонайбільше три на збій: почався (триває понад 10 хв), погода зникає зі сцен, відновлено. Запасний пробуємо раз на
// добу одним запитом; пишемо лише, коли він почав чи перестав працювати.
import type { WeatherKv } from './weather';

export const HEALTH_KEY = 'weather-health';
export const BAD_RUNS = 3;
export const BACKUP_CHECK_MS = 24 * 3_600_000;
export const PROBE_MS = 10 * 60_000;
export const PAGE_AFTER_MS = 10 * 60_000;
/** Дані, старші за це, у більшості місць - погода от-от зникне (сайт показує до 3 год). */
export const STALE_MS = 2 * 3_600_000;

export interface WeatherHealth {
  bad: number;
  downSince: number | null;
  probeAt: number;
  good: number;
  paged: boolean;
  stalePaged: boolean;
  /** Щоденна проба запасного: коли була й чи вдалась (`null` - ще не було). */
  backupAt: number;
  backupOk: boolean | null;
}
export const HEALTHY: WeatherHealth = { bad: 0, downSince: null, probeAt: 0, good: 0, paged: false, stalePaged: false, backupAt: 0, backupOk: null };
/** Чистий стан MET Norway; відоме про запасний лишається. */
const reset = (h: WeatherHealth): WeatherHealth => ({ ...HEALTHY, backupAt: h.backupAt, backupOk: h.backupOk });

export async function readHealth(kv: WeatherKv): Promise<WeatherHealth> {
  try {
    const v = JSON.parse((await kv.get(HEALTH_KEY)) ?? '') as Partial<WeatherHealth>;
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    return { bad: num(v.bad), downSince: num(v.downSince) || null, probeAt: num(v.probeAt), good: num(v.good), paged: v.paged === true, stalePaged: v.stalePaged === true, backupAt: num(v.backupAt), backupOk: typeof v.backupOk === 'boolean' ? v.backupOk : null };
  } catch {
    return HEALTHY;
  }
}

/** Після збору з MET Norway: `asked` запитів, `ok` вдалих, `refused` - сервіс сам просить зупинитись. */
export function afterRun(h: WeatherHealth, run: { asked: number; ok: number; refused: boolean }, now: number): WeatherHealth {
  if (run.refused) return { ...reset(h), downSince: now, probeAt: now + PROBE_MS };
  if (run.asked < 5) return h; // поодинокі місця - ще не збій сервісу
  if (run.ok * 2 >= run.asked) return h.bad ? reset(h) : h;
  const bad = h.bad + 1;
  return bad >= BAD_RUNS ? { ...reset(h), downSince: now, probeAt: now + PROBE_MS } : { ...h, bad };
}

/** Після проби під час збою; друга вдала поспіль - відновлено (`downSince: null`). */
export function afterProbe(h: WeatherHealth, ok: boolean, now: number): WeatherHealth {
  if (!ok) return { ...h, good: 0, probeAt: now + PROBE_MS };
  return h.good >= 1 ? reset(h) : { ...h, good: h.good + 1, probeAt: now + 60_000 };
}

export type WeatherAlert = 'down' | 'stale' | 'recovered' | 'backup-ok' | 'backup-bad';

const clock = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function alertText(kind: WeatherAlert, x: { env: string; since: number; now: number; backup: boolean; fresh: number; total: number }): string {
  const time = `Час: ${clock.format(x.now)} за Києвом, збій з ${clock.format(x.since)}`;
  const fresh = `Свіжа погода: ${x.fresh} з ${x.total} місць`;
  if (kind === 'backup-ok') return [`ГОТОВО · погода · ${x.env}`, 'Запасний сервіс WeatherAPI.com перевірено, він відповідає. Увімкнеться сам, якщо зупиниться MET Norway.'].join('\n');
  if (kind === 'backup-bad') return [`УВАГА · погода · ${x.env}`, 'Запасний сервіс WeatherAPI.com не відповідає. Погода на сайті працює, але без запасного.', 'Що робити: перевірити ключ в акаунті WeatherAPI.com.'].join('\n');
  if (kind === 'recovered') return [`ВІДНОВЛЕНО · погода · ${x.env}`, 'MET Norway знову відповідає, погода оновлюється як звичайно.', time].join('\n');
  if (kind === 'stale')
    return [`ТРИВОГА · погода · ${x.env}`, 'Погода й ефекти зникають зі сцен: свіжих даних немає понад 2 години.', 'Відлік, чат і трансляції працюють. Робити нічого не обов’язково: погода повернеться сама, щойно сервіс відповість.', fresh, time].join('\n');
  return [
    `УВАГА · погода · ${x.env}`,
    'MET Norway не відповідає.',
    x.backup ? 'Працює запасний сервіс WeatherAPI.com, на сайті все видно. Робити нічого не треба.' : 'Запасного сервісу немає. Останню погоду сайт показує до 3 годин, далі вона просто зникне зі сцен.',
    fresh,
    time,
  ].join('\n');
}
