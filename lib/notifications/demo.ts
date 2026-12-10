/**
 * Тестова збірка: «Сповіщення (лічильник)» у тестовій панелі й `window.__t2f.setNotifications(n)` — підкласти N нових
 * сповіщень усіх типів (замість лише числа на дзвіночку), щоб побачити список, «Нові · N» і «Позначити все прочитаним».
 */
import type { NotifWithout } from '@/lib/api/contracts/notifications';
import { countryHref } from '@/lib/live/countryHref';
import { useNotifStore, type Notif } from '@/stores/notifications';

const SAMPLES: NotifWithout<'id' | 'read' | 'createdAt'>[] = [
  { kind: 'live', params: { eventId: 'paris-2027', flagCode: 'FR', midnight: 1_798_758_000_000 }, href: countryHref({ iso: 'FR', slug: 'frantsiia' }), flag: 'FR' },
  { kind: 'reply', params: { messageId: 'demo-reply', nick: 'Hiro', text: 'Happy New Year from Tokyo! And to you!' }, href: '/', flag: 'JP' },
  { kind: 'stamp', params: { eventId: 'tokyo-2027', flagCode: 'JP' }, href: '/passport/', flag: 'JP' },
  { kind: 'goal', params: { count: 5, what: 'countries' }, href: '/passport/' },
  { kind: 'streak', params: { count: 3 }, href: '/passport/' },
];

/** Час машини часу (тестова збірка), інакше справжній — щоб «щойно / 7 хв» рахувались від того самого «зараз». */
function machineNow(): number {
  const api = (globalThis as { __t2f?: { timeMachine?: { get(): { at: string | number } } } }).__t2f;
  const at = api?.timeMachine?.get().at;
  const ms = typeof at === 'string' ? Date.parse(at) : at;
  return ms && Number.isFinite(ms) ? ms : Date.now();
}

export function seedDemoNotifications(n: number, now = machineNow()): void {
  const st = useNotifStore.getState();
  st.clear();
  const items: Notif[] = [];
  for (let i = 0; i < n; i += 1) {
    const x = SAMPLES[i % SAMPLES.length]!;
    items.push({ ...x, id: `demo:${i}`, read: false, createdAt: now - i * 7 * 60_000 } as Notif);
  }
  useNotifStore.setState({ items });
}
