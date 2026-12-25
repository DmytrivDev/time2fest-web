/**
 * Стан сайту у відкритій вкладці (рішення власника 2026-12-22): сайт має стани `prefest` і `festive`, перемикає їх одна
 * команда (infra/cloudflare/site-state.md). Вкладка, відкрита до перемикання, сама переходить у новий стан —
 * перезавантаженням: вхід, графік, пас і згода на cookies живуть у cookies сервера та localStorage (`t2f:guest:v1`,
 * `t2f:auth:v1`) того самого домену, тож переживають його.
 *
 * Інлайн-скрипт (як `TIME_PREFETCH_SCRIPT`), а не клієнтський компонент: демо-збірка його не містить узагалі
 * (умова в layout — на сервері, клієнтських чанків немає), отже її вихід не змінюється.
 *
 * Поведінка:
 * - питає `GET /api/state` кожні 60 с, коли вкладка знову стає видимою, і при поверненні сторінки з bfcache;
 * - відповідь відрізняється від стану збірки → перезавантаження через випадкові 0–120 с (щоб вкладки не прийшли разом);
 * - не перезавантажує, поки триває оплата (повернення з Creem `?order=`, смуга `[data-return-notice]`), вхід (`/login/`,
 *   `/signup/`, `?signin`), відкрите модальне вікно, фокус у полі введення чи є незбережений текст у `input`/`textarea`/
 *   `contenteditable` (чат теж) — відкладає й пробує знову кожні 5 с; перед самим перезавантаженням ще раз питає стан;
 * - не більше одного перезавантаження на одну зміну стану у вкладці (`sessionStorage`), тож петлі немає;
 * - помилка мережі чи розбору — нічого не робить; 404 (край без стану: старий Worker, тестові середовища) — більше не питає.
 */
/** Стан сайту; той самий список, що й у Worker-і краю (`workers/edge/src/siteState.ts`). */
export type SiteState = 'prefest' | 'festive';

/** Ключ запобіжника в sessionStorage: стан, до якого вкладка вже перезавантажувалась. */
export const STATE_RELOAD_KEY = 't2f:site-state:reload';
export const STATE_POLL_MS = 60_000;
export const STATE_RETRY_MS = 5_000;
export const STATE_JITTER_MS = 120_000;

/**
 * Текст інлайн-скрипта для стану збірки `own`. Усе, що скрипт бере з оточення, — через `w` (вікно), щоб його можна було
 * перевірити в тестах із підставним вікном.
 */
export function stateWatcherScript(own: SiteState, w = 'window'): string {
  return `(function(w,own){try{
var d=w.document,K='${STATE_RELOAD_KEY}',P=${STATE_POLL_MS},R=${STATE_RETRY_MS},J=${STATE_JITTER_MS},timer=null,pending=null,off=0,iv;
function g(){try{return w.sessionStorage.getItem(K)}catch(e){return null}}
function s(v){try{w.sessionStorage.setItem(K,v)}catch(e){}}
function busy(){
var l=w.location,q=l.search||'';
if(/^(\\/[a-z]{2})?\\/(login|signup)(\\/|$)/.test(l.pathname))return 1;
if(window.__t2fReturnOrder||/[?&](order|checkout|checkout_id|signin)=?/.test(q))return 1;
if(d.querySelector('[data-return-notice],[data-t2f-busy],[aria-modal="true"],dialog[open]'))return 1;
var a=d.activeElement;if(a&&(a.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)))return 1;
var f=d.querySelectorAll('input,textarea');
for(var i=0;i<f.length;i++){var e=f[i],t=(e.type||'').toLowerCase();if(/^(hidden|checkbox|radio|submit|button|reset|file|range|color)$/.test(t))continue;if(e.value!==e.defaultValue)return 1}
var c=d.querySelectorAll('[contenteditable]:not([contenteditable="false"])');
for(var k=0;k<c.length;k++)if((c[k].textContent||'').trim())return 1;
return 0}
function read(cb){if(off)return;try{w.fetch('/api/state',{cache:'no-store',credentials:'same-origin',headers:{Accept:'application/json'}}).then(function(r){if(r.status===404){off=1;w.clearInterval(iv)}return r.ok?r.json():null}).then(function(b){var v=b&&b.state;cb(v==='prefest'||v==='festive'?v:null)},function(){cb(null)})}catch(e){cb(null)}}
function attempt(){timer=null;if(!pending)return;if(busy()){timer=w.setTimeout(attempt,R);return}
read(function(v){if(!pending)return;if(v!==pending){pending=null;return}s(v);w.location.reload()})}
function check(){read(function(v){if(!v)return;if(v===own){pending=null;if(timer){w.clearTimeout(timer);timer=null}return}
if(g()===v||pending===v)return;pending=v;if(timer)w.clearTimeout(timer);timer=w.setTimeout(attempt,1+Math.floor(w.Math.random()*J))})}
iv=w.setInterval(check,P);
d.addEventListener('visibilitychange',function(){if(d.visibilityState==='visible')check()});
w.addEventListener('pageshow',function(ev){if(ev&&ev.persisted)check()});
}catch(e){}})(${w},'${own}');`;
}
