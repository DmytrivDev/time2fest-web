// Small ICU MessageFormat tokenizer shared by scripts/i18n/merge.mjs and tests/unit/i18n/catalog-*.test.ts.
// next-intl's parser (@formatjs/icu-messageformat-parser) is a transitive dependency only, so it is not imported here.
// It extracts the "signature" of a message: variables, rich-text tags, plural/select arguments.

/** Flatten a nested catalog to dotted keys. Only string leaves are kept. */
export function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

/** Set a dotted key into a nested object (creates parents). */
export function setNested(obj, dotted, value) {
  const parts = dotted.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const p = parts[i];
    if (typeof cur[p] !== 'object' || cur[p] === null) cur[p] = {};
    cur = cur[p];
  }
  cur[parts[parts.length - 1]] = value;
}

/**
 * Parse one message into a set of signature entries (strings):
 *   arg:<name>   every argument name: {name}, {name, number}, {name, plural|selectordinal|select, ...}
 *   tag:<name>   <name>…</name> or <name/>
 * The argument KIND and the plural categories / select options are not part of the signature: uk has
 * one/few/many/other and grammatical-gender selects that en/es/fr legitimately do not repeat. `other` is required.
 * Throws on unbalanced braces.
 */
export function icuSignature(message) {
  const sig = new Set();
  const errors = [];
  parseText(String(message), 0, false, sig, errors);
  if (errors.length) throw new Error(errors[0]);
  return [...sig].sort();
}

function collectTags(text, sig) {
  for (const m of text.matchAll(/<\/?([A-Za-z][\w-]*)\s*\/?>/g)) sig.add(`tag:${m[1]}`);
}

// Returns the index after the parsed text. inBlock: stop at the unmatched "}".
function parseText(s, start, inBlock, sig, errors) {
  let i = start;
  let plain = '';
  const flush = () => {
    if (plain) collectTags(plain, sig);
    plain = '';
  };
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      // ICU quoting: '' is a literal apostrophe; '{ or '} starts a quoted run until the next '.
      if (s[i + 1] === "'") {
        plain += "'";
        i += 2;
        continue;
      }
      if (s[i + 1] === '{' || s[i + 1] === '}') {
        const end = s.indexOf("'", i + 1);
        if (end === -1) {
          i = s.length;
        } else {
          i = end + 1;
        }
        continue;
      }
      plain += c;
      i += 1;
      continue;
    }
    if (c === '}') {
      if (inBlock) {
        flush();
        return i;
      }
      errors.push(`unbalanced "}" at ${i}`);
      i += 1;
      continue;
    }
    if (c === '{') {
      flush();
      i = parseArgument(s, i, sig, errors);
      continue;
    }
    plain += c;
    i += 1;
  }
  flush();
  if (inBlock) errors.push('unclosed "{"');
  return i;
}

function parseArgument(s, start, sig, errors) {
  // s[start] === '{'
  let i = start + 1;
  const head = readUntil(s, i, [',', '}']);
  const name = head.text.trim();
  i = head.end;
  if (!name) errors.push(`empty argument name at ${start}`);
  if (s[i] === '}') {
    sig.add(`arg:${name}`);
    return i + 1;
  }
  if (i >= s.length) {
    errors.push('unclosed "{"');
    return i;
  }
  // after first comma: type
  const typeRead = readUntil(s, i + 1, [',', '}']);
  const type = typeRead.text.trim();
  i = typeRead.end;
  if (s[i] === '}') {
    // {name, number} / {name, date}
    sig.add(`arg:${name}`);
    return i + 1;
  }
  if (type === 'plural' || type === 'selectordinal' || type === 'select') {
    i += 1; // skip comma
    const keys = [];
    while (i < s.length) {
      while (i < s.length && /\s/.test(s[i])) i += 1;
      if (s[i] === '}') break;
      const kr = readUntil(s, i, ['{', '}']);
      let key = kr.text.trim();
      if (type !== 'select') key = key.replace(/^offset:\s*\d+\s*/, '');
      i = kr.end;
      if (s[i] !== '{') {
        if (key) errors.push(`option "${key}" has no block`);
        break;
      }
      if (key) keys.push(key);
      i = parseText(s, i + 1, true, sig, errors);
      if (s[i] !== '}') break;
      i += 1;
    }
    if (s[i] !== '}') {
      errors.push(`unclosed ${type} argument "${name}"`);
      return i;
    }
    sig.add(`arg:${name}`);
    if (!keys.includes('other')) errors.push(`${type} "${name}" lacks "other"`);
    return i + 1;
  }
  // unknown type with style: skip to closing brace
  const rest = readUntil(s, i, ['}']);
  sig.add(`arg:${name}`);
  return rest.end + 1;
}

function readUntil(s, i, stops) {
  let text = '';
  while (i < s.length && !stops.includes(s[i])) {
    text += s[i];
    i += 1;
  }
  return { text, end: i };
}

/**
 * Compare signatures of a source (uk) and a translation. Returns a list of human-readable problems.
 * argument names and tags must match; plural categories and select options may differ.
 */
export function icuMismatch(source, target) {
  let a;
  let b;
  try {
    a = icuSignature(source);
  } catch (e) {
    return [`source: ${e.message}`];
  }
  try {
    b = icuSignature(target);
  } catch (e) {
    return [`target: ${e.message}`];
  }
  const out = [];
  for (const x of a) if (!b.includes(x)) out.push(`missing ${x}`);
  for (const x of b) if (!a.includes(x)) out.push(`extra ${x}`);
  return out;
}
