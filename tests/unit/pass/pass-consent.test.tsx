/** AC-50, NFR-8, NFR-9: дві галочки перед оплатою — дослівні тексти, кнопка неактивна до обох, згода йде в `start`. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth';
import { PassBuy } from '@/components/pass/PassBuy';
import { LEGAL_TEXT_VERSIONS } from '@/lib/api/contracts/checkout';
import { getService } from '@/lib/api/services';
import { usePassStore } from '@/stores/pass';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import { renderWithApp } from '../_support/render';

const props = {};
const AGE = { uk: 'Мені 18 або більше років.', en: 'I am 18 or older.', es: 'Tengo 18 años o más.', fr: 'J’ai 18 ans ou plus.' };
const SUPPLY_UK = /Я прошу почати надання паса негайно/;

describe('форма пасу: згоди', () => {
  beforeEach(() => {
    usePassStore.getState().reset();
    // Згоди й оплата — лише для того, хто увійшов (SPEC-19).
    useAuthStore.setState({ user: null, accounts: [], code: null, devicePass: null, sends: [], passes: {} });
    useAuthStore.getState().signInVerified('olena@example.com', Date.now());
  });

  it('дві галочки з підписами; «Оплатити» неактивна, доки не відмічено обидві; опис — через aria-describedby', async () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    const age = screen.getByRole('checkbox', { name: AGE.uk });
    const supply = screen.getByRole('checkbox', { name: SUPPLY_UK });
    const pay = () => screen.getByRole('button', { name: 'Оформити пас — $7' });
    await waitFor(() => expect(usePassStore.getState().priceVersion).toBe(1));
    expect(pay()).toHaveAttribute('aria-disabled', 'true');
    const hint = age.getAttribute('aria-describedby')!;
    expect(supply).toHaveAttribute('aria-describedby', hint);
    expect(document.getElementById(hint)).toHaveTextContent('Щоб оплатити, познач обидві галочки.');
    fireEvent.click(age);
    expect(pay()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(supply);
    expect(pay()).not.toHaveAttribute('aria-disabled');
    fireEvent.click(age);
    expect(pay()).toHaveAttribute('aria-disabled', 'true');
  });

  it('клік по неактивній кнопці не починає оплату', async () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    renderWithApp(<PassBuy variant="page" {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Оформити пас — $7' }));
    expect(start).not.toHaveBeenCalled();
  });

  it('обидві галочки: `start` отримує згоду з останньою редакцією і версію ціни зі знімка', async () => {
    const start = vi.spyOn(getService('checkout'), 'start');
    renderWithApp(<PassBuy variant="page" {...props} />);
    await waitFor(() => expect(usePassStore.getState().priceVersion).toBe(1));
    fireEvent.click(screen.getByRole('checkbox', { name: AGE.uk }));
    fireEvent.click(screen.getByRole('checkbox', { name: SUPPLY_UK }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Оформити пас — $7' }));
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0]![0]).toMatchObject({
      priceVersion: 1,
      consent: { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1) },
    });
  });

  it('під галочками — посилання на Умови й «Оплату й повернення»', () => {
    renderWithApp(<PassBuy variant="page" {...props} />);
    const row = document.querySelector('[data-row="fine-print"]')!;
    expect(row.querySelector('a[href="/uk/terms/"]')).toHaveTextContent('Умовами');
    expect(row.querySelector('a[href^="/refunds"]')).toHaveTextContent('Оплатою й поверненням');
  });

  it('тексти затверджених згод — дослівно в чотирьох мовах (редакція 2026-12-03)', () => {
    expect(uk.pass.buy.consentAge).toBe(AGE.uk);
    expect(en.pass.buy.consentAge).toBe(AGE.en);
    expect(es.pass.buy.consentAge).toBe(AGE.es);
    expect(fr.pass.buy.consentAge).toBe(AGE.fr);
    expect(uk.pass.buy.consentImmediate).toMatch(/^Я прошу почати надання паса негайно й визнаю, що з початком надання втрачаю право відмовитися від договору протягом 14 днів/);
    expect(en.pass.buy.consentImmediate).toMatch(/lose my 14-day right to withdraw from the contract \(EU\/EEA and UK consumers\)\.$/);
    expect(es.pass.buy.consentImmediate).toMatch(/pierdo el derecho a desistir del contrato en 14 días/);
    expect(fr.pass.buy.consentImmediate).toMatch(/je perds mon droit de rétractation de 14 jours/);
  });

  it('нові ключі є в усіх чотирьох мовах', () => {
    for (const k of ['consentAge', 'consentImmediate', 'consentNote', 'consentNeeded', 'consentGroup', 'priceChanged'] as const) {
      for (const m of [uk, en, es, fr]) expect(typeof m.pass.buy[k]).toBe('string');
    }
  });
});
