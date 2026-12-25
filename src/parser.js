// Finds declarations in a stylesheet, with the @media conditions around them.
import { tokenize } from './tokenizer.js';

const OPEN = new Set(['(', '[']);
const CLOSE = new Set([')', ']']);

const is = (token, value) => token.type === 'delim' && token.value === value;

export function trimTokens(tokens) {
  let a = 0;
  let b = tokens.length;
  while (a < b && tokens[a].type === 'ws') a++;
  while (b > a && tokens[b - 1].type === 'ws') b--;
  return tokens.slice(a, b);
}

/** Source text of a token list, comments dropped and whitespace collapsed. */
export function textOf(css, tokens) {
  return trimTokens(tokens)
    .map((t) => (t.type === 'ws' ? ' ' : css.slice(t.start, t.end)))
    .join('');
}

function stripImportant(tokens) {
  const t = trimTokens(tokens);
  const last = t.at(-1);
  if (last?.type !== 'ident' || last.value.toLowerCase() !== 'important') return t;
  const rest = trimTokens(t.slice(0, -1));
  return rest.length && is(rest.at(-1), '!') ? trimTokens(rest.slice(0, -1)) : t;
}

function locator(css) {
  const lines = [0];
  for (let i = 0; i < css.length; i++) if (css[i] === '\n') lines.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: offset - lines[lo] + 1 };
  };
}

/**
 * Returns [{ prop, value, important, line, column, selector, scope, media }].
 * `scope` names every enclosing block except @media, so two declarations with
 * the same scope compete for the same elements.
 */
export function parseDeclarations(css) {
  const tokens = tokenize(css);
  const locate = locator(css);
  const out = [];
  const stack = []; // enclosing blocks: { selector } or { media } or { other }
  let part = [];
  let depth = 0;
  let braces = 0; // `{}` inside a custom property value

  const isCustomProperty = () => {
    const t = part.filter((x) => x.type !== 'ws');
    return t.length >= 2 && t[0].type === 'ident' && t[0].value.startsWith('--') && is(t[1], ':');
  };
  const flush = () => {
    const t = trimTokens(part);
    part = [];
    depth = 0;
    if (!stack.length || t[0]?.type !== 'ident') return;
    const colon = t.findIndex((x, n) => n > 0 && x.type !== 'ws');
    if (colon === -1 || !is(t[colon], ':')) return;
    const name = t[0].value;
    const raw = trimTokens(t.slice(colon + 1));
    const value = stripImportant(raw);
    out.push({
      prop: name.startsWith('--') ? name : name.toLowerCase(),
      value: textOf(css, value),
      important: value.length < raw.length,
      ...locate(t[0].start),
      selector: stack.findLast((b) => b.selector)?.selector ?? '',
      scope: stack.filter((b) => !b.media).map((b) => b.selector ?? b.other).join(' { '),
      media: stack.filter((b) => b.media).map((b) => b.media),
    });
  };

  for (const token of tokens) {
    if (braces > 0) {
      if (is(token, '{')) braces++;
      if (is(token, '}')) braces--;
      part.push(token);
      continue;
    }
    if (token.type === 'function' || (token.type === 'delim' && OPEN.has(token.value))) {
      depth++;
    } else if (token.type === 'delim' && CLOSE.has(token.value)) {
      depth = Math.max(0, depth - 1);
    } else if (is(token, '}')) {
      // An unclosed "(" must not swallow the rest of the file.
      flush();
      stack.pop();
      continue;
    } else if (depth === 0 && is(token, ';')) {
      flush();
      continue;
    } else if (depth === 0 && is(token, '{')) {
      if (isCustomProperty()) {
        braces = 1;
        part.push(token);
        continue;
      }
      const prelude = trimTokens(part);
      part = [];
      if (prelude[0]?.type !== 'at') stack.push({ selector: textOf(css, prelude) });
      else if (prelude[0].value === 'media') stack.push({ media: textOf(css, prelude.slice(1)) });
      else stack.push({ other: textOf(css, prelude) });
      continue;
    }
    part.push(token);
  }
  flush();
  return out;
}

const WIDTH = String.raw`(\d*\.?\d+)(px|em|rem)`;
const toPx = (n, unit) => Number(n) * (unit === 'px' ? 1 : 16);

/** Reads one media query as a width range. `exact` is false if parts were ignored. */
function readMedia(raw) {
  const query = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  let from = 0;
  let to = Infinity;
  if (/^(only )?print\b/.test(query) && !query.includes(',')) return { from: 1, to: 0, exact: true };
  if (/,|\bnot\b|\bor\b/.test(query)) return { from, to, exact: false };

  const min = (px) => (from = Math.max(from, px));
  const max = (px) => (to = Math.min(to, px));
  const rest = query.replace(/\(([^()]*)\)/g, (whole, body) => {
    const text = body.trim();
    let m;
    if ((m = new RegExp(`^(min|max)-width ?: ?${WIDTH}$`).exec(text))) {
      (m[1] === 'min' ? min : max)(toPx(m[2], m[3]));
    } else if ((m = new RegExp(`^width ?([<>])=? ?${WIDTH}$`).exec(text))) {
      (m[1] === '>' ? min : max)(toPx(m[2], m[3]));
    } else if ((m = new RegExp(`^${WIDTH} ?([<>])=? ?width(?: ?([<>])=? ?${WIDTH})?$`).exec(text))) {
      (m[3] === '<' ? min : max)(toPx(m[1], m[2]));
      if (m[4]) (m[4] === '<' ? max : min)(toPx(m[5], m[6]));
    } else {
      return whole;
    }
    return '';
  });
  return { from, to, exact: /^((only )?(screen|all)\b)?( ?and ?)*$/.test(rest.trim()) };
}

/**
 * Narrows [from, to] to the widths where simple width queries match.
 * Returns null when nothing in the range matches. Anything it cannot read
 * (lists, `not`, `or`, other features) leaves the range as it is.
 */
export function applyMedia(range, conditions) {
  let [from, to] = range;
  for (const m of conditions.map(readMedia)) {
    from = Math.max(from, m.from);
    to = Math.min(to, m.to);
  }
  return from <= to ? [from, to] : null;
}

/**
 * Removes the widths where a later @media rule replaces a declaration.
 * Only cuts from an end of the range, and only for queries read in full.
 */
export function subtractMedia([from, to], conditions) {
  const read = conditions.map(readMedia);
  if (!read.length || read.some((m) => !m.exact)) return [from, to];
  const cutFrom = Math.max(...read.map((m) => m.from));
  const cutTo = Math.min(...read.map((m) => m.to));
  if (cutFrom > cutTo) return [from, to];
  if (cutFrom <= from && cutTo >= to) return null;
  if (cutTo >= to && cutFrom <= to) return [from, Math.ceil(cutFrom) - 1];
  if (cutFrom <= from && cutTo >= from) return [Math.floor(cutTo) + 1, to];
  return [from, to];
}
