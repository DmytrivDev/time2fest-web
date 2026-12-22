/**
 * Святковий стан (SPEC-22b, 2026-12-22): трансляція, що після запуску так і не заграла (ні PLAYING, ні BUFFERING) і не
 * повідомила помилки, — за `STALL_TIMEOUT_MS` вважається недоступною: наступне джерело ланцюжка або сцена.
 * Не провал: заблокований автозапуск (людина натисне «грати» сама) і пауза людини — сторожа знімаємо.
 * Схована вкладка чи плеєр без місця на сторінці — чекаємо далі (там YouTube і не мусить грати).
 */
export const STALL_TIMEOUT_MS = 12_000;

export interface StallWatch {
  /** Відео щойно задано (створення плеєра, `load`): почати відлік заново. */
  arm(): void;
  /** Заграло, буферизує, пауза людини, автозапуск заблоковано, помилка, відео прибрано. */
  clear(): void;
}

export function createStallWatch(
  onStall: () => void,
  opts: { ms?: number; canFail?: () => boolean } = {},
): StallWatch {
  const ms = opts.ms ?? STALL_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const arm = () => {
    clear();
    timer = setTimeout(() => {
      timer = null;
      const hidden = typeof document !== 'undefined' && document.hidden;
      if (hidden || (opts.canFail && !opts.canFail())) arm();
      else onStall();
    }, ms);
  };
  return { arm, clear };
}
