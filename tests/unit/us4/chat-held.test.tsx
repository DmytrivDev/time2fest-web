/**
 * SPEC-16 W47/W48/W50: утримане повідомлення (П-ДЗ №8) — вигляд автора, `applyChatEvent`, 4 мови.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Message } from '@/components/chat/parts/Message';
import { applyChatEvent } from '@/lib/api/contracts/chat';
import type { ChatMessage } from '@/lib/data/types';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

afterEach(cleanup);

const author = (isMine: boolean) =>
  ({ id: 'a1', nick: 'Зоряна', flagCode: 'UA', badges: [], isMine }) as unknown as NonNullable<ChatMessage['author']>;
const msg = (over: Partial<ChatMessage>): ChatMessage => ({
  id: 'h1',
  room: 'world',
  kind: 'regular',
  createdAt: 1000,
  moderation: 'held',
  text: 'З Новим роком!',
  author: author(true),
  ...over,
});

function view(m: ChatMessage, locale: 'uk' | 'en' | 'es' | 'fr' = 'uk', onDelete = vi.fn(), onReact = vi.fn()) {
  const all = { uk, en, es, fr };
  const r = render(
    <NextIntlClientProvider locale={locale} messages={all[locale] as never} onError={() => {}}>
      <ol>
        <Message message={m} onDelete={onDelete} onOpenMenu={vi.fn()} onReact={onReact} />
      </ol>
    </NextIntlClientProvider>,
  );
  return { ...r, onDelete, onReact };
}

describe('утримане: вигляд автора', () => {
  it('приглушено, «На перевірці» замість часу, видалити працює', async () => {
    const { container, onDelete } = view(msg({ reactions: { party: { count: 2, mine: false } } as never }));
    const li = container.querySelector('li')!;
    expect(li.getAttribute('data-held')).toBe('true');
    expect(li.querySelector('[data-held-label]')!.textContent).toContain('На перевірці');
    expect(li.querySelector('time')).toBeNull();
    expect(li.querySelector('[data-held-text]')!.className).toContain('opacity-55');
    expect(li.querySelector('[data-row="reactions"]')!.getAttribute('aria-disabled')).toBe('true');
    expect(li.querySelector('button[data-msg-trigger]')).toBeNull();
    await userEvent.click(li.querySelector('[data-msg-delete]')!);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('чуже утримане не показується', () => {
    const { container } = view(msg({ author: author(false) }));
    expect(container.querySelector('li')).toBeNull();
  });

  it.each([
    ['uk', 'На перевірці'],
    ['en', 'Under review'],
    ['es', 'En revisión'],
    ['fr', 'En cours de vérification'],
  ] as const)('%s: позначка', (loc, label) => {
    view(msg({}), loc);
    expect(screen.getByText(label)).toBeTruthy();
  });
});

describe('applyChatEvent: утримане', () => {
  const ok = (id: string, t: number): ChatMessage => msg({ id, createdAt: t, moderation: 'ok', author: author(false) });

  it('випуск: patch з createdAt ставить рядок за часом випуску, один рядок', () => {
    const list = [msg({ id: 'h', createdAt: 100 }), ok('x', 200), ok('y', 300)];
    const out = applyChatEvent(list, { type: 'update', room: 'world', id: 'h', patch: { moderation: 'ok', createdAt: 250 } } as never);
    expect(out.map((m) => m.id)).toEqual(['x', 'h', 'y']);
    expect(out.filter((m) => m.id === 'h')).toHaveLength(1);
    expect(out[1]!.moderation).toBe('ok');
  });

  it('messages з наявним id замінює рядок', () => {
    const list = [msg({ id: 'h', createdAt: 100 }), ok('x', 200)];
    const out = applyChatEvent(list, { type: 'messages', room: 'world', messages: [msg({ id: 'h', createdAt: 300, moderation: 'ok' })] } as never);
    expect(out.map((m) => m.id)).toEqual(['x', 'h']);
    expect(out[1]!.moderation).toBe('ok');
  });

  it('hidden: своє утримане лишається відхиленим (власник 2026-12-29)', () => {
    const list = [msg({ id: 'h' }), ok('x', 200)];
    const out = applyChatEvent(list, { type: 'update', room: 'world', id: 'h', patch: { moderation: 'hidden' } } as never);
    expect(out.map((m) => `${m.id}:${m.moderation}`)).toEqual(['h:hidden', 'x:ok']);
  });
});
