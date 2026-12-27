/** Погода для ігор: той самий файл `/weather.json`, що й на сценах країн. Зайвих запитів немає - лише коли гру почали. */
import type { WeatherFile } from '@/lib/weather/kinds';

const FRESH_MS = 10 * 60_000;
let file: WeatherFile | null = null;
let loadedAt = 0;

/** `null` - погоди зараз немає (мережа, збій збору, локальна збірка). */
export async function loadWeather(now = Date.now()): Promise<WeatherFile | null> {
  if (file && now - loadedAt < FRESH_MS) return file;
  try {
    const r = await fetch('/weather.json');
    const f = r.ok ? ((await r.json()) as WeatherFile) : null;
    if (f?.v !== 1 || !f.places) return null;
    file = f;
    loadedAt = now;
    return f;
  } catch {
    return null;
  }
}
