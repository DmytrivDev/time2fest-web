/**
 * «Пас у подарунок» on the pass page (SPEC-26, owner 2026-12-19): 4 steps with icons and «Купити в подарунок», which
 * switches the buy card to the gift mode (also after a just-paid pass or gift); the howto window shows the same steps.
 */
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { GiftSection, GiftSteps } from '@/components/gift/GiftSection';
import uk from '@/messages/uk.json';
import { usePassStore } from '@/stores/pass';
import { renderWithApp } from '../_support/render';

describe('«Пас у подарунок» section', () => {
  beforeEach(() => usePassStore.getState().reset());

  it('has the title, 4 steps and the button that opens the card in the gift mode', () => {
    renderWithApp(<GiftSection />);
    const section = screen.getByRole('region', { name: uk.gift.section.title });
    const steps = within(section).getAllByRole('listitem');
    expect(steps).toHaveLength(4);
    expect(steps[0]!.textContent).toContain(uk.gift.steps.s1t);
    expect(steps[3]!.textContent).toContain(uk.gift.steps.s4);
    expect(usePassStore.getState().mode).toBe('self');
    fireEvent.click(within(section).getByRole('button', { name: uk.gift.section.cta }));
    expect(usePassStore.getState().mode).toBe('gift');
  });

  it('after a paid gift the button starts a new gift form', () => {
    usePassStore.setState({ phase: 'giftReady', mode: 'gift' });
    renderWithApp(<GiftSection />);
    fireEvent.click(screen.getByRole('button', { name: uk.gift.section.cta }));
    expect(usePassStore.getState().phase).not.toBe('giftReady');
    expect(usePassStore.getState().mode).toBe('gift');
  });

  it('the howto window uses the same steps (one version of the text)', () => {
    renderWithApp(<GiftSteps compact />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      [1, 2, 3, 4].map(
        (n) => `${n}. ${uk.gift.steps[`s${n}t` as 's1t']}${uk.gift.steps[`s${n}` as 's1']}`,
      ),
    );
  });
});
