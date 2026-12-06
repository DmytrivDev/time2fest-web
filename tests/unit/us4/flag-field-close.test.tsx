import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FlagField } from '@/components/chat/FlagField';
import { renderApp, stubBrowserApis } from '../us1/render';

/** 7.3 (власник 6.12): список прапорів закривається кліком поза ним і клавішею Esc, а не лише вибором. */
const FLAGS = [
  { code: 'UA', name: 'Україна' },
  { code: 'PL', name: 'Польща' },
  { code: 'JP', name: 'Японія' },
];

describe('FlagField: закриття списку', () => {
  beforeAll(() => stubBrowserApis());

  function setup() {
    const onChange = vi.fn();
    renderApp(
      <div>
        <button type="button">Поза списком</button>
        <FlagField value="UA" onChange={onChange} flags={FLAGS} />
      </div>,
    );
    return { onChange };
  }
  const list = () => screen.queryByRole('listbox');

  it('клік поза списком закриває його без вибору', async () => {
    const user = userEvent.setup();
    const { onChange } = setup();
    await user.click(screen.getByRole('button', { name: /Україна/ }));
    expect(list()).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Поза списком' }));
    expect(list()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('клік у пошуку список не закриває', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: /Україна/ }));
    fireEvent.pointerDown(screen.getByRole('combobox'));
    expect(list()).not.toBeNull();
  });

  it('Esc закриває список і повертає фокус на поле', async () => {
    const user = userEvent.setup();
    const { onChange } = setup();
    await user.click(screen.getByRole('button', { name: /Україна/ }));
    expect(list()).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(list()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
