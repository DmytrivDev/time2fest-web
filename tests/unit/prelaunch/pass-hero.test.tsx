// @vitest-environment jsdom
/** Сторінка паса передстартового сайту: ціна — міткою біля назви «Новорічний пас», а не окремим рядком (рішення 2026-12-02). */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Hero } from '@/components/pass/PassPageParts';
import { renderWithApp } from '../_support/render';

describe('герой сторінки паса', () => {
  it('priceLabel: ціна міткою в одному рядку з назвою', () => {
    renderWithApp(<Hero active={false} priceLabel />);
    const title = screen.getByRole('heading', { level: 1, name: 'Новорічний пас' });
    const label = title.parentElement!.querySelector('[data-row="price"]');
    expect(label?.textContent).toBe('$7');
    // Окремого рядка з ціною немає: «$7» у герої — лише мітка.
    expect(screen.getAllByText('$7')).toHaveLength(1);
  });

  it('пас активний — замість ціни «Пас активний», мітки ціни немає', () => {
    renderWithApp(<Hero active priceLabel />);
    expect(document.querySelector('[data-row="price"]')).toBeNull();
    expect(document.querySelector('[data-row="active"]')).not.toBeNull();
  });

  it('без priceLabel (сайт свята) — як було: ціна окремим рядком під назвою', () => {
    renderWithApp(<Hero active={false} />);
    expect(document.querySelector('[data-row="price"]')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Новорічний пас' }).parentElement!.textContent).toContain('$7');
  });
});
