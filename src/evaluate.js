// Parses a font-size value into a small tree and evaluates it for a given
// viewport and zoom level.
import { tokenize } from './tokenizer.js';
import { trimTokens } from './parser.js';

const ABSOLUTE = { px: 1, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
const FONT = new Set(['rem', 'em', '%']);
const VIEWPORT = /^[sld]?v(w|h|i|b|min|max)$/;

/** The value is valid CSS as far as we know, but this tool cannot evaluate it. */
export class UnsupportedError extends Error {}

export function parseValue(text) {
  const tokens = trimTokens(tokenize(text));
  let pos = 0;

  const peek = () => tokens[pos];
  const skipWs = () => {
    const start = pos;
    while (peek()?.type === 'ws') pos++;
    return pos > start;
  };
  const isDelim = (v) => peek()?.type === 'delim' && peek().value === v;
  const fail = (message) => {
    throw new UnsupportedError(message);
  };

  function sum() {
    let left = product();
    for (;;) {
      const before = pos;
      const spaced = skipWs();
      const op = isDelim('+') ? '+' : isDelim('-') ? '-' : null;
      if (!op) {
        pos = before;
        return left;
      }
      pos++;
      if (!spaced || !skipWs()) fail(`invalid CSS: "${op}" needs a space on both sides`);
      const right = product();
      if (left.length !== right.length) fail('invalid CSS: adds a length and a plain number');
      left = { type: op, args: [left, right], length: left.length };
    }
  }

  function product() {
    let left = unit();
    for (;;) {
      const before = pos;
      skipWs();
      const op = isDelim('*') ? '*' : isDelim('/') ? '/' : null;
      if (!op) {
        pos = before;
        return left;
      }
      pos++;
      skipWs();
      const right = unit();
      if (op === '*' && left.length && right.length) fail('invalid CSS: multiplies two lengths');
      if (op === '/' && right.length) fail('dividing by a length is not supported');
      left = { type: op, args: [left, right], length: left.length || right.length };
    }
  }

  function args(name) {
    const list = [];
    for (;;) {
      skipWs();
      if (name === 'clamp' && peek()?.type === 'ident' && peek().value.toLowerCase() === 'none') {
        pos++;
        list.push({ type: 'none', length: null });
      } else {
        list.push(sum());
      }
      skipWs();
      if (isDelim(',')) {
        pos++;
        continue;
      }
      if (isDelim(')')) {
        pos++;
        return list;
      }
      // Browsers close open functions at the end of the value; so do we.
      if (!peek()) return list;
      fail(`invalid CSS: unexpected "${text.slice(peek().start, peek().end)}" in ${name}()`);
    }
  }

  function unit() {
    const token = peek();
    if (!token) fail('invalid CSS: value ends too early');
    pos++;
    if (token.type === 'number') return { type: 'number', value: token.value, length: false };
    if (token.type === 'dimension' || token.type === 'percentage') {
      const known = token.unit in ABSOLUTE || FONT.has(token.unit) || VIEWPORT.test(token.unit);
      if (!known) fail(`unit "${token.unit}" is not supported`);
      return { type: 'dimension', value: token.value, unit: token.unit, length: true };
    }
    if (token.type === 'delim' && token.value === '(') return args('calc')[0];
    if (token.type === 'function') {
      const name = token.value;
      if (!['calc', 'min', 'max', 'clamp'].includes(name)) fail(`${name}() is not supported`);
      const list = args(name);
      if (name === 'calc' && list.length !== 1) fail('invalid CSS: calc() takes one value');
      if (name === 'clamp' && list.length !== 3) fail('invalid CSS: clamp() takes three values');
      if (name === 'calc') return list[0];
      const typed = list.filter((n) => n.length !== null);
      if (typed.some((n) => n.length !== typed[0]?.length)) {
        fail(`invalid CSS: ${name}() mixes lengths and plain numbers`);
      }
      return { type: name, args: list, length: typed[0]?.length ?? false };
    }
    return fail(`cannot read "${text.slice(token.start, token.end)}"`);
  }

  const tree = sum();
  if (pos < tokens.length) fail(`cannot read "${text.slice(tokens[pos].start)}"`);
  if (!tree.length && !(tree.type === 'number' && tree.value === 0)) {
    fail('invalid CSS: font-size needs a unit');
  }
  return tree;
}

/** True when any unit in the tree satisfies the predicate. */
export function someUnit(node, predicate) {
  if (node.type === 'dimension') return predicate(node.unit);
  return (node.args ?? []).some((n) => someUnit(n, predicate));
}
export const isViewportUnit = (unit) => VIEWPORT.test(unit);
export const isFontUnit = (unit) => FONT.has(unit);

/**
 * Size in screen pixels (CSS pixels at 100% zoom).
 *
 * Zoom multiplies rem, em and absolute units. Viewport units keep their
 * on-screen size, because the window itself does not grow.
 */
export function evaluate(node, env) {
  const { width, height, zoom, root } = env;
  switch (node.type) {
    case 'number':
      return node.value;
    case 'dimension': {
      const { value, unit } = node;
      if (unit === 'rem' || unit === 'em') return value * root * zoom;
      if (unit === '%') return (value / 100) * root * zoom;
      if (unit in ABSOLUTE) return value * ABSOLUTE[unit] * zoom;
      const axis = VIEWPORT.exec(unit)[1];
      const base = {
        w: width,
        i: width,
        h: height,
        b: height,
        min: Math.min(width, height),
        max: Math.max(width, height),
      }[axis];
      return (value * base) / 100;
    }
    case '+':
      return evaluate(node.args[0], env) + evaluate(node.args[1], env);
    case '-':
      return evaluate(node.args[0], env) - evaluate(node.args[1], env);
    case '*':
      return evaluate(node.args[0], env) * evaluate(node.args[1], env);
    case '/':
      return evaluate(node.args[0], env) / evaluate(node.args[1], env);
    case 'min':
      return Math.min(...node.args.map((n) => evaluate(n, env)));
    case 'max':
      return Math.max(...node.args.map((n) => evaluate(n, env)));
    case 'clamp': {
      const [lo, mid, hi] = node.args;
      let size = evaluate(mid, env);
      if (hi.type !== 'none') size = Math.min(size, evaluate(hi, env));
      if (lo.type !== 'none') size = Math.max(size, evaluate(lo, env)); // min wins over max
      return size;
    }
    default:
      throw new UnsupportedError(`cannot evaluate ${node.type}`);
  }
}
