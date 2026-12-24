/**
 * Сторінка до свята не скидає відступи заголовків і абзаців власним правилом: воно сильніше за класи блоків, тож до свята
 * відступи зникали, а на свято були (запрошення стримера, вхід, пас; власник 2026-12-24). Скидає лише базовий шар.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('каркас сторінки до свята', () => {
  it('не має правила, що обнуляє відступи h1-h3 і p', () => {
    const css = readFileSync('components/prefest/prefest.module.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const bad = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, sel, body]) => /(?:\bh[1-3]|\bp)\b(?![\w-])/.test(sel!.replace(/\.[\w-]+/g, '')) && /margin\s*:\s*0/.test(body!));
    expect(bad.map(([, sel]) => sel!.trim())).toEqual([]);
  });
});
