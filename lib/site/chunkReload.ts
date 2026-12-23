/**
 * Відкрита вкладка після нового викладення (2026-12-23): сторінка зі старої збірки просить файл коду, якого вже немає
 * (`/_next/static/chunks/….js` → 404, `ChunkLoadError`), і ламається до ручного оновлення. Скрипт ловить саме таку
 * помилку і один раз перезавантажує сторінку — нова збірка приходить разом із новими файлами.
 *
 * Інлайн-скрипт у `<head>` (як `stateWatcherScript`): працює ще до гідратації, коли саме й падають старі чанки; демо-збірка
 * його не має (умова в layout — на сервері).
 *
 * Без петлі: між двома перезавантаженнями — щонайменше `CHUNK_RELOAD_GAP_MS` (`sessionStorage`). Якщо файл бракує й після
 * перезавантаження, друга помилка в цьому вікні вже нічого не робить. Без `sessionStorage` (приватний режим із забороною) —
 * не перезавантажує зовсім, бо не може гарантувати, що петлі не буде.
 *
 * Межі помилок (`app/error.tsx`, `app/global-error.tsx`) викликають той самий механізм через `window.__t2fChunkReload`:
 * помилку завантаження чанка під час переходу між сторінками Next передає їм, а не в `unhandledrejection`.
 */
export const CHUNK_RELOAD_KEY = 't2f:chunk-reload';
export const CHUNK_RELOAD_GAP_MS = 60_000;

/** Текст помилки, що означає «файлу коду цієї збірки вже немає». */
export const CHUNK_ERROR_RE =
  /ChunkLoadError|Loading chunk [^\s]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i;

/** Чи це помилка застарілої збірки (для меж помилок). */
export function isChunkLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: unknown; message?: unknown };
  return CHUNK_ERROR_RE.test(`${String(e.name ?? '')} ${String(e.message ?? '')}`);
}

declare global {
  interface Window {
    __t2fChunkReload?: () => boolean;
  }
}

/** Викликати з межі помилок: перезавантажує один раз, якщо інлайн-скрипт є. Повертає, чи пішло перезавантаження. */
export function reloadForChunkError(err: unknown): boolean {
  if (typeof window === 'undefined' || !isChunkLoadError(err)) return false;
  return window.__t2fChunkReload?.() ?? false;
}

/** Текст інлайн-скрипта; `w` — ім'я змінної вікна (у тестах — підставне вікно). */
export function chunkReloadScript(w = 'window'): string {
  return `(function(w){var K=${JSON.stringify(CHUNK_RELOAD_KEY)},GAP=${CHUNK_RELOAD_GAP_MS},RE=${CHUNK_ERROR_RE.toString()};
function go(){try{var s=w.sessionStorage,t=Number(s.getItem(K))||0,n=Date.now();if(n-t<GAP)return false;s.setItem(K,String(n))}catch(e){return false}w.location.reload();return true}
w.__t2fChunkReload=go;
w.addEventListener('error',function(e){var t=e&&e.target;if(t&&t!==w&&(t.tagName==='SCRIPT'||t.tagName==='LINK')){var u=String(t.src||t.href||'');if(u.indexOf('/_next/static/')!==-1)go();return}var x=e&&e.error;if(RE.test(String(e&&e.message||''))||(x&&RE.test(String(x.name||'')+' '+String(x.message||''))))go()},true);
w.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;if(r&&RE.test(String(r.name||'')+' '+String(r.message||'')))go()});
})(${w});`;
}
