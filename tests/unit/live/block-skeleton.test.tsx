import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import home from '@/components/live/home.module.css';
import { BlockSkeletonTitle } from '@/components/player/BlockSkeleton';

/**
 * Скелетон блоку під плеєром з доком (2026-12-23): ті самі класи, що в справжнього рядка назви (`Caption` варіанта
 * `title`) і ряду дій (`ActionRow`), тож висота збігається за будь-якої ширини й мови — «Зараз і далі» не стрибає.
 */
describe('BlockSkeletonTitle', () => {
  const cls = (html: string, c: string) => html.includes(`class="${c}`) || html.includes(` ${c}"`) || html.includes(` ${c} `);

  it('сітка підпису, рядок назви з кружком прапора 26 px, підпис і ряд дій — класами справжнього блоку', () => {
    const html = renderToString(<BlockSkeletonTitle actions />);
    expect(cls(html, home.caption!)).toBe(true);
    expect(cls(html, home.captionTitleOnly!)).toBe(true);
    expect(cls(html, home.title!)).toBe(true);
    expect(cls(html, home.titleFlag!)).toBe(true);
    expect(cls(html, home.sub!)).toBe(true);
    expect(cls(html, home.actions!)).toBe(true);
    expect(html).toContain('min-h-touch-min');
    expect(html).toMatch(/width:26px;height:26px/);
    expect(html).not.toContain('aria-hidden="false"');
  });

  it('без ряду дій (рядок під плеєром чи `hideActions`) — лише підпис', () => {
    const html = renderToString(<BlockSkeletonTitle actions={false} />);
    expect(cls(html, home.caption!)).toBe(true);
    expect(cls(html, home.actions!)).toBe(false);
  });
});
