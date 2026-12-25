import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluate, parseValue, UnsupportedError } from '../src/evaluate.js';

const env = { width: 1000, height: 800, root: 16, zoom: 1 };
const size = (text, extra) => Number(evaluate(parseValue(text), { ...env, ...extra }).toFixed(6));

test('units', () => {
  assert.equal(size('1rem'), 16);
  assert.equal(size('150%'), 24);
  assert.equal(size('72pt'), 96);
  assert.equal(size('1in'), 96);
  assert.equal(size('5vw'), 50);
  assert.equal(size('5svi'), 50);
  assert.equal(size('5dvh'), 40);
  assert.equal(size('5vmin'), 40);
  assert.equal(size('5vmax'), 50);
  assert.equal(size('0'), 0);
});

test('arithmetic follows precedence and nesting', () => {
  assert.equal(size('calc(1rem + 2vw * 3)'), 76);
  assert.equal(size('calc((1rem + 2vw) * 3)'), 108);
  assert.equal(size('calc(2 * (40px - 1rem) / 4)'), 12);
  assert.equal(size('calc(10px - 2px - 3px)'), 5);
  assert.equal(size('min(5vw, max(1rem, 30px))'), 30);
});

test('clamp: min wins over max, and none removes a bound', () => {
  assert.equal(size('clamp(1rem, 5vw, 3rem)'), 48);
  assert.equal(size('clamp(40px, 5vw, 20px)'), 40);
  assert.equal(size('clamp(none, 5vw, none)'), 50);
});

test('zoom scales rem and px but not viewport units', () => {
  assert.equal(size('1rem', { zoom: 2 }), 32);
  assert.equal(size('10px', { zoom: 2 }), 20);
  assert.equal(size('5vw', { zoom: 2 }), 50);
  assert.equal(size('calc(1rem + 5vw)', { zoom: 5 }), 130);
});

test('unreadable values raise UnsupportedError', () => {
  const bad = [
    '2cqi', '2ch', 'calc(1rem+2vw)', 'calc(1rem +2vw)', 'calc(1rem + 2)', 'calc(1rem * 2vw)',
    'clamp(1rem, 2vw)', 'round(1rem, 1px)', '16', 'calc(1rem 2vw)', 'calc()', '', '#{$size}',
  ];
  for (const text of bad) assert.throws(() => parseValue(text), UnsupportedError, text);
});
