/** Посилання в чаті клікабельні лише в повідомленнях акаунта проєкту (власник 2026-12-31). */
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { messageBody } from '@/components/chat/parts/Message';

const html = (text: string, badges?: string[]) => renderToStaticMarkup(<>{messageBody(text, badges)}</>);

describe('messageBody', () => {
  it('акаунт проєкту: посилання в новій вкладці, крапка в кінці — не частина адреси', () => {
    const out = html('Дивись https://youtu.be/abc?t=1. І time2fest.com!', ['owner']);
    expect(out).toContain('href="https://youtu.be/abc?t=1"');
    expect(out).toContain('href="https://time2fest.com"');
    expect(out.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(2);
    expect(out.replace(/<[^>]+>/g, '')).toBe('Дивись https://youtu.be/abc?t=1. І time2fest.com!');
  });
  it('решта людей — просто текст', () => {
    expect(html('time2fest.com', ['pass'])).not.toContain('<a');
    expect(html('time2fest.com')).not.toContain('<a');
  });
  it('схема лише http(s)', () => expect(html('javascript:alert(1)//x.com', ['owner'])).not.toContain('href="javascript'));
});
