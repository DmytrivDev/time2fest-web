/**
 * Метрика `edge.originCheck` (SPEC-22a AC-6): стан зовнішньої перевірки сервера, який cron Worker'а краю пише в R2
 * `<T2F_R2_PREFIX>ops/origin-check.json` (`workers/edge/src/originCheck.ts`). Сервер лише показує її; тривогу
 * `edge/origin-down` шле сам Worker. Стан старший за 5 хв (або відсутній, або битий) — «немає даних від краю».
 */
import type { Readable } from 'node:stream';
import type { ObjectStore } from '../catalog/ports';
import { ORIGIN_CHECK_KEY } from '../domain/ops/edgeOriginBlock';

/** Найбільший розмір стану, який читаємо (захист від чужого великого об'єкта під ключем). */
const MAX_BYTES = 16 * 1024;

async function readText(body: Readable): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += b.length;
    if (size > MAX_BYTES) {
      body.destroy();
      return null;
    }
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Сирий стан з R2 через наявне сховище об'єктів; немає сховища чи `get` — `null` (блок покаже «немає даних»). */
export async function readOriginCheckRaw(objects: ObjectStore | undefined, prefix: string | undefined): Promise<string | null> {
  if (!objects?.get || !prefix) return null;
  const body = await objects.get(prefix + ORIGIN_CHECK_KEY);
  return body ? readText(body) : null;
}
