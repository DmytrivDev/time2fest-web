// @vitest-environment jsdom
/** SPEC-22b паритет D (рядок 22): `/pass/#buy` гортає до оформлення — якір `buy` на картці оформлення, як на time2fest.com. */
import { describe, expect, it } from 'vitest';
import { PassPage } from '@/components/pass/PassPage';
import { renderWithApp } from '../_support/render';

describe('сторінка паса повного сайту', () => {
  it('картка оформлення має id="buy"', () => {
    renderWithApp(<PassPage>{null}</PassPage>);
    const buy = document.getElementById('buy');
    expect(buy).not.toBeNull();
    expect(buy!.getAttribute('data-block')).toBe('pass-buy');
  });
});
