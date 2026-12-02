// @vitest-environment jsdom
/** SPEC-19 AC-26, AC-21b: на передстартовій збірці картка пасу має вхід у собі — без вікна входу, з мовним поверненням. */
import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PassBuy } from '@/components/pass/PassBuy';
import { useAuthStore } from '@/stores/auth';
import { usePassStore } from '@/stores/pass';
import { renderWithApp } from '../_support/render';

// Передстартова збірка підміняє `@/lib/pass/buyLinks` (`resolveAlias`): тут так само.
vi.mock('@/lib/pass/buyLinks', async () => await import('@/lib/prelaunch/noApi/passBuyLinks'));
const authWindow = vi.hoisted(() => ({ opened: vi.fn() }));
vi.mock('@/components/auth/AuthWindow', () => ({ useOpenAuthWindow: () => authWindow.opened }));

beforeEach(() => {
  useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
  usePassStore.getState().reset();
});

describe('картка пасу передстартової збірки', () => {
  it('без входу: Google й пошта в самій картці, без згод; вікно входу не відкривається', () => {
    renderWithApp(<PassBuy variant="page" />);
    expect(screen.getByRole('button', { name: 'Продовжити з Google' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'olena@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отримати код' }));
    expect(authWindow.opened).not.toHaveBeenCalled();
  });

  it('Google повертає на мовну сторінку пасу', async () => {
    window.history.pushState({}, '', '/uk/pass/');
    const { passReturnPath } = await import('@/lib/pass/buyLinks');
    expect(passReturnPath()).toBe('/uk/pass/');
  });
});
