// A small CSS tokenizer: the subset of CSS Syntax needed to find declarations
// and read math functions. Every token carries its source offsets.

const isDigit = (c) => c >= '0' && c <= '9';
const isSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r' || c === '\f';
const isNameStart = (c) => c !== undefined && (/[a-zA-Z_]/.test(c) || c >= '\u0080');
const isName = (c) => isNameStart(c) || (c !== undefined && (isDigit(c) || c === '-'));

/**
 * Token types: ws, string, url, number, dimension, percentage, function, ident,
 * at, hash, delim. `function` includes the opening parenthesis.
 */
export function tokenize(css) {
  const tokens = [];
  let i = 0;

  const isEscape = (p) => css[p] === '\\' && css[p + 1] !== undefined && css[p + 1] !== '\n';
  const startsIdent = (p) => {
    if (css[p] === '-') return isNameStart(css[p + 1]) || css[p + 1] === '-' || isEscape(p + 1);
    return isNameStart(css[p]) || isEscape(p);
  };
  const startsNumber = (p) => {
    if (css[p] === '+' || css[p] === '-') p++;
    return isDigit(css[p] ?? '') || (css[p] === '.' && isDigit(css[p + 1] ?? ''));
  };
  const readName = () => {
    const start = i;
    while (i < css.length) {
      if (isName(css[i])) i++;
      else if (isEscape(i)) i += 2;
      else break;
    }
    return css.slice(start, i);
  };
  const push = (type, start, extra) => tokens.push({ type, start, end: i, ...extra });

  while (i < css.length) {
    const start = i;
    const c = css[i];

    if (c === '/' && css[i + 1] === '*') {
      const close = css.indexOf('*/', i + 2);
      i = close === -1 ? css.length : close + 2;
      continue;
    }
    if (isSpace(c)) {
      while (i < css.length && isSpace(css[i])) i++;
      push('ws', start);
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < css.length && css[i] !== c && css[i] !== '\n') i += css[i] === '\\' ? 2 : 1;
      if (css[i] === c) i++;
      i = Math.min(i, css.length);
      push('string', start);
      continue;
    }
    if (startsNumber(i)) {
      const match = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(css.slice(i, i + 64));
      i += match[0].length;
      const value = Number(match[0]);
      if (css[i] === '%') {
        i++;
        push('percentage', start, { value, unit: '%' });
      } else if (startsIdent(i)) {
        const unit = readName().toLowerCase();
        push('dimension', start, { value, unit });
      } else {
        push('number', start, { value });
      }
      continue;
    }
    if (startsIdent(i)) {
      const name = readName();
      if (css[i] !== '(') {
        push('ident', start, { value: name });
        continue;
      }
      i++;
      if (name.toLowerCase() === 'url') {
        const rest = /^\s*["']/.test(css.slice(i, i + 64));
        if (!rest) {
          while (i < css.length && css[i] !== ')') i += css[i] === '\\' ? 2 : 1;
          i = Math.min(i + 1, css.length);
          push('url', start);
          continue;
        }
      }
      push('function', start, { value: name.toLowerCase() });
      continue;
    }
    if (c === '@' && startsIdent(i + 1)) {
      i++;
      const value = readName().toLowerCase();
      push('at', start, { value });
      continue;
    }
    if (c === '#' && (isName(css[i + 1]) || isEscape(i + 1))) {
      i++;
      const value = readName();
      push('hash', start, { value });
      continue;
    }
    i++;
    push('delim', start, { value: c });
  }
  return tokens;
}
