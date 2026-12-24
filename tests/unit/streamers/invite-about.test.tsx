/** Знайомство з Time2Fest на запрошенні стрімера (дизайн власника 2026-12-23): вступ, чотири картки, ролик 16:9. */
import { existsSync, readFileSync } from 'node:fs';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InviteHero, InviteTiles } from '@/components/streamers/InviteAbout';
import { inviteMedia } from '@/lib/scene/inviteMedia';
import { renderWithApp } from '../_support/render';

const LOCALES = ['uk', 'en', 'es', 'fr'];

describe('знайомство з Time2Fest на запрошенні', () => {
  it('повний сайт: сцени й ролик мовою сайту, файли існують; демо - без картинок', () => {
    expect(inviteMedia(false)).toBeUndefined();
    for (const l of LOCALES) {
      const m = inviteMedia(true, l)!;
      expect(m.live).toHaveLength(4);
      expect(m.video?.src).toContain(`/what-${l}-`);
      for (const x of [m.hero, m.count, ...m.live]) expect(existsSync(`content/prelaunch${decodeURIComponent(x.src.split('?')[0]!)}`)).toBe(true);
      for (const c of ['au', 'jp', 'fr']) expect(existsSync(`public/gift/stamp-${c}-${l}.webp`)).toBe(true);
    }
  });

  it('сайт в обох статусах отримує картинки без окремого прапорця (24.12 до свята були порожні рамки)', () => {
    expect(inviteMedia()).toBeDefined();
    expect(readFileSync('app/streamer/page.tsx', 'utf8')).toContain('media={inviteMedia()}');
  });

  it('вступ, чотири картки й кнопка ролика; без медіа сторінка теж ціла', () => {
    const { unmount } = renderWithApp(
      <>
        <InviteHero media={inviteMedia(true, 'uk')} />
        <InviteTiles media={inviteMedia(true, 'uk')} />
      </>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Time2Fest - Новий рік по всьому світу' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(screen.getByRole('button', { name: /Переглянути відео про Time2Fest/ })).toBeInTheDocument();
    unmount();
    renderWithApp(<InviteTiles />);
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
