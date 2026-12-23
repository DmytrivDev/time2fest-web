// Запобіжник SPEC-22b: повна версія сайту вантажиться в той самий Worker `t2f-prelaunch`
// (`wrangler versions upload --env production --tag full-site`, workers/edge). Після цього викладання передстарту
// (`deploy.mjs`) мовчки повернуло б на time2fest.com передстартовий сайт — тому скрипт відмовляє без явного прапорця.
// Рішення оркестратора 2026-12-22.

/** Мітка, з якою вантажиться повна версія (`--tag`). */
export const FULL_SITE_TAG = 'full-site';
/** Прапорець `deploy.mjs`, що свідомо дозволяє викласти передстарт поверх завантаженої повної версії. */
export const OVER_FULL_SITE_FLAG = '--over-full-site';

/**
 * Перша версія з міткою повного сайту у виводі `wrangler versions list --json`, або null.
 * @param {unknown} versions
 * @returns {{ id: string, created: string } | null}
 */
export function findFullSiteVersion(versions) {
  if (!Array.isArray(versions)) throw new Error('versions list: очікувався масив');
  for (const v of versions) {
    const tag = v?.annotations?.['workers/tag'];
    if (tag === FULL_SITE_TAG) return { id: String(v.id), created: String(v.metadata?.created_on ?? '') };
  }
  return null;
}

/**
 * Рішення запобіжника. Невдалий запит списку версій — теж відмова (краще не викласти, ніж зняти повний сайт).
 * @param {{ listed: { ok: true, versions: unknown } | { ok: false, error: string }, flag: boolean }} input
 * @returns {{ allow: true, note?: string } | { allow: false, reason: string }}
 */
export function guardDecision({ listed, flag }) {
  if (!listed.ok) {
    return flag
      ? { allow: true, note: `список версій недоступний (${listed.error}); ${OVER_FULL_SITE_FLAG} — викладаю` }
      : { allow: false, reason: `не вдалося перевірити версії Worker'а (${listed.error}). Якщо певен — ${OVER_FULL_SITE_FLAG}` };
  }
  let found;
  try {
    found = findFullSiteVersion(listed.versions);
  } catch (e) {
    return flag
      ? { allow: true, note: `список версій не прочитано; ${OVER_FULL_SITE_FLAG} — викладаю` }
      : { allow: false, reason: `не вдалося прочитати список версій (${e instanceof Error ? e.message : e}). Якщо певен — ${OVER_FULL_SITE_FLAG}` };
  }
  if (!found) return { allow: true };
  return flag
    ? { allow: true, note: `повна версія ${found.id} уже завантажена; ${OVER_FULL_SITE_FLAG} — викладаю передстарт свідомо` }
    : {
        allow: false,
        reason:
          `у Worker'і вже є повна версія сайту ${found.id} (${found.created}, мітка ${FULL_SITE_TAG}). ` +
          `Викладання передстарту зняло б її з домену після перемикання. Лише свідомо: ${OVER_FULL_SITE_FLAG}`,
      };
}
