/**
 * SPEC-15 W43/W45: `announcement`, `time-pending`, видалений автор (AC-46, AC-47, AC-48, NFR-6); підписи — 4 мовами.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Message, type MessageLookup } from '@/components/chat/parts/Message';
import { getData } from '@/lib/data/load';
import type { ChatMessage } from '@/lib/data/types';
import uk from '@/messages/uk.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';

afterEach(cleanup);

const LOCALES = {
  uk: { messages: uk, caption: 'Time2Fest · оголошення', pending: (c: string) => `${c} · час уточнюється` },
  en: { messages: en, caption: 'Time2Fest · announcement', pending: (c: string) => `${c} · time to be confirmed` },
  es: { messages: es, caption: 'Time2Fest · anuncio', pending: (c: string) => `${c} · hora por confirmar` },
  fr: { messages: fr, caption: 'Time2Fest · annonce', pending: (c: string) => `${c} · heure à confirmer` },
} as const;

const data = getData();
const event = data.events.find((e) => data.countriesByIso.get(e.countryIso))!;
const countryName = data.countriesByIso.get(event.countryIso)!.name.uk;
const lookup: MessageLookup = { country: (iso) => data.countriesByIso.get(iso) };

const base = { id: 'm1', room: 'world' as const, createdAt: Date.parse('2027-01-01T00:20:00Z'), moderation: 'ok' as const };
const announcement = (text: string): ChatMessage => ({ ...base, kind: 'system', system: { kind: 'announcement', text } });
const pending = (eventId: string): ChatMessage => ({ ...base, id: 'm2', kind: 'system', system: { kind: 'time-pending', eventId } });

function view(ui: ReactElement, locale: keyof typeof LOCALES = 'uk') {
  return render(
    <NextIntlClientProvider locale={locale} messages={LOCALES[locale].messages as never} onError={() => {}}>
      <ol>{ui}</ol>
    </NextIntlClientProvider>,
  );
}

describe('announcement (AC-46)', () => {
  for (const [lang, row] of Object.entries(LOCALES)) {
    it(`${lang}: підпис, значок, рамка; без автора, реакцій і меню`, () => {
      const { container } = view(
        <Message message={announcement('Трансляція зсунулась')} onOpenMenu={vi.fn()} onReact={vi.fn()} />,
        lang as keyof typeof LOCALES,
      );
      const li = container.querySelector('li[data-system="announcement"]') as HTMLElement;
      // Погоджений стан №6: шапка «Time2Fest» + «· оголошення» (приглушено), текст — `text-chat`.
      const head = li.firstElementChild as HTMLElement;
      // Як у макеті: «Time2Fest» і «· …» — окремі елементи флексу, проміжок дає `gap`.
      expect(head.textContent).toBe(row.caption.replace(' · ', '· '));
      expect(head).toHaveClass('font-bold', 'text-highlight');
      expect(head.querySelector('span.font-medium.text-text-muted')?.textContent).toBe(`· ${row.caption.split(' · ')[1]}`);
      expect(li).toHaveClass('border', 'border-highlight', 'bg-highlight-tint', 'rounded-md');
      expect(li.querySelector('p.t2f-msg-text.text-chat')?.textContent).toBe('Трансляція зсунулась');
      expect(head.querySelector('.t2f-sys-mark[role="img"]')).not.toBeNull();
      expect(li.querySelector('button')).toBeNull();
      expect(li.querySelector('[data-chat-author]')).toBeNull();
    });
  }

  it('текст — літерально, без розмітки й автопосилань (NFR-6)', () => {
    const { container } = view(<Message message={announcement('<b>x</b> https://a.b')} />);
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('<b>x</b> https://a.b')).toBeInTheDocument();
  });
});

describe('time-pending (AC-47)', () => {
  for (const [lang, row] of Object.entries(LOCALES)) {
    it(`${lang}: країна · підпис`, () => {
      view(<Message message={pending(event.id)} lookup={lookup} />, lang as keyof typeof LOCALES);
      expect(screen.getByText(row.pending(countryName))).toBeInTheDocument();
    });
  }

  it('невідома подія — нічого не малює', () => {
    const { container } = view(<Message message={pending('no-such-event')} lookup={lookup} />);
    expect(container.querySelector('li')).toBeNull();
  });
});

describe('видалений автор (AC-48)', () => {
  const regular: ChatMessage = {
    ...base,
    id: 'm3',
    kind: 'regular',
    text: 'Привіт',
    author: { id: 'u1', nick: 'Аміра', flagCode: 'CA', badges: ['pass'], deleted: true },
  };

  it('слово замість ніка, без прапора, клік нічого не відкриває', async () => {
    const onAuthorOpen = vi.fn();
    const { container } = view(<Message message={regular} onAuthorOpen={onAuthorOpen} />);
    expect(screen.getByText('видалений')).toBeInTheDocument();
    expect(screen.queryByText('Аміра')).toBeNull();
    expect(container.querySelector('[data-chat-author]')).toBeNull();
    expect(container.querySelector('[data-flag], .t2f-flag')).toBeNull();
    await userEvent.setup().click(container.querySelector('li') as HTMLElement);
    expect(onAuthorOpen).not.toHaveBeenCalled();
  });
});
