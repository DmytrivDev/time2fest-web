/**
 * Сповіщення (рішення власника 2026-11-09): стор (одне на подію, вимкнені типи, «прочитати все») і вікно (нові / раніше, порожньо).
 * Вікно читає стор через шов (хук → сервіс → адаптер `sim`, `docs/backend/frontend-seam.md`), тож список приходить
 * асинхронно — чекаємо його `findBy…`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
import { DEFAULT_NOTIF_SETTINGS } from '@/lib/api/contracts/notifications';
import { notifItemText } from '@/lib/notifications/itemText';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import messages from '@/messages/uk.json';
import { TimeProvider } from '@/lib/time/TimeProvider';
import { TimeMachine } from '@/lib/time/timeMachine';
import { useNotifStore } from '@/stores/notifications';
import { getData } from '@/lib/data/load';

const JP_EVENT = [...getData().eventsById.values()].find((e) => e.countryIso === 'JP')!.id;

function wrap(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages}>
      <TimeProvider source={new TimeMachine({ at: Date.parse('2027-01-01T01:00:00+02:00'), speed: 0 })}>{ui}</TimeProvider>
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  useNotifStore.setState({ items: [], seen: [], enabled: true, kinds: { ...DEFAULT_NOTIF_SETTINGS.kinds } });
});

describe('стор сповіщень', () => {
  it('одне сповіщення на подію; вимкнений тип і «усі» вимкнено — не додаються', () => {
    const st = useNotifStore.getState();
    st.push({ id: 'stamp:e1', kind: 'stamp', params: { eventId: JP_EVENT, flagCode: 'JP' }, href: '/passport/' });
    st.push({ id: 'stamp:e1', kind: 'stamp', params: { eventId: JP_EVENT, flagCode: 'JP' }, href: '/passport/' });
    expect(useNotifStore.getState().items).toHaveLength(1);
    st.setKind('reply', false);
    st.push({ id: 'reply:m1', kind: 'reply', params: { messageId: 'm1', nick: 'Hiro', text: 'hi' }, href: '/' });
    expect(useNotifStore.getState().items).toHaveLength(1);
    st.setEnabled(false);
    st.push({ id: 'goal:countries:3', kind: 'goal', params: { count: 3, what: 'countries' }, href: '/passport/' });
    expect(useNotifStore.getState().items).toHaveLength(1);
  });
});

describe('вікно сповіщень', () => {
  it('порожньо — «Поки тихо»', async () => {
    wrap(<NotificationsBody onSettings={() => undefined} />);
    expect(await screen.findByText('Поки тихо')).toBeTruthy();
  });

  it('нові зверху з лічильником; «Прочитати все» не перебудовує список (без стрибка); «Налаштувати» — другий рівень', async () => {
    const st = useNotifStore.getState();
    st.push({ id: 'stamp:e1', kind: 'stamp', params: { eventId: JP_EVENT, flagCode: 'JP' }, href: '/passport/', flag: 'JP' });
    st.push({ id: 'goal:countries:5', kind: 'goal', params: { count: 5, what: 'countries' }, href: '/passport/' });
    const onSettings = vi.fn();
    wrap(<NotificationsBody onSettings={onSettings} />);
    expect(await screen.findByRole('heading', { name: 'Нові · 2' })).toBeTruthy();
    expect(screen.getByText('5 країн за свято!')).toBeTruthy();
    expect(screen.getByText('Штамп «Японія» у паспорті')).toBeTruthy();
    const before = [...document.querySelectorAll('[data-notif]')].map((el) => el.getAttribute('data-notif'));
    fireEvent.click(screen.getByRole('button', { name: 'Прочитати все' }));
    // Поки вікно відкрите — та сама група й той самий порядок; лічильник зникає, крапки гаснуть (лишаються на місці).
    expect(screen.getByRole('heading', { name: 'Нові' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Раніше' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Прочитати все' })).toBeNull();
    expect([...document.querySelectorAll('[data-notif]')].map((el) => el.getAttribute('data-notif'))).toEqual(before);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Налаштувати' }));
    fireEvent.click(screen.getByRole('button', { name: 'Налаштувати' }));
    expect(onSettings).toHaveBeenCalled();
  });

  it('відкрите знову після «Прочитати все» — прочитані в «Раніше»', async () => {
    const st = useNotifStore.getState();
    st.push({ id: 'stamp:e1', kind: 'stamp', params: { eventId: JP_EVENT, flagCode: 'JP' }, href: '/passport/', flag: 'JP' });
    st.markAllRead();
    wrap(<NotificationsBody onSettings={() => undefined} />);
    expect(await screen.findByRole('heading', { name: 'Раніше' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Нові/ })).toBeNull();
  });

  it('налаштування: «Усі сповіщення» вимикає й блокує типи', async () => {
    wrap(<NotifSettings />);
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('switch', { name: 'Відповіді в чаті' }));
    expect(useNotifStore.getState().kinds.reply).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Усі сповіщення' }));
    expect(useNotifStore.getState().enabled).toBe(false);
    expect(screen.getByRole('switch', { name: 'Штамп у паспорті' })).toBeDisabled();
  });
  it('«Фінансові»: увімкнено, aria-disabled, з описом; «Усі сповіщення» вимкнено — лишається ввімкненим', async () => {
    wrap(<NotifSettings />);
    await act(async () => undefined);
    const fin = screen.getByRole('switch', { name: 'Фінансові' });
    expect(fin.getAttribute('aria-checked')).toBe('true');
    expect(fin.getAttribute('aria-disabled')).toBe('true');
    const hint = document.getElementById(fin.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(messages.notif.settings.finance.hint);
    fireEvent.click(fin);
    expect(fin.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('switch', { name: 'Усі сповіщення' }));
    expect(useNotifStore.getState().enabled).toBe(false);
    expect(screen.getByRole('switch', { name: 'Фінансові' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('трансляції з графіка (SPEC-21b)', () => {
  it('три перемикачі: вебкамери спочатку вимкнені; без «Трансляція з мого графіка» вимкнено всі, вибір лишається', async () => {
    wrap(<NotifSettings />);
    await act(async () => undefined);
    const state = () => ['Головні трансляції', 'Місцеві телеканали', 'Вебкамери'].map((name) => screen.getByRole('switch', { name, hidden: true }).getAttribute('aria-checked'));
    expect(state()).toEqual(['true', 'true', 'false']);
    fireEvent.click(screen.getByRole('switch', { name: 'Місцеві телеканали' }));
    expect(useNotifStore.getState().kinds).toMatchObject({ streamMain: true, streamTv: false, live: true });
    fireEvent.click(screen.getByRole('switch', { name: 'Трансляція з мого графіка' }));
    expect(state()).toEqual(['false', 'false', 'false']);
    expect(screen.getByRole('switch', { name: 'Головні трансляції', hidden: true })).toBeDisabled();
    fireEvent.click(screen.getByRole('switch', { name: 'Трансляція з мого графіка' }));
    expect(state()).toEqual(['true', 'false', 'false']);
  });

  it('текст називає місто, якщо воно відоме, інакше країну - усіма мовами', () => {
    const e = getData().eventsById.get(JP_EVENT)!;
    const item = (cls: 'main' | 'tv' | 'webcam', city?: Record<'uk' | 'en' | 'es' | 'fr', string>) =>
      ({ id: 'x', kind: 'live', createdAt: 0, read: false, href: '/', params: { eventId: JP_EVENT, flagCode: 'JP', midnight: e.midnightMs, stream: { class: cls, ...(city ? { city } : {}) } } }) as const;
    const osaka = { uk: 'Осака', en: 'Osaka', es: 'Osaka', fr: 'Osaka' };
    expect(notifItemText(item('tv', osaka), 'uk')).toMatchObject({ title: 'live.tv.title', action: 'live.action', params: { place: 'Осака', country: 'Японія' } });
    expect(notifItemText(item('main'), 'uk').params.place).toBe(getData().citiesById.get(e.cityId)!.name.uk);
    expect(notifItemText(item('main'), 'en').params.place).toBe('Japan');
    expect(notifItemText(item('webcam', osaka), 'fr').params).toMatchObject({ place: 'Osaka', country: 'Japon' });
    for (const m of [messages, en, es, fr]) expect(JSON.stringify([m.notif.items.live, m.notif.settings.streams])).not.toContain('—');
  });
});

describe('порядок і повнота списку (власник 2026-12-27)', () => {
  it('найновіші зверху за часом сервера, хоч би в якому порядку прийшли; на кожну країну - своє', async () => {
    const st = useNotifStore.getState();
    const at = Date.parse('2026-12-31T22:45:00Z');
    const live = (iso: string, createdAt: number) => {
      const e = getData().events.find((x) => x.countryIso === iso)!;
      st.push({ id: `live:2027:${e.id}`, kind: 'live', params: { eventId: e.id, flagCode: iso, midnight: e.midnightMs }, href: '/', createdAt });
    };
    live('FR', at);
    live('IT', at);
    st.push({ id: 'pay:2027:o1:paid', kind: 'pay', params: { change: 'paid', orderId: 'o1' }, href: '/pass/', createdAt: at - 60_000 });
    wrap(<NotificationsBody onSettings={() => undefined} />);
    await screen.findByRole('heading', { name: 'Нові · 3' });
    expect([...document.querySelectorAll('[data-notif]')].map((el) => el.getAttribute('data-notif'))).toEqual(['live', 'live', 'pay']);
    expect(screen.getByText('Париж уже наживо')).toBeTruthy();
    expect(screen.getByText('Рим уже наживо')).toBeTruthy();
  });
});

describe('місце в країнах з кількома поясами чи сторінками (власник 2026-12-27)', () => {
  const eventIn = (cityId: string) => getData().events.find((e) => e.cityId === cityId)!;
  const live = (cityId: string, stream?: { class: 'main' | 'tv' | 'webcam'; city?: Record<'uk' | 'en' | 'es' | 'fr', string> }) => {
    const e = eventIn(cityId);
    return { id: cityId, kind: 'live', createdAt: 0, read: false, href: '/', params: { eventId: e.id, flagCode: e.countryIso, midnight: e.midnightMs, ...(stream ? { stream } : {}) } } as const;
  };
  const stamp = (cityId: string) => {
    const e = eventIn(cityId);
    return { id: cityId, kind: 'stamp', createdAt: 0, read: false, href: '/', params: { eventId: e.id, flagCode: e.countryIso } } as const;
  };

  it('США: регіон і країна чотирма мовами - нагадування, трансляція, штамп', () => {
    expect(notifItemText(live('detroit'), 'en')).toMatchObject({ title: 'live.title', text: 'live.main.text', params: { city: 'Eastern Great Lakes · United States', country: 'United States' } });
    expect(notifItemText(live('detroit'), 'es').params.city).toBe('Grandes Lagos (este) · Estados Unidos');
    expect(notifItemText(live('detroit'), 'fr').params.city).toBe('Grands Lacs (est) · États-Unis');
    const us = getData().countriesByIso.get('US')!.name.uk;
    expect(notifItemText(live('detroit'), 'uk').params.city).toBe(`Великі озера-схід · ${us}`);
    expect(notifItemText(live('new-york'), 'uk').params.city).toBe(`Нью-Йорк · ${us}`);
    expect(notifItemText(live('detroit', { class: 'tv' }), 'en').params.place).toBe('Eastern Great Lakes · United States');
    expect(notifItemText(stamp('detroit'), 'en').params.country).toBe('Eastern Great Lakes · United States');
    expect(notifItemText(stamp('new-york'), 'uk').params).toEqual({ city: 'Нью-Йорк', country: `Нью-Йорк · ${us}` });
  });

  it('кілька поясів: місто трансляції й країна; один пояс - без змін', () => {
    const concepcion = { uk: 'Консепсьйон', en: 'Concepción', es: 'Concepción', fr: 'Concepción' };
    expect(notifItemText(live('santiago', { class: 'tv', city: concepcion }), 'en').params.place).toBe('Concepción · Chile');
    expect(notifItemText(live('santiago'), 'uk').params.city).toBe('Сантьяго · Чилі');
    expect(notifItemText(live('rome'), 'en').params.city).toBe('Italy');
    expect(notifItemText(stamp('rome'), 'uk').params.country).toBe('Італія');
  });
});

describe('тексти сповіщень з даних', () => {
  it('pay і account: тексти за зміною й причиною', async () => {
    const st = useNotifStore.getState();
    st.push({ id: 'pay:2027:o1:paid', kind: 'pay', params: { change: 'paid', orderId: 'o1' }, href: '/pass/' });
    st.push({ id: 'pay:2027:o2:refund-started', kind: 'pay', params: { change: 'refund-started', reason: 'mismatch', orderId: 'o2' }, href: '/pass/' });
    st.push({ id: 'pay:2027:o3:refund-started', kind: 'pay', params: { change: 'refund-started', reason: 'dispute', orderId: 'o3' }, href: '/pass/' });
    st.push({ id: 'account:2027:setup', kind: 'account', params: { action: 'setup' }, href: '/account/' });
    wrap(<NotificationsBody onSettings={() => undefined} />);
    expect(await screen.findByText('Оплату зараховано, пас активний')).toBeTruthy();
    expect(screen.getByText('Налаштуй акаунт')).toBeTruthy();
    expect(screen.getByText(messages.notif.items.pay['refund-started'].mismatch.text)).toBeTruthy();
    expect(screen.getByText(messages.notif.items.pay['refund-started'].other.text)).toBeTruthy();
  });

  it('невідома подія — загальний текст виду', async () => {
    useNotifStore.getState().push({ id: 'live:2027:zz', kind: 'live', params: { eventId: 'nope', flagCode: 'ZZ', midnight: 0 }, href: '/' });
    wrap(<NotificationsBody onSettings={() => undefined} />);
    expect(await screen.findByText(messages.notif.items.live.generic.title)).toBeTruthy();
  });
});

describe('відповідь у чаті — звичайний текст (AC-56)', () => {
  it('<img onerror> у нік і тексті відповіді виводиться буквально, без елементів і посилань', async () => {
    const evil = '<img src=x onerror="window.__xss=1">';
    useNotifStore.getState().push({ id: 'reply:2027:m9', kind: 'reply', params: { messageId: 'm9', nick: evil, text: evil }, href: '/' });
    const { container } = wrap(<NotificationsBody onSettings={() => undefined} />);
    expect((await screen.findAllByText(/<img src=x onerror/)).length).toBeGreaterThan(0);
    expect(container.querySelector('img')).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });
});
