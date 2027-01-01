/**
 * Свято скінчилось - живих ефірів на сайті немає (рішення власника 2027-01-01: «всі ефіри прибери»): телеканали вже
 * показують звичайні програми. `NEXT_PUBLIC_STREAMS=off` ставить збірка для time2fest.com (`scripts/site/build.mjs`);
 * новий сезон - прибрати його там. Записи свята лишаються. Без трансляцій сторінка країни показує свою сцену.
 */
import type { StreamChain } from '@/lib/data/types';

export const STREAMS_CLOSED = process.env.NEXT_PUBLIC_STREAMS === 'off';

/** Ланцюжок без живих ефірів: лише записи. Нічого не змінилось - той самий об’єкт. */
export function withoutLive(chain: StreamChain): StreamChain {
  const sources = chain.sources.filter((s) => s.isRecording === true);
  return sources.length === chain.sources.length ? chain : { ...chain, sources };
}
