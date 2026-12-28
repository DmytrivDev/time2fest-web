// Стилі ігор → рядок у скрипті ігор: components/games/games.css → components/games/styles.gen.ts.
// Запуск після правки стилів: node scripts/games/gen-css.mjs (свіжість перевіряє tests/unit/games/styles.test.ts).
// Чому не CSS-модуль: збирач зливає малі файли стилів у спільні, і стилі ігор вантажились на кожній сторінці сайту
// (28.12.2026; `scripts/games/isolation.mjs`). Рядок живе у скрипті ігор, тож інші сторінки його не беруть.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import postcss from 'postcss';
import pxtorem from 'postcss-pxtorem';
import config from '../../postcss.config.mjs';

export const CSS_FILE = 'components/games/games.css';
export const GEN_FILE = 'components/games/styles.gen.ts';
const PREFIX = 't2fg-';
/** Властивості, яким Safari потребує префікса (у звичайній збірці їх додає збирач). */
const WEBKIT = new Set(['user-select', 'backdrop-filter']);

export function render(source = readFileSync(CSS_FILE, 'utf8')) {
  const names = new Set();
  const own = (root) => {
    root.walkComments((c) => void c.remove());
    root.walkRules((r) => {
      if (r.parent.type === 'atrule' && r.parent.name.endsWith('keyframes')) return;
      r.selector = r.selector
        .replace(/:global\(([^)]*)\)/g, '$1')
        .replace(/\.([A-Za-z][\w-]*)/g, (_, n) => (names.add(n), `.${PREFIX}${n}`))
        .replace(/\s*\n\s*/g, '');
    });
    root.walkDecls((d) => {
      if (WEBKIT.has(d.prop) && !d.parent.some((x) => x.prop === `-webkit-${d.prop}`)) d.cloneBefore({ prop: `-webkit-${d.prop}` });
    });
  };
  const tight = (root) => {
    root.raws.after = '';
    root.walk((n) => {
      n.raws.before = '';
      if (n.type === 'decl') {
        n.raws.between = ':';
        n.value = n.value.replace(/\s+/g, ' ');
      } else {
        n.raws.between = '';
        n.raws.after = '';
        n.raws.semicolon = false;
      }
    });
  };
  const css = postcss([own, pxtorem(config.plugins['postcss-pxtorem']), tight]).process(source, { from: undefined }).css;
  const map = [...names].sort().map((n) => `  ${/^\w+$/.test(n) ? n : `'${n}'`}: '${PREFIX}${n}',`).join('\n');
  return `// Згенеровано: node scripts/games/gen-css.mjs з components/games/games.css. Руками не правити.\nexport const GAMES_CSS =\n  ${JSON.stringify(css)};\n\n/** Класи ігор. */\nexport const styles = {\n${map}\n} as const;\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(GEN_FILE, render());
  console.log(`${GEN_FILE}: ${readFileSync(GEN_FILE).length} байтів`);
}
