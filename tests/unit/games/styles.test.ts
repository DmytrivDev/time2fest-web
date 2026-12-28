import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error -- скрипт без типів
import { GEN_FILE, render } from '@/scripts/games/gen-css.mjs';
import { GAMES_CSS, styles } from '@/components/games/styles.gen';

describe('стилі ігор', () => {
  it('styles.gen.ts свіжий: node scripts/games/gen-css.mjs', () => {
    expect(readFileSync(GEN_FILE, 'utf8').replace(/\r\n/g, '\n')).toBe(render());
  });
  it('усі класи - з власною приставкою: чужого на сторінці не зачіпають', () => {
    const classes = [...GAMES_CSS.replace(/\{[^{}]*\}/g, '{}').matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]!);
    expect(classes.length).toBeGreaterThan(100);
    expect(classes.filter((c) => !c.startsWith('t2fg-'))).toEqual([]);
  });
  it('CSS-модулів в іграх немає: збирач розносить їх по сайту', () => {
    const src = readdirSync('components/games').filter((f) => f.endsWith('.tsx')).map((f) => readFileSync(`components/games/${f}`, 'utf8'));
    expect(src.filter((t) => /\.css'/.test(t))).toEqual([]);
    for (const n of Object.keys(styles)) expect(src.some((t) => t.includes(`.${n}`)), `клас ${n} ніде не вжито`).toBe(true);
  });
});
