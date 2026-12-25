// The checks: resolve var(), simulate zoom, explain and suggest a fix.
import { tokenize } from './tokenizer.js';
import { applyMedia, parseDeclarations, subtractMedia, textOf } from './parser.js';
import { evaluate, isFontUnit, isViewportUnit, parseValue, someUnit, UnsupportedError } from './evaluate.js';

export const DEFAULTS = { from: 320, to: 1920, height: 900, root: 16, maxZoom: 5 };

const TARGET = 2; // SC 1.4.4: 200%
const ZOOM_STEPS = [5, 4, 3, 2.5, 2, 1.75, 1.5, 1.25, 1.1];
const MAX_VARIANTS = 32;
const EPSILON = 1e-6;
const KEYWORD = /^-?[a-z][a-z-]*$/i;

const round = (n, digits = 4) => Number(n.toFixed(digits));
const floorTo = (n, digits = 4) => Math.floor(n * 10 ** digits + EPSILON) / 10 ** digits;

/** Largest size / size at 100%, over every zoom level up to maxZoom. */
function bestGrowth(tree, width, options) {
  const env = { width, height: options.height, root: options.root };
  const base = Math.max(0, evaluate(tree, { ...env, zoom: 1 }));
  if (base < EPSILON) return Infinity; // nothing visible to enlarge
  let best = 0;
  for (const zoom of [options.maxZoom, ...ZOOM_STEPS.filter((z) => z < options.maxZoom)]) {
    best = Math.max(best, evaluate(tree, { ...env, zoom }) / base);
    if (best >= TARGET - EPSILON) break;
  }
  return best;
}

/** Tests every whole pixel width in the range, plus both ends. */
export function simulate(tree, [from, to], options) {
  const widths = [from];
  for (let w = Math.floor(from) + 1; w < to; w++) widths.push(w);
  if (to > from) widths.push(to);

  const failing = [];
  let worst = { growth: Infinity, width: from };
  let open = null;
  for (const width of widths) {
    const growth = bestGrowth(tree, width, options);
    if (growth < worst.growth) worst = { growth, width };
    if (growth < TARGET - EPSILON) {
      if (open) open.to = width;
      else failing.push((open = { from: width, to: width }));
    } else {
      open = null;
    }
  }
  return { failing, worst };
}

/** For a top-level clamp() with bounds free of viewport units. */
function clampBounds(tree, options) {
  if (tree.type !== 'clamp') return null;
  const [lo, , hi] = tree.args;
  if ([lo, hi].some((n) => n.type === 'none' || someUnit(n, isViewportUnit))) return null;
  const env = { width: 0, height: 0, root: options.root, zoom: 1 };
  const min = evaluate(lo, env);
  const max = evaluate(hi, env);
  return min > 0 ? { min, max, ratio: max / min } : null;
}

/** A replacement value that passes the same simulation, or null. */
export function suggest(tree, range, options) {
  const limit = options.maxZoom / TARGET;
  const rem = (px) => `${round(px / options.root)}rem`;
  const remDown = (px) => `${floorTo(px / options.root)}rem`;
  const candidates = [];

  const bounds = clampBounds(tree, options);
  if (bounds && bounds.ratio > limit) {
    const preferred = print(tree.args[1]);
    const lo = print(tree.args[0]);
    candidates.push(`clamp(${lo}, ${preferred}, ${remDown(bounds.min * limit)})`);
  }

  // Otherwise fit a line through the sizes at both ends of the range.
  const [from, to] = range;
  const at = (width) => evaluate(tree, { width, height: options.height, root: options.root, zoom: 1 });
  const min = Math.max(at(from), options.root);
  const max = Math.min(at(to), min * limit);
  if (max > min && to > from) {
    const slope = (max - min) / (to - from);
    const start = min - slope * from;
    const vw = `${round(slope * 100)}vw`;
    const preferred = start < 0 ? `${vw} - ${rem(-start)}` : `${rem(start)} + ${vw}`;
    candidates.push(`clamp(${rem(min)}, ${preferred}, ${remDown(max)})`);
  }
  candidates.push(rem(min));

  return candidates.find((c) => !simulate(parseValue(c), range, options).failing.length) ?? null;
}

const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2 };

/** Turns a tree back into CSS (valid inside a math function). */
function print(node) {
  if (node.type === 'number') return String(node.value);
  if (node.type === 'none') return 'none';
  if (node.type === 'dimension') return `${node.value}${node.unit}`;
  if (!(node.type in PRECEDENCE)) return `${node.type}(${node.args.map(print).join(', ')})`;
  const wrap = (child, tight) => {
    const inner = PRECEDENCE[child.type];
    const text = print(child);
    return inner && (inner < PRECEDENCE[node.type] || (tight && inner === PRECEDENCE[node.type])) ? `(${text})` : text;
  };
  return `${wrap(node.args[0])} ${node.type} ${wrap(node.args[1], node.type === '-' || node.type === '/')}`;
}

/** Splits the first var() out of a value, or returns null. */
function findVar(text) {
  const tokens = tokenize(text);
  const start = tokens.findIndex((t) => t.type === 'function' && t.value === 'var');
  if (start === -1) return null;
  let depth = 1;
  let end = start + 1;
  let comma = -1;
  for (; end < tokens.length; end++) {
    const t = tokens[end];
    if (t.type === 'function' || (t.type === 'delim' && t.value === '(')) depth++;
    else if (t.type === 'delim' && t.value === ')' && --depth === 0) break;
    else if (t.type === 'delim' && t.value === ',' && depth === 1 && comma === -1) comma = end;
  }
  const inner = tokens.slice(start + 1, end);
  return {
    name: inner.find((t) => t.type === 'ident')?.value,
    fallback: comma === -1 ? null : textOf(text, tokens.slice(comma + 1, end)),
    before: text.slice(0, tokens[start].start),
    after: tokens[end] ? text.slice(tokens[end].end) : '',
  };
}

/** Every value the text can take once var() is replaced by known definitions. */
function resolveVars(text, properties) {
  const done = [];
  const queue = [{ text, via: [] }];
  while (queue.length) {
    const item = queue.shift();
    const ref = findVar(item.text);
    if (!ref) {
      done.push(item);
      continue;
    }
    const definitions = properties.get(ref.name) ?? [];
    if (!definitions.length && ref.fallback === null) {
      throw new UnsupportedError(`${ref.name} is not defined in the checked files`);
    }
    if (item.via.length > 16) throw new UnsupportedError(`${ref.name} refers to itself or nests too deeply`);
    const options = definitions.length ? definitions : [{ value: ref.fallback }];
    for (const d of options) {
      queue.push({
        text: `${ref.before}${d.value}${ref.after}`,
        via: d.file ? [...item.via, { name: ref.name, file: d.file, line: d.line }] : [...item.via],
      });
    }
    if (queue.length + done.length > MAX_VARIANTS) {
      throw new UnsupportedError(`more than ${MAX_VARIANTS} possible values`);
    }
  }
  return done;
}

/** The font-size part of a `font` shorthand, or null for `font: inherit` etc. */
function fontShorthandSize(text) {
  if (KEYWORD.test(text)) return null;
  const tokens = tokenize(text);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === 'percentage' || (t.type === 'dimension' && !/^(deg|grad|rad|turn)$/.test(t.unit))) {
      return textOf(text, [t]);
    }
    if (t.type === 'function') {
      let depth = 1;
      let end = i + 1;
      while (end < tokens.length && depth > 0) {
        const e = tokens[end++];
        if (e.type === 'function' || (e.type === 'delim' && e.value === '(')) depth++;
        else if (e.type === 'delim' && e.value === ')') depth--;
      }
      return textOf(text, tokens.slice(i, end));
    }
    if (t.type === 'delim' && t.value === '/') break;
  }
  return null; // `font: small serif` and friends: keywords scale with zoom
}

function judge(text, range, options) {
  const tree = parseValue(text);
  if (!someUnit(tree, isViewportUnit)) return { status: 'pass', rule: null, tree };

  const { failing, worst } = simulate(tree, range, options);
  const bounds = clampBounds(tree, options);
  const limit = options.maxZoom / TARGET;
  const facts = {
    tree,
    ratio: bounds ? round(bounds.ratio, 2) : null,
    growth: Number.isFinite(worst.growth) ? round(worst.growth, 2) : null,
    worstWidth: worst.width,
    failing,
  };

  if (failing.length) {
    const viewportOnly = !someUnit(tree, (u) => !isViewportUnit(u));
    const rule = viewportOnly ? 'viewport-only' : bounds && bounds.ratio > limit ? 'clamp-ratio' : 'zoom-too-small';
    const message = {
      'viewport-only': 'only viewport units, so zoom does not change the text size',
      'clamp-ratio': `max is ${facts.ratio}x min (limit ${round(limit, 2)}x), so the cap stops the text before 200%`,
      'zoom-too-small': 'the part that zooms is too small next to the viewport part',
    }[rule];
    return { status: 'fail', rule, message, suggestion: suggest(tree, range, options), ...facts };
  }
  if (tree.type === 'clamp' && !someUnit(tree.args[1], isFontUnit)) {
    return {
      status: 'warn',
      rule: 'no-rem-term',
      message: 'reaches 200%, but the middle value has no rem or em, so between the bounds it ignores the browser font-size setting',
      ...facts,
    };
  }
  if (bounds && bounds.ratio > limit + EPSILON) {
    return {
      status: 'warn',
      rule: 'ratio-not-guaranteed',
      message: `passes at the widths tested, but max is ${facts.ratio}x min (safe at any width up to ${round(limit, 2)}x)`,
      ...facts,
    };
  }
  return { status: 'pass', rule: null, ...facts };
}

const SEVERITY = { fail: 3, skip: 2, warn: 1, pass: 0 };

/** Widths where the declaration applies, or null if there are none in range. */
function activeRange(d, later, options) {
  let range = applyMedia([options.from, options.to], d.media);
  for (const other of later) {
    if (!range) return null;
    if (other.file !== d.file || (d.important && !other.important)) continue;
    range = subtractMedia(range, other.media);
  }
  return range && range[0] <= range[1] ? range : null;
}

/**
 * Checks stylesheets. `files` is [{ file, css }]; custom properties are shared
 * between them. Returns one result per font-size declaration.
 */
export function checkFiles(files, userOptions = {}) {
  const options = { ...DEFAULTS, ...userOptions };
  const declarations = files.flatMap(({ file, css }) => parseDeclarations(css).map((d) => ({ file, ...d })));

  const properties = new Map();
  for (const d of declarations) {
    if (!d.prop.startsWith('--')) continue;
    const known = properties.get(d.prop) ?? [];
    if (!known.some((k) => k.value === d.value)) properties.set(d.prop, [...known, d]);
  }

  const cache = new Map();
  const results = [];
  const sizes = declarations.filter((d) => d.prop === 'font-size' || d.prop === 'font');
  const byScope = Map.groupBy(sizes, (d) => d.scope);
  for (const d of sizes) {
    const group = byScope.get(d.scope);
    const range = activeRange(d, group.slice(group.indexOf(d) + 1), options);
    if (!range) continue;

    let verdicts;
    try {
      verdicts = resolveVars(d.value, properties).map(({ text, via }) => {
        const size = d.prop === 'font' ? fontShorthandSize(text) : text;
        if (size === null || KEYWORD.test(size)) return { status: 'pass', rule: null, via };
        const key = `${size}|${range}`;
        if (!cache.has(key)) {
          let verdict;
          try {
            verdict = judge(size, range, options);
          } catch (error) {
            if (!(error instanceof UnsupportedError)) throw error;
            verdict = { status: 'skip', rule: 'not-checked', message: error.message };
          }
          delete verdict.tree;
          cache.set(key, verdict);
        }
        return { ...cache.get(key), via, resolved: size === d.value ? undefined : size };
      });
    } catch (error) {
      if (!(error instanceof UnsupportedError)) throw error;
      verdicts = [{ status: 'skip', rule: 'not-checked', message: error.message }];
    }
    const verdict = verdicts.reduce((a, b) => (SEVERITY[b.status] > SEVERITY[a.status] ? b : a));
    results.push({
      file: d.file,
      line: d.line,
      column: d.column,
      selector: d.selector,
      property: d.prop,
      value: d.value,
      range: { from: range[0], to: range[1] },
      ...verdict,
    });
  }
  return results;
}

export const checkCss = (css, options) => checkFiles([{ file: '<css>', css }], options);
