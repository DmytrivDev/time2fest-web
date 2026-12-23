import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PassBuy } from '@/components/pass/PassBuy';
import { PassPlaque } from '@/components/account/PassPlaque';
import { renderWithApp } from '../_support/render';

// Стан №9 (SPEC-17 AC-52): сесія з `passRefund`, активного паса немає.
const session = vi.hoisted(() => ({ value: null as unknown }));
vi.mock('@/lib/api/hooks/auth', async (orig) => {
  const real = await orig<typeof import('@/lib/api/hooks/auth')>();
  return { ...real, useSession: () => ({ ready: true, session: session.value }) };
});
vi.mock('@/components/pass/PassWindow', () => ({ useOpenPassWindow: () => () => undefined }));

const base = { user: { id: 'a', email: 'o@example.com', via: 'email', signedInAt: 1 }, hasPass: false, passOn: null, devicePass: null };

describe('плашка паса: повернено (№9)', () => {
  beforeEach(() => {
    session.value = { ...base, passRefund: { status: 'refunded', refundedAt: 5 } };
  });

  it('«неактивна», статус «вимкнено», рядок про повернення, «Оформити» лишається', () => {
    renderWithApp(<PassPlaque hasPass={false} />);
    const plaque = document.querySelector('[data-block="pass-plaque"]')!;
    expect(plaque.getAttribute('data-pass')).toBe('refunded');
    expect(screen.getByText('вимкнено')).toBeTruthy();
    expect(screen.getByText('Оплату повернено, пас вимкнено')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Оформити/ })).toBeTruthy();
    expect(screen.queryByText('Квитанція')).toBeNull();
  });

  it('без повернення — звичайний «неактивний»', () => {
    session.value = { ...base };
    renderWithApp(<PassPlaque hasPass={false} />);
    expect(document.querySelector('[data-block="pass-plaque"]')!.getAttribute('data-pass')).toBe('inactive');
    expect(screen.queryByText('Оплату повернено, пас вимкнено')).toBeNull();
  });

  it('активний пас важить більше за ознаку повернення', () => {
    renderWithApp(<PassPlaque hasPass />);
    expect(document.querySelector('[data-block="pass-plaque"]')!.getAttribute('data-pass')).toBe('active');
  });
});

describe('сторінка паса: повернено (№9)', () => {
  const props = { variant: 'page' as const };

  it('плашка над формою, кнопка оплати лишається, кнопок плашки немає', () => {
    session.value = { ...base, passRefund: { status: 'refunded', refundedAt: 5 } };
    renderWithApp(<PassBuy {...props} />);
    const plaque = document.querySelector('[data-block="pass-plaque"]')!;
    expect(plaque.getAttribute('data-pass')).toBe('refunded');
    expect(screen.getByText('Оплату повернено, пас вимкнено')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Оформити/ })).toBeNull();
    expect(document.querySelector('[data-action="pay"], button.coral, form button')).toBeTruthy();
    expect(document.querySelector('form')!.textContent).toMatch(/Оплатити|\$/);
  });

  it('без входу про повернення не кажемо, навіть коли сервер його прислав', () => {
    session.value = { ...base, user: null, passRefund: { status: 'refunded', refundedAt: 5 } };
    renderWithApp(<PassBuy {...props} />);
    expect(document.querySelector('[data-block="pass-plaque"]')).toBeNull();
    expect(screen.queryByText('Оплату повернено, пас вимкнено')).toBeNull();
  });

  it('без passRefund плашки немає', () => {
    session.value = { ...base };
    renderWithApp(<PassBuy {...props} />);
    expect(document.querySelector('[data-block="pass-plaque"]')).toBeNull();
    expect(screen.queryByText('Оплату повернено, пас вимкнено')).toBeNull();
  });
});
