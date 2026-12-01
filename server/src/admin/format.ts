/**
 * Display formats of the admin first screen: dates as «02.12, 10:00» in Kyiv time, money and percents in the
 * Ukrainian way. Pure; anything unparsable comes back as «—» (dates) or as is.
 */
const PARTS = new Intl.DateTimeFormat('uk-UA', {
  timeZone: 'Europe/Kyiv',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const toMs = (v: number | string | Date | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const ms = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};

/** «02.12, 10:00» in Kyiv time; `null`/unparsable → «—». */
export function kyivTime(v: number | string | Date | null | undefined): string {
  const ms = toMs(v);
  if (ms === null) return '—';
  const p = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}, ${p.hour}:${p.minute}`;
}

/** «02.12, 10:00 (Київ)»; `null`/unparsable → «—». */
export function kyivAt(v: number | string | Date | null | undefined): string {
  const t = kyivTime(v);
  return t === '—' ? t : `${t} (Київ)`;
}

/** Replaces every ISO-8601 instant inside a text with «02.12, 10:00 (Київ)». */
export function kyivInText(text: string): string {
  return text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z/g, (iso) => kyivAt(iso));
}

/** «0,8 %» — one decimal under 10, whole numbers above; `null` → «—». */
export function percent(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const n = Math.abs(v) < 10 && v !== Math.round(v) ? v.toFixed(1) : String(Math.round(v));
  return `${n.replace('.', ',')} %`;
}

/** «$0.33». */
export function usd(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `$${v.toFixed(2)}`;
}
