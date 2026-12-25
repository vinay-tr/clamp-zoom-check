import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMedia, parseDeclarations } from '../src/parser.js';
import { tokenize } from '../src/tokenizer.js';

const brief = (css) => parseDeclarations(css).map((d) => [d.selector, d.prop, d.value]);

test('tokenizer reads numbers, units and signs', () => {
  const read = (s) => tokenize(s).map((t) => [t.type, t.value, t.unit]);
  assert.deepEqual(read('1.5rem'), [['dimension', 1.5, 'rem']]);
  assert.deepEqual(read('-.5vw'), [['dimension', -0.5, 'vw']]);
  assert.deepEqual(read('1e2px'), [['dimension', 100, 'px']]);
  assert.deepEqual(read('1em'), [['dimension', 1, 'em']]);
  assert.deepEqual(read('50%'), [['percentage', 50, '%']]);
});

test('comments, strings and urls do not create declarations', () => {
  const css = `a { /* font-size: 5vw; */ content: "} b { font-size: 5vw }"; background: url(x;font-size:5vw); font-size: 1rem }`;
  assert.deepEqual(brief(css).filter(([, p]) => p === 'font-size'), [['a', 'font-size', '1rem']]);
});

test('reports 1-based line and column', () => {
  const [d] = parseDeclarations('a {\n  font-size: 1rem;\n}');
  assert.deepEqual([d.line, d.column], [2, 3]);
});

test('reads nested rules, at-rules and !important', () => {
  const css = `@layer base { .a { color: red; &:hover { FONT-SIZE: 2rem !important } font-size: 1rem } }`;
  assert.deepEqual(brief(css), [
    ['.a', 'color', 'red'],
    ['&:hover', 'font-size', '2rem'],
    ['.a', 'font-size', '1rem'],
  ]);
});

test('custom properties may hold braces', () => {
  assert.deepEqual(brief(':root { --x: { a: b; c: d }; --y: 1rem }').map((d) => d[1]), ['--x', '--y']);
});

test('broken CSS does not throw or swallow later rules', () => {
  assert.deepEqual(brief('a { font-size: calc(1rem } b { font-size: 5vw }').at(-1), ['b', 'font-size', '5vw']);
  for (const css of ['', '}', '{', 'a{', 'a{font-size', '/*', '"', 'a{b:"\\', 'url(', '@']) parseDeclarations(css);
});

test('media queries narrow the range', () => {
  const full = [320, 1920];
  assert.deepEqual(applyMedia(full, ['(min-width: 48em)']), [768, 1920]);
  assert.deepEqual(applyMedia(full, ['screen and (max-width:600px)']), [320, 600]);
  assert.deepEqual(applyMedia(full, ['(width >= 1000px)']), [1000, 1920]);
  assert.deepEqual(applyMedia(full, ['(400px <= width <= 800px)']), [400, 800]);
  assert.deepEqual(applyMedia(full, ['(min-width: 500px)', '(max-width: 900px)']), [500, 900]);
  assert.equal(applyMedia(full, ['(min-width: 2000px)']), null);
  assert.equal(applyMedia(full, ['print']), null);
});

test('media queries it cannot read leave the range alone', () => {
  for (const q of ['not all and (min-width: 900px)', '(min-width: 900px), print', '(orientation: landscape)']) {
    assert.deepEqual(applyMedia([320, 1920], [q]), [320, 1920]);
  }
});
