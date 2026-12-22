/** SPEC-27: чисті правила сайту - код з адреси, вкладка в чаті за часом, обрізання картинки, відповіді сервера, тексти. */
import { AVATAR_MAX_BYTES } from '@time2fest/contracts';
import { describe, expect, it, vi } from 'vitest';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import uk from '@/messages/uk.json';
import { centredSquare, cropAvatar, fitAvatar, SOURCE_MAX_BYTES } from '@/lib/streamers/avatar';
import { platformLabel } from '@/lib/streamers/channel';
import { parseDirectory } from '@/lib/streamers/guard';
import { inviteCodeFrom } from '@/lib/streamers/inviteCode';
import { streamersTabOpen } from '@/lib/streamers/season';

const blob = (type: string, size: number) => ({ type, size }) as Blob;

describe('код запрошення з адреси', () => {
  it('мовне дерево, скісна в кінці, регістр, запасний `#код`', () => {
    expect(inviteCodeFrom({ pathname: '/uk/streamer/ABCD2345/', hash: '' })).toBe('ABCD2345');
    expect(inviteCodeFrom({ pathname: '/streamer/abcd2345', hash: '' })).toBe('ABCD2345');
    expect(inviteCodeFrom({ pathname: '/streamer/', hash: '#abcd2345' })).toBe('ABCD2345');
  });
  it('без коду чи з чужими знаками - нічого', () => {
    expect(inviteCodeFrom({ pathname: '/streamer/', hash: '' })).toBeNull();
    expect(inviteCodeFrom({ pathname: '/streamer/ABCD0000/', hash: '' })).toBeNull();
    expect(inviteCodeFrom({ pathname: '/streamer/ABCD23456/', hash: '' })).toBeNull();
  });
});

describe('вкладка «Стрімери»: від відкриття чату до останньої півночі', () => {
  const zones = [{ midnightMs: Date.parse('2026-12-31T10:00:00Z') }, { midnightMs: Date.parse('2027-01-01T12:00:00Z') }];
  it.each([
    ['2026-12-30T23:59:59Z', false],
    ['2026-12-31T00:00:00Z', true],
    ['2026-12-31T20:00:00Z', true],
    ['2027-01-01T12:00:00Z', true],
    ['2027-01-01T12:00:01Z', false],
  ])('%s → %s', (at, open) => expect(streamersTabOpen(Date.parse(at), zones)).toBe(open));
  it('час ще невідомий чи поясів немає - вкладки немає', () => {
    expect(streamersTabOpen(0, zones)).toBe(false);
    expect(streamersTabOpen(Date.parse('2026-12-31T20:00:00Z'), [])).toBe(false);
  });
});

describe('картинка', () => {
  it('квадрат по центру', () => {
    expect(centredSquare(400, 200)).toEqual({ x: 100, y: 0, side: 200 });
    expect(centredSquare(300, 901)).toEqual({ x: 0, y: 301, side: 300 });
  });
  it('знижує якість, поки не вміститься', async () => {
    const encode = vi.fn(async (type: string, q: number) => blob(type, q > 0.7 ? AVATAR_MAX_BYTES + 1 : AVATAR_MAX_BYTES));
    const out = await fitAvatar(encode);
    expect(out).toMatchObject({ type: 'image/webp', size: AVATAR_MAX_BYTES });
    expect(encode).toHaveBeenCalledTimes(3);
  });
  it('браузер не вміє WebP (віддає PNG) - JPEG', async () => {
    const out = await fitAvatar(async (type) => blob(type === 'image/webp' ? 'image/png' : type, 1000));
    expect(out?.type).toBe('image/jpeg');
  });
  it('не вміщається в жодному вигляді - нічого', async () => {
    expect(await fitAvatar(async (type) => blob(type, AVATAR_MAX_BYTES + 1))).toBeNull();
  });
  it('не картинка й завеликий файл - причина ще до відкриття', async () => {
    expect(await cropAvatar(blob('image/gif', 10))).toEqual({ ok: false, issue: 'type' });
    expect(await cropAvatar(blob('image/png', SOURCE_MAX_BYTES + 1))).toEqual({ ok: false, issue: 'size' });
  });
});

describe('довідник', () => {
  const row = { authorId: 'u1', nick: 'Nova', flagCode: 'UA', online: true };
  it('зіпсований рядок пропускає, решту показує; чужу адресу картинки не бере', () => {
    const d = parseDirectory({ at: 1, streamers: [row, { nick: 'x' }, { ...row, authorId: 'u2', avatar: 'https://evil.example/a.png' }, { ...row, authorId: 'u3', channel: { name: 'C', url: 'javascript:alert(1)', platform: 'twitch' } }] });
    expect(d?.streamers.map((s) => s.authorId)).toEqual(['u1', 'u2', 'u3']);
    expect(d?.streamers[1]).not.toHaveProperty('avatar');
    expect(d?.streamers[2]).not.toHaveProperty('channel');
    expect(d).not.toHaveProperty('product');
  });
  it('платформа: назва чи адреса сайту', () => {
    expect(platformLabel({ platform: 'twitch', url: 'https://twitch.tv/x' })).toBe('Twitch');
    expect(platformLabel({ platform: 'other', url: 'https://www.kick.com/x' })).toBe('kick.com');
  });
});

describe('тексти 4 мовами', () => {
  const flat = (o: unknown, at = ''): [string, string][] =>
    typeof o === 'string' ? [[at, o]] : Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flat(v, at ? `${at}.${k}` : k));
  const all = { uk, en, es, fr };
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}|<(\w+)>/g)].map((m) => m[0]).sort();
  it('ті самі ключі й підстановки', () => {
    const base = new Map(flat(uk.streamer));
    for (const m of [en, es, fr]) {
      const other = new Map(flat(m.streamer));
      expect([...other.keys()]).toEqual([...base.keys()]);
      for (const [k, v] of base) expect(vars(other.get(k)!), k).toEqual(vars(v));
    }
  });
  it('лише коротке тире; без «новорічної ночі» й обіцянок за перегляд', () => {
    for (const [l, m] of Object.entries(all))
      for (const [k, v] of flat(m.streamer)) {
        expect(v, `${l}.${k}`).not.toMatch(/[—–]/);
        expect(v, `${l}.${k}`).not.toMatch(/новорічн\S* н[іо]ч|New Year.s Eve|Nochevieja|réveillon|Saint-Sylvestre/i);
      }
  });
});
