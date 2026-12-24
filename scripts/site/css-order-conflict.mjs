// Can the order of two CSS modules change the look of one element? Used by `compareCssContent` (demo-unchanged):
// a flipped module pair on an element fails only when a rule of each module can both apply to that element and
// declare a conflicting property with equal importance and equal specificity (or in different @layer contexts).
// Anything this file cannot parse or prove harmless counts as a conflict.

/**
 * Structured rules of a stylesheet, in the same order and with the same `text` as `cssRules`:
 * `{ text, ctx: string[] (enclosing preludes, outermost first), sel: string | null, body: string | null }`.
 * `sel`/`body` are null for top-level statements (`@import ...;`).
 */
export function cssRuleParts(css) {
  const out = [];
  const stack = [];
  let buf = '';
  const clean = (s) => s.replace(/\s+/g, ' ').trim();
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') {
      stack.push(clean(buf));
      buf = '';
    } else if (ch === '}') {
      const sel = stack.pop() ?? '';
      if (buf.trim()) out.push({ text: [...stack, sel].join(' ') + '{' + clean(buf) + '}', ctx: [...stack], sel, body: clean(buf) });
      buf = '';
    } else if (ch === ';' && !stack.length) {
      if (buf.trim()) out.push({ text: clean(buf) + ';', ctx: [], sel: null, body: null });
      buf = '';
    } else buf += ch;
  }
  return out;
}

// ---------- splitting ----------

/** Split at top-level `sep` (outside (), [] and quotes). Returns null on unbalanced input. */
function splitTop(s, sep) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && i + 1 < s.length) cur += s[++i];
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\' && i + 1 < s.length) {
      cur += ch + s[++i];
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') {
      depth--;
      if (depth < 0) return null;
    } else if (ch === sep && depth === 0) {
      parts.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (depth !== 0 || quote) return null;
  parts.push(cur);
  return parts;
}

/** Declarations of a rule body: `[{ prop, important }]`, or null when any declaration can't be read. */
export function parseDeclarations(body) {
  const parts = splitTop(body, ';');
  if (!parts) return null;
  const out = [];
  for (const raw of parts) {
    const d = raw.trim();
    if (!d) continue;
    const m = /^(--[A-Za-z0-9_-]*|-?[A-Za-z][A-Za-z0-9-]*)\s*:([\s\S]*)$/.exec(d);
    if (!m) return null;
    const value = m[2].trim();
    const important = /!\s*important\s*$/i.test(value);
    if (!important && /!/.test(value.replace(/"[^"]*"|'[^']*'/g, ''))) return null;
    out.push({ prop: m[1].startsWith('--') ? m[1] : m[1].toLowerCase(), important, value });
  }
  return out;
}

// ---------- selectors and specificity ----------

const IDENT = /^-?(?:[A-Za-z_\u00A0-\uFFFF]|\\[\s\S]|-)(?:[A-Za-z0-9_\u00A0-\uFFFF-]|\\[\s\S])*/;
const LEGACY_PSEUDO_ELEMENTS = new Set(['before', 'after', 'first-line', 'first-letter']);
const LIST_PSEUDOS = new Set(['is', 'matches', 'not', 'has', '-webkit-any', '-moz-any']);
const UNSUPPORTED_PSEUDOS = new Set(['host', 'host-context', 'global', 'local', 'deep', 'slotted', 'part', 'state']);

const addSpec = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cmpSpec = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const unescape = (s) => s.replace(/\\([\s\S])/g, '$1');

/** Read a balanced `( ... )` starting at s[i] === '('. Returns [inner, nextIndex] or null. */
function readParens(s, i) {
  let depth = 0;
  let quote = '';
  for (let j = i; j < s.length; j++) {
    const ch = s[j];
    if (quote) {
      if (ch === '\\') j++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '\\') j++;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return [s.slice(i + 1, j), j + 1];
  }
  return null;
}

/** Max specificity of a selector list (for :is/:not/:has); null if any selector can't be parsed. */
function listSpecificity(list, relative) {
  const parts = splitTop(list, ',');
  if (!parts) return null;
  let best = null;
  for (const p of parts) {
    const sel = parseSelector(p, relative);
    if (!sel) return null;
    if (!best || cmpSpec(sel.spec, best) > 0) best = sel.spec;
  }
  return best;
}

/**
 * Parse one complex selector. Returns `{ spec: [ids, classes, elements], subject: { type, classes, pseudoElement } }`
 * or null when it can't be read confidently. `relative` allows a leading combinator (inside :has()).
 */
export function parseSelector(input, relative = false) {
  const s = input.trim();
  if (!s) return null;
  let i = 0;
  let spec = [0, 0, 0];
  let compound = null;
  let compounds = 0;
  const ws = () => {
    while (i < s.length && /\s/.test(s[i])) i++;
  };
  if (relative && /[>+~]/.test(s[0])) {
    i++;
    ws();
  }
  while (i < s.length) {
    // one compound
    compound = { type: null, classes: [], pseudoElement: null };
    const start = i;
    while (i < s.length && !/[\s>+~,]/.test(s[i])) {
      const ch = s[i];
      if (ch === '*') {
        if (i !== start) return null;
        compound.type = '*';
        i++;
      } else if (ch === '.' || ch === '#') {
        const m = IDENT.exec(s.slice(i + 1));
        if (!m) return null;
        if (ch === '.') {
          compound.classes.push(unescape(m[0]));
          spec = addSpec(spec, [0, 1, 0]);
        } else spec = addSpec(spec, [1, 0, 0]);
        i += 1 + m[0].length;
      } else if (ch === '[') {
        let j = i + 1;
        let quote = '';
        for (; j < s.length; j++) {
          if (quote) {
            if (s[j] === '\\') j++;
            else if (s[j] === quote) quote = '';
          } else if (s[j] === '\\') j++;
          else if (s[j] === '"' || s[j] === "'") quote = s[j];
          else if (s[j] === ']') break;
          else if (s[j] === '[') return null;
        }
        if (j >= s.length) return null;
        const inner = s.slice(i + 1, j);
        if (!/^\s*-?[A-Za-z_][A-Za-z0-9_-]*\s*(?:[~|^$*]?=\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s"'\]]+)\s*(?:[is]\s*)?)?$/.test(inner)) return null;
        spec = addSpec(spec, [0, 1, 0]);
        i = j + 1;
      } else if (ch === ':') {
        const element = s[i + 1] === ':';
        i += element ? 2 : 1;
        const m = IDENT.exec(s.slice(i));
        if (!m) return null;
        const name = m[0].toLowerCase();
        i += m[0].length;
        let args = null;
        if (s[i] === '(') {
          const r = readParens(s, i);
          if (!r) return null;
          [args, i] = r;
        }
        if (element || (LEGACY_PSEUDO_ELEMENTS.has(name) && args === null)) {
          if (args !== null || compound.pseudoElement) return null;
          compound.pseudoElement = name;
          spec = addSpec(spec, [0, 0, 1]);
          continue;
        }
        if (compound.pseudoElement && !/^(hover|focus|focus-visible|active)$/.test(name)) return null;
        if (UNSUPPORTED_PSEUDOS.has(name)) return null;
        if (name === 'where') {
          if (args === null || listSpecificity(args, false) === null) return null;
        } else if (LIST_PSEUDOS.has(name)) {
          if (args === null) return null;
          const sp = listSpecificity(args, name === 'has');
          if (!sp) return null;
          spec = addSpec(spec, sp);
        } else if (name === 'nth-child' || name === 'nth-last-child') {
          if (args === null) return null;
          const of = /^([\s\S]*?)\s+of\s+([\s\S]+)$/.exec(args);
          let sp = [0, 1, 0];
          if (of) {
            const inner = listSpecificity(of[2], false);
            if (!inner) return null;
            sp = addSpec(sp, inner);
          }
          spec = addSpec(spec, sp);
        } else spec = addSpec(spec, [0, 1, 0]);
      } else {
        const m = i === start ? IDENT.exec(s.slice(i)) : null;
        if (!m || s[i + m[0].length] === '|') return null;
        compound.type = unescape(m[0]).toLowerCase();
        spec = addSpec(spec, [0, 0, 1]);
        i += m[0].length;
      }
    }
    if (i === start) return null;
    compounds++;
    // combinator
    ws();
    if (i >= s.length) break;
    if (s[i] === ',') return null;
    if (compound.pseudoElement) return null; // a pseudo-element can only be in the subject
    if (/[>+~]/.test(s[i])) {
      i++;
      ws();
      if (i >= s.length) return null;
    }
  }
  if (!compounds || !compound) return null;
  return { spec, subject: compound };
}

// ---------- properties ----------

const SIDES = ['top', 'right', 'bottom', 'left'];
const BOX = ['margin', 'padding', 'scroll-margin', 'scroll-padding'];

/** Longhands (physical where it matters) a property may set. Logical properties map to every physical side they may be. */
function expandProperty(p) {
  const set = new Set([p]);
  const add = (...xs) => xs.forEach((x) => set.add(x));
  for (const f of BOX) {
    if (p === f) add(...SIDES.map((x) => `${f}-${x}`));
    if (p === `${f}-block` || p === `${f}-block-start` || p === `${f}-block-end`) add(`${f}-top`, `${f}-bottom`);
    if (p === `${f}-inline` || p === `${f}-inline-start` || p === `${f}-inline-end`) add(`${f}-left`, `${f}-right`);
  }
  if (p === 'inset') add(...SIDES);
  if (/^inset-block(-start|-end)?$/.test(p)) add('top', 'bottom');
  if (/^inset-inline(-start|-end)?$/.test(p)) add('left', 'right');
  // border sides × width/style/color
  const parts = ['width', 'style', 'color'];
  const bm = /^border(?:-(top|right|bottom|left|block|inline)(?:-(start|end))?)?(?:-(width|style|color))?$/.exec(p);
  if (bm) {
    const sides = !bm[1] ? SIDES : bm[1] === 'block' ? ['top', 'bottom'] : bm[1] === 'inline' ? ['left', 'right'] : [bm[1]];
    const which = bm[3] ? [bm[3]] : parts;
    for (const sd of sides) for (const w of which) add(`border-${sd}-${w}`);
    if (p === 'border') add('border-image');
  }
  const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  if (p === 'border-radius' || /^border-(start|end)-(start|end)-radius$/.test(p)) add(...corners.map((c) => `border-${c}-radius`));
  if (p === 'font') add('line-height', 'font-size-adjust', 'font-kerning', 'font-optical-sizing', 'font-feature-settings', 'font-variation-settings');
  if (p === 'background') add('background-position-x', 'background-position-y');
  if (p === 'background-position') add('background-position-x', 'background-position-y');
  if (p === 'grid-area') add('grid-row', 'grid-column');
  if (p === 'grid') add('grid-template', 'grid-auto-flow', 'grid-auto-rows', 'grid-auto-columns');
  if (p === 'gap' || p === 'grid-gap') add('row-gap', 'column-gap', 'grid-row-gap', 'grid-column-gap');
  if (p === 'row-gap' || p === 'grid-row-gap') add('row-gap', 'grid-row-gap');
  if (p === 'column-gap' || p === 'grid-column-gap') add('column-gap', 'grid-column-gap');
  if (p === 'columns') add('column-width', 'column-count');
  if (p === 'place-items') add('align-items', 'justify-items');
  if (p === 'place-content') add('align-content', 'justify-content');
  if (p === 'place-self') add('align-self', 'justify-self');
  if (p === 'overflow-block' || p === 'overflow-inline') add('overflow-x', 'overflow-y');
  if (p === 'inline-size' || p === 'block-size') add('width', 'height');
  if (p === 'min-inline-size' || p === 'min-block-size') add('min-width', 'min-height');
  if (p === 'max-inline-size' || p === 'max-block-size') add('max-width', 'max-height');
  if (p === 'text-decoration') add('text-decoration-thickness');
  return set;
}

const unvendor = (p) => p.replace(/^-(?:webkit|moz|ms|o)-/, '');
// `grid-column-gap` / `grid-row-gap` are gaps, not longhands of `grid-column` / `grid-row` (2026-12-24).
const GRID_GAP = /^grid-(?:column|row)-gap$/;
const GRID_LINE = /^grid-(?:column|row)(?:-start|-end)?$/;
const prefixed = (a, b) =>
  (a.startsWith(b + '-') || b.startsWith(a + '-')) && !(GRID_GAP.test(a) && GRID_LINE.test(b)) && !(GRID_GAP.test(b) && GRID_LINE.test(a));

/** Do two declarations touch the same value? Shorthand vs longhand, overlapping shorthands, logical vs physical. */
export function propertiesConflict(a, b) {
  if (a.startsWith('--') || b.startsWith('--')) return a === b;
  const x = unvendor(a);
  const y = unvendor(b);
  if (x === y || x === 'all' || y === 'all') return true;
  const ex = expandProperty(x);
  const ey = expandProperty(y);
  for (const p of ex) for (const q of ey) if (p === q || prefixed(p, q)) return true;
  return false;
}

// ---------- contexts ----------

const CONDITIONAL = /^@(media|supports|container)\b/i;

/**
 * Read a rule's context. Returns `{ skip }` for rules that never style an element (keyframes, @font-face, ...),
 * `{ layer }` (layer path, '' = unlayered) for style rules, or null when the context can't be read.
 */
function readContext(rule) {
  if (rule.sel === null) return { skip: true };
  if (rule.ctx.some((c) => /^@(-webkit-|-moz-)?keyframes\b/i.test(c))) return { skip: true };
  if (rule.sel.startsWith('@')) {
    return /^@(font-face|property|counter-style|font-palette-values|page|font-feature-values)\b/i.test(rule.sel) ? { skip: true } : null;
  }
  const layers = [];
  for (const c of rule.ctx) {
    if (CONDITIONAL.test(c)) continue;
    const lm = /^@layer\s*([A-Za-z0-9_.-]*)$/i.exec(c);
    if (lm) {
      if (!lm[1]) return { layer: null }; // anonymous layer: never provably the same layer
      layers.push(lm[1]);
      continue;
    }
    return null; // @scope, @starting-style, nested style rules, unknown at-rules
  }
  return { layer: layers.join('.') };
}

// ---------- the check ----------

/**
 * Elements of an HTML page that carry a class: `[{ tag: string | null, classes: string[] }]`.
 * The tag is null when the `class="` is not inside a readable start tag.
 */
export function htmlElements(html) {
  const out = [];
  for (const m of html.matchAll(/class="([^"]*)"/g)) {
    const lt = html.lastIndexOf('<', m.index);
    const gt = html.lastIndexOf('>', m.index);
    const tm = lt > gt ? /^<([A-Za-z][A-Za-z0-9-]*)\s/.exec(html.slice(lt, m.index + 1)) : null;
    out.push({ tag: tm ? tm[1].toLowerCase() : null, classes: m[1].split(/\s+/).filter(Boolean) });
  }
  return out;
}

const short = (s) => (s.length > 80 ? s.slice(0, 77) + '...' : s);

/**
 * Selectors of a rule that may apply to the element, each with its specificity and pseudo-element.
 * Returns null when the rule can't be read (that is a conflict).
 */
function applying(rule, el) {
  const list = splitTop(rule.sel, ',');
  if (!list) return null;
  const out = [];
  for (const raw of list) {
    const sel = parseSelector(raw);
    if (!sel) return null;
    const { type, classes, pseudoElement } = sel.subject;
    if (type && type !== '*' && el.tag && type !== el.tag) continue;
    if (classes.length && !classes.some((c) => el.classes.includes(c))) continue;
    out.push({ text: raw.trim(), spec: sel.spec, pseudoElement });
  }
  return out;
}

/**
 * Can the order of modules `m` and `n` change the outcome for element `el`? `rules` are the structured rules of the
 * page (head build); `posA`/`posB` give the last position of a rule text in the base/head build (undefined if absent).
 * Returns a reason string for the first conflict found, or null when the order provably doesn't matter.
 */
export function orderConflict(m, n, el, rules, posA, posB, prefixesOf) {
  const of = (mod) => rules.filter((r) => prefixesOf(r.text).includes(mod));
  const read = (r) => {
    const ctx = readContext(r);
    if (!ctx) return { bad: `unreadable context of ${short(r.text)}` };
    if (ctx.skip) return null;
    const decls = parseDeclarations(r.body);
    if (!decls) return { bad: `unreadable rule ${short(r.text)}` };
    const sels = applying(r, el);
    return { rule: r, layer: ctx.layer, decls, sels, text: r.text };
  };
  const ra = of(m).map(read).filter(Boolean);
  const rb = of(n).map(read).filter(Boolean);
  for (const x of [...ra, ...rb]) if (x.bad) return x.bad;
  for (const x of ra) {
    for (const y of rb) {
      if (x.text === y.text) continue;
      // the two rules kept their relative order: the cascade between them is the same
      const a1 = posA.get(x.text);
      const a2 = posA.get(y.text);
      const b1 = posB.get(x.text);
      const b2 = posB.get(y.text);
      if (a1 !== undefined && a2 !== undefined && b1 !== undefined && b2 !== undefined && a1 < a2 === b1 < b2) continue;
      for (const dx of x.decls) {
        for (const dy of y.decls) {
          if (!propertiesConflict(dx.prop, dy.prop)) continue;
          if (dx.prop === dy.prop && dx.value === dy.value) continue; // the same value either way
          const prop = dx.prop === dy.prop ? dx.prop : `${dx.prop}/${dy.prop}`;
          // An unreadable selector: we can't tell whether it applies.
          if (x.sels === null || y.sels === null) return `${prop}: unreadable selector in ${short(x.sels === null ? x.text : y.text)}`;
          for (const sx of x.sels) {
            for (const sy of y.sels) {
              if (sx.pseudoElement !== sy.pseudoElement) continue; // different boxes
              const label = `${prop} ${short(sx.text)} vs ${short(sy.text)}`;
              if (x.layer === null || y.layer === null || x.layer !== y.layer) return `${label} (different @layer)`;
              if (dx.important !== dy.important) continue;
              if (cmpSpec(sx.spec, sy.spec) !== 0) continue;
              return label;
            }
          }
        }
      }
    }
  }
  return null;
}
