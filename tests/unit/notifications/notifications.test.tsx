/**
 * Сповіщення (рішення власника 2026-11-09): стор (одне на подію, вимкнені типи, «прочитати все») і вікно (нові / раніше, порожньо).
 * Вікно читає стор через шов (хук → сервіс → адаптер `sim`, `docs/backend/frontend-seam.md`), тож список приходить
 * асинхронно — чекаємо його `findBy…`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsBody, NotifSettings } from '@/components/notifications/NotificationsBody';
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
  useNotifStore.setState({ items: [], seen: [], enabled: true, kinds: { live: true, stamp: true, reply: true, goal: true, streak: true } });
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
