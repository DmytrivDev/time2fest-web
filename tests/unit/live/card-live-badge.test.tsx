import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EventCard } from '@/components/live/EventCard';
import { CAPE_VERDE, LONDON } from '../../../stories/_support/liveFixtures';
import { renderWithApp } from '../_support/render';

/**
 * «Наживо» лише з трансляцією (2026-12-23): картка в плеєрі ефіру без трансляції (Кірітіматі — сцена відліку,
 * «Трансляція уточнюється») мала «Наживо» поруч із «Відлік». Виділення картки в плеєрі (червоний край, `aria-current`) лишається.
 */
describe('EventCard: «Наживо» лише з трансляцією', () => {
  it('у плеєрі без трансляції: без «Наживо» й «В ефірі» (і для зчитувача), картка виділена', () => {
    renderWithApp(<EventCard {...CAPE_VERDE} status="soon" onAir />);
    const card = screen.getByRole('article');
    expect(card.querySelector('[data-variant="live"]')).toBeNull();
    expect(card.textContent).not.toMatch(/Наживо|В ефірі/);
    const link = within(card).getByRole('link');
    expect(link).toHaveAttribute('aria-current', 'true');
    expect(link.className).toMatch(/onAir/);
    expect(link).not.toHaveAccessibleName(/Наживо|В ефірі/);
  });

  it('північ настала, але трансляції немає: теж без «Наживо»', () => {
    renderWithApp(<EventCard {...CAPE_VERDE} status="live" />);
    expect(screen.getByRole('article').querySelector('[data-variant="live"]')).toBeNull();
  });

  it('у плеєрі з трансляцією наживо: «Наживо» і «В ефірі» для зчитувача', () => {
    renderWithApp(<EventCard {...LONDON} status="soon" onAir />);
    const card = screen.getByRole('article');
    expect(within(card).getByText('Наживо')).toBeInTheDocument();
    expect(within(card).getByText('В ефірі')).toHaveClass('sr-only');
    expect(within(card).getByRole('link')).toHaveAttribute('aria-current', 'true');
  });
});
