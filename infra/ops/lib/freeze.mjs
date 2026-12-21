// @ts-check
// Заморожування розгортань довкола новорічної ночі (SPEC-22a, AC-25…AC-27). Чисті функції, нуль залежностей.
// Інтервали піввідкриті [from, until), час UTC.
//   open → [.., fixesOnlyFrom) → fixes-only → [hardFrom, hardUntil) hard → [hardUntil, fixesOnlyUntil) fixes-only → open

/**
 * @typedef {{ fixesOnlyFrom: string, hardFrom: string, hardUntil: string, fixesOnlyUntil: string }} FreezeConfig
 * @typedef {'open' | 'fixes-only' | 'hard'} FreezeState
 */

const KEYS = /** @type {const} */ (['fixesOnlyFrom', 'hardFrom', 'hardUntil', 'fixesOnlyUntil']);

/**
 * Перевірка конфігурації (рецензія безпеки S4): усі чотири часи — дійсні дати ISO і впорядковані
 * fixesOnlyFrom ≤ hardFrom < hardUntil ≤ fixesOnlyUntil. Інакше — текст помилки (ворота закриваються).
 * @param {unknown} cfg
 * @returns {string | null} null — конфігурація правильна
 */
export function freezeConfigError(cfg) {
  if (cfg === null || typeof cfg !== 'object') return 'freeze: config is not an object';
  const c = /** @type {Record<string, unknown>} */ (cfg);
  /** @type {number[]} */
  const t = [];
  for (const k of KEYS) {
    const ms = typeof c[k] === 'string' ? Date.parse(/** @type {string} */ (c[k])) : Number.NaN;
    if (!Number.isFinite(ms)) return `freeze: config ${k} is not a valid time`;
    t.push(ms);
  }
  const [fixesOnlyFrom, hardFrom, hardUntil, fixesOnlyUntil] = /** @type {[number, number, number, number]} */ (t);
  if (!(fixesOnlyFrom <= hardFrom && hardFrom < hardUntil && hardUntil <= fixesOnlyUntil)) {
    return 'freeze: config times are out of order (need fixesOnlyFrom <= hardFrom < hardUntil <= fixesOnlyUntil)';
  }
  return null;
}

/**
 * @param {number | Date} nowMs
 * @param {FreezeConfig} cfg
 * @returns {FreezeState}
 */
export function freezeState(nowMs, cfg) {
  const t = nowMs instanceof Date ? nowMs.getTime() : nowMs;
  const at = (/** @type {string} */ iso) => Date.parse(iso);
  if (t >= at(cfg.hardFrom) && t < at(cfg.hardUntil)) return 'hard';
  if (t >= at(cfg.fixesOnlyFrom) && t < at(cfg.fixesOnlyUntil)) return 'fixes-only';
  return 'open';
}

/**
 * @param {{ state: FreezeState, reason?: string, emergency?: boolean }} p
 * @returns {{ allow: boolean, message: string }}
 */
export function freezeGate({ state, reason, emergency }) {
  const why = (reason ?? '').trim();
  if (state === 'open') return { allow: true, message: 'freeze: open, deploy allowed' };
  if (state === 'fixes-only') {
    return why
      ? { allow: true, message: `freeze: fixes-only, deploy allowed. Reason: ${why}` }
      : { allow: false, message: 'freeze: fixes-only, deploy denied: a non-empty reason is required' };
  }
  if (emergency === true && why) {
    return { allow: true, message: `freeze: HARD, EMERGENCY deploy allowed. Reason: ${why}` };
  }
  return {
    allow: false,
    message: 'freeze: hard, deploy denied: only a manual run with emergency=true and a non-empty reason is allowed',
  };
}
