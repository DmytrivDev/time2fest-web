/** SPEC-19 AC-21…AC-21c, AC-26, AC-27a, NFR-9: вхід у самій картці оформлення пасу (Google чи пошта → код), потім згоди й оплата. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassBuy } from '@/components/pass/PassBuy';
import { GOOGLE_DELAY_MS } from '@/lib/auth/sim';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';
import { useTestControls } from '@/stores/testControls';
import { grantTestPass } from '@/tests/unit/_support/pass';
import { renderWithApp } from '../_support/render';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

const props = { onDone: vi.fn() };

beforeEach(() => {
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
  useTestControls.getState().setGoogleCancelled(false);
});
afterEach(() => vi.useRealTimers());

async function signInByCode(email: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
  const field = await screen.findByRole('textbox', { name: 'Код із листа' });
  const code = useAuthStore.getState().code!.code;
  await act(async () => {
    fireEvent.change(field, { target: { value: code } });
  });
}

describe('картка без входу', () => {
  it('Google й пошта; без згод, «Оформити пас» і гостьової підказки (AC-21, AC-27a)', () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    expect(screen.getByRole('heading', { name: 'Увійди, щоб оформити пас' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отримати код' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Оформити пас/ })).toBeNull();
    expect(document.body).not.toHaveTextContent('Сюди прийде квитанція');
    expect(document.body).not.toHaveTextContent('На цю адресу пас уже оформлено');
  });

  it('вікно (stream): ті самі кроки входу', () => {
    renderWithApp(<PassBuy variant="stream" {...props} />);
    expect(screen.getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('помилка пошти: рядок під полем, поле позначене, код не надсилається', () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'olena@example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Перевір email');
    expect(screen.getByRole('textbox', { name: 'Email' })).toHaveAttribute('aria-invalid', 'true');
    expect(useAuthStore.getState().code).toBeNull();
  });

  it('порядок клавіатури: Google, потім поле пошти, потім «Отримати код»', () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    const root = document.querySelector('[data-row="card-sign-in"]')!;
    const items = [...root.querySelectorAll<HTMLElement>('button, input')];
    const google = items.findIndex((el) => el.textContent === 'Продовжити з Google');
    const field = items.findIndex((el) => el.tagName === 'INPUT');
    const send = items.findIndex((el) => el.getAttribute('data-action') === 'send-code');
    expect(google).toBeGreaterThanOrEqual(0);
    expect(field).toBeGreaterThan(google);
    expect(send).toBeGreaterThan(field);
  });
});

describe('вхід кодом у картці (AC-21a)', () => {
  it('пошта, крок коду в тій же картці, далі згоди й «Оформити пас» без перезавантаження', async () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    await signInByCode('olena@example.com');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Оформити на свій акаунт' })).toBeInTheDocument());
    expect(useAuthStore.getState().user?.email).toBe('olena@example.com');
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Оформити пас — $7' })).toBeInTheDocument();
    expect(document.querySelector('[data-row="account"]')).toHaveTextContent('olena@example.com');
  });

  it('«Змінити пошту» на кроці коду повертає до поля пошти', async () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'olena@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
    await screen.findByRole('textbox', { name: 'Код із листа' });
    fireEvent.click(screen.getByRole('button', { name: /Змінити пошту/ }));
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
  });

  it('акаунт із пасом після входу: «Твій пас уже діє», а не оплата (AC-21c)', async () => {
    useAuthStore.setState({ accounts: ['olena@example.com'], passes: { 'olena@example.com': 1 } });
    renderWithApp(<PassBuy variant="page" {...props} />);
    await signInByCode('olena@example.com');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Твій пас уже діє' })).toBeInTheDocument());
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('Google у картці (AC-21b)', () => {
  it('«Продовжити з Google»: лише вхід, без автооплати; далі форма того, хто увійшов', async () => {
    vi.useFakeTimers();
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Продовжити з Google' }));
    expect(usePassStore.getState().phase).toBe('google');
    await act(async () => vi.advanceTimersByTime(GOOGLE_DELAY_MS));
    expect(useAuthStore.getState().user?.via).toBe('google');
    expect(usePassStore.getState().phase).toBe('form');
    expect(usePassStore.getState().clientId).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Оформити на свій акаунт' })).toBeInTheDocument();
  });

  it('скасовано в Google: рядок помилки, поля входу лишаються', async () => {
    vi.useFakeTimers();
    useTestControls.getState().setGoogleCancelled(true);
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Продовжити з Google' }));
    await act(async () => vi.advanceTimersByTime(GOOGLE_DELAY_MS));
    expect(screen.getByText(/Вхід через Google не завершено/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
  });
});

describe('«Увійти кодом» біля пасу пристрою: крок коду в картці', () => {
  it('код надіслано, поле коду на місці, без переходу на сторінку входу', async () => {
    useAuthStore.getState().grantDevicePass('olena@example.com', 1);
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Увійти кодом' }));
    expect(await screen.findByRole('textbox', { name: 'Код із листа' })).toBeInTheDocument();
    expect(useAuthStore.getState().code?.email).toBe('olena@example.com');
  });
});

describe('«Пас уже є» без нової оплати', () => {
  it('акаунт з пасом: картка показує наявний стан', () => {
    grantTestPass();
    renderWithApp(<PassBuy variant="page" {...props} />);
    expect(screen.getByRole('heading', { name: 'Твій пас уже діє' })).toBeInTheDocument();
  });
});

describe('рядки (AC-27a, NFR-8)', () => {
  const GUEST_KEYS = ['emailHint', 'emailHintStream', 'emailEmpty', 'emailInvalid', 'emailNoDomain', 'google', 'or', 'haveAccount', 'signIn', 'googleWait', 'googleFailed', 'paidTitle', 'paidText', 'paidHint', 'paidSend'];
  it('гостьових ключів `pass.buy.*` немає в жодній мові, заголовок картки є', () => {
    for (const m of [uk, en, es, fr]) {
      for (const k of GUEST_KEYS) expect(m.pass.buy).not.toHaveProperty(k);
      expect(typeof m.pass.buy.titleGuest).toBe('string');
    }
    expect(uk.pass.buy.titleGuest).toBe('Увійди, щоб оформити пас');
  });
});
