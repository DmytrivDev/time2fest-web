/**
 * Тостів цього сезону немає (`lib/toast/enabled.ts`): тексти тостів не їдуть у браузер. Ключі лишаються (код тостів
 * викликає `t()` — наприклад, `useOpenToastWindow` читає фразу під час рендера), але значення порожні, тож ні на
 * сторінці, ні в її даних немає слів «тост» / «toast» / «brindis».
 */
import { TOASTS_ON } from './enabled';

type Tree = { [key: string]: unknown };

/** Простори, що цілком про тости. */
const NAMESPACES = ['toast', 'supportPage'];
/** Окремі ключі про тости в інших просторах. */
const KEYS = [
  'header.toast',
  'footer.toasts',
  'menu.toasts',
  'menu.toastsHint',
  'chat.toastBadge',
  'chat.toastButton',
  'windows.achievement.toast',
];

const blank = (v: unknown): unknown =>
  typeof v === 'string' ? '' : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blank(x)])) : v;

export function withoutToastTexts<T>(messages: T): T {
  if (TOASTS_ON || !messages || typeof messages !== 'object') return messages;
  const out: Tree = { ...(messages as Tree) };
  for (const ns of NAMESPACES) if (ns in out) out[ns] = blank(out[ns]);
  for (const key of KEYS) {
    const path = key.split('.');
    const last = path.pop()!;
    let node: Tree = out;
    let ok = true;
    for (const p of path) {
      const next = node[p];
      if (!next || typeof next !== 'object') {
        ok = false;
        break;
      }
      node[p] = { ...(next as Tree) };
      node = node[p] as Tree;
    }
    if (ok && typeof node[last] === 'string') node[last] = '';
  }
  return out as T;
}
