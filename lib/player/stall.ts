/**
 * Святковий стан (SPEC-22b, 2026-12-22): трансляція, що після запуску так і не заграла (ні PLAYING, ні BUFFERING) і не
 * повідомила помилки, — за `STALL_TIMEOUT_MS` вважається недоступною: наступне джерело ланцюжка або сцена. Трансляція,
 * що ще не почалась, теж каже BUFFERING і мовчить (перевірка 2026-12-26), тож «завантажую» лише подовжує чекання.
 * Не провал: заблокований автозапуск (людина натисне «грати» сама) і пауза людини — сторожа знімаємо.
 * Схована вкладка чи плеєр без місця на сторінці — чекаємо далі (там YouTube і не мусить грати).
 */
export const STALL_TIMEOUT_MS = 12_000;
/** Від «завантажую» (повільний зв'язок) — довше, один раз на відео. */
export const STALL_BUFFERING_MS = 25_000;
/** Пауза одразу після зміни відео — від попереднього відео, а не від людини. */
export const LEAVING_MS = 1_500;

export interface StallWatch {
  /** Відео щойно задано (створення плеєра, `load`): почати відлік заново. */
  arm(): void;
  /** Відео каже «завантажую»: чекаємо довше, але не без кінця. Уже грало — нічого. */
  buffering(): void;
  /** Пауза: людини — більше не чекаємо; попереднього відео — не рахується. */
  paused(): void;
  /** Заграло, автозапуск заблоковано, автозапуск заблоковано, помилка, відео прибрано. */
  clear(): void;
}

export function createStallWatch(
  onStall: () => void,
  opts: { ms?: number; canFail?: () => boolean } = {},
): StallWatch {
  const ms = opts.ms ?? STALL_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let armedAt = 0;
  let extended = false;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const wait = (forMs: number) => {
    clear();
    timer = setTimeout(() => {
      timer = null;
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (hidden || (opts.canFail && !opts.canFail())) arm();
      else onStall();
    }, forMs);
  };
  const arm = () => {
    armedAt = Date.now();
    extended = false;
    wait(ms);
  };
  const buffering = () => {
    if (!timer || extended) return;
    extended = true;
    wait(STALL_BUFFERING_MS);
  };
  const paused = () => {
    if (Date.now() - armedAt >= LEAVING_MS) clear();
  };
  return { arm, clear, buffering, paused };
}
