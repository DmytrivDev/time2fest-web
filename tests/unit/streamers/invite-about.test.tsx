/** Знайомство з Time2Fest на запрошенні стрімера (дизайн власника 2026-12-23): вступ, чотири картки, ролик 16:9. */
import { existsSync, readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { InviteHero, InviteTiles } from '@/components/streamers/InviteAbout';
import { inviteMedia } from '@/lib/scene/inviteMedia';
import { fullSiteMessages } from '@/lib/i18n/messages';
import { prelaunchMessages } from '@/lib/prelaunch/messages';
import uk from '@/messages/uk.json';

/** Тексти саме такі, як у збірці статусу: на сирому `uk.json` назви ключа на кнопці ролика не було видно (24.12). */
const STATUSES = [
  ['до свята', prelaunchMessages('uk')],
  ['на свято', fullSiteMessages('uk', { uk })],
] as const;
const renderWith = (messages: object, ui: ReactElement) =>
  render(
    <NextIntlClientProvider locale="uk" timeZone="UTC" messages={messages as typeof uk}>
      {ui}
    </NextIntlClientProvider>,
  );

const LOCALES = ['uk', 'en', 'es', 'fr'];

describe('знайомство з Time2Fest на запрошенні', () => {
  it('повний сайт: сцени й ролик для стримерів, файли існують; демо - без картинок', () => {
    expect(inviteMedia(false)).toBeUndefined();
    for (const l of LOCALES) {
      const m = inviteMedia(true, l)!;
      expect(m.live).toHaveLength(4);
      expect(m.video?.src).toBe('/media/what/streamer-en-v1/index.m3u8');
      const list = readFileSync(`content/prelaunch${m.video!.src}`, 'utf8');
      const files = [...list.matchAll(/^seg-\d+\.m4s$/gm)].map((x) => x[0]);
      expect(files.length).toBeGreaterThan(1);
      for (const f of ['init.mp4', ...files]) expect(existsSync(`content/prelaunch/media/what/streamer-en-v1/${f}`)).toBe(true);
      for (const x of m.video!.cover!.srcSet!.split(', ')) expect(existsSync(`content/prelaunch${x.split(' ')[0]}`)).toBe(true);
      for (const x of [m.hero, m.count, ...m.live]) expect(existsSync(`content/prelaunch${decodeURIComponent(x.src.split('?')[0]!)}`)).toBe(true);
      for (const c of ['au', 'jp', 'fr']) expect(existsSync(`public/gift/stamp-${c}-${l}.webp`)).toBe(true);
    }
  });

  it('сайт в обох статусах отримує картинки без окремого прапорця (24.12 до свята були порожні рамки)', () => {
    expect(inviteMedia()).toBeDefined();
    expect(readFileSync('app/streamer/page.tsx', 'utf8')).toContain('media={inviteMedia()}');
  });

  it.each(STATUSES)('вступ, чотири картки й кнопка ролика; без медіа сторінка теж ціла: %s', (_, messages) => {
    const { unmount } = renderWith(
      messages,
      <>
        <InviteHero media={inviteMedia(true, 'uk')} />
        <InviteTiles media={inviteMedia(true, 'uk')} />
      </>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Time2Fest - Новий рік по всьому світу' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Переглянути відео про Time2Fest/ })).toBeInTheDocument();
    // До натискання - лише кадр обкладинки: у відео немає джерела.
    expect(document.querySelector('video')).not.toHaveAttribute('src');
    expect(document.querySelector('video')).toHaveAttribute('preload', 'none');
    expect(document.querySelector('button img')).toHaveAttribute('src', '/media/what/streamer-en-v1-poster.webp');
    unmount();
    renderWith(messages, <InviteTiles />);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
