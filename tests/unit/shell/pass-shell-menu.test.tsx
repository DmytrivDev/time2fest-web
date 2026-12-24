/** Меню й сповіщення в `PassShell` на десктопі (власник 2026-12-23): без картки оформлення - бічним вікном поверх, із карткою - на її місці. */
import { fireEvent, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { useContext } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassShell, PassSideContext } from '@/components/pass/PassShell';
import { renderWithApp } from '../_support/render';

const Panel = () => <p data-testid="panel">{useContext(PassSideContext).panel ?? 'картка'}</p>;

// Перше малювання цілої оболонки повільне на завантаженій машині.
describe('PassShell: меню й сповіщення на десктопі', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1024px)', media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['Меню', /^Меню/],
    ['Сповіщення', /^Сповіщення/],
  ])('%s: сторінка без картки оформлення відкриває вікно поверх', (_n, name) => {
    renderWithApp(
      <PassShell passCurrent={false}>
        <Panel />
      </PassShell>,
    );
    fireEvent.click(screen.getAllByRole('button', { name })[0]!);
    expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
    expect(screen.getByTestId('panel')).toHaveTextContent('картка');
  });

  it('сторінка пасу: меню стає на місце картки', () => {
    renderWithApp(
      <PassShell sidePanel>
        <Panel />
      </PassShell>,
    );
    fireEvent.click(screen.getAllByRole('button', { name: /^Меню/ })[0]!);
    expect(screen.queryByRole('dialog', { name: /^Меню/ })).toBeNull();
    expect(screen.getByTestId('panel')).toHaveTextContent('menu');
  });

  it('`sidePanel` має лише сторінка, яка справді малює картку', () => {
    // Каркас паса один на пас, подарунок і запрошення; бічну картку вмикає лише сторінка паса.
    expect(readFileSync('components/site/PassFrame.tsx', 'utf8')).toContain("sidePanel={page === 'pass'}");
    expect(readFileSync('app/pass/page.tsx', 'utf8')).toContain('<PassFrame page="pass">');
  });
});
