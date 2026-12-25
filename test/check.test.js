import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCss, checkFiles, DEFAULTS, simulate } from '../src/check.js';
import { parseValue } from '../src/evaluate.js';

const one = (value, options) => checkCss(`a { font-size: ${value} }`, options)[0];

test('pure viewport units fail at every width', () => {
  const r = one('5vw');
  assert.equal(r.status, 'fail');
  assert.equal(r.rule, 'viewport-only');
  assert.deepEqual(r.failing, [{ from: 320, to: 1920 }]);
  assert.equal(r.growth, 1);
});

test('matches the published worked example', () => {
  // Smashing Magazine, 2023-11: fails "approximately between 1050px and 2100px",
  // and grows to about 1.67x at the worst point.
  const r = one('clamp(16px, 5.33px + 3.33vw, 48px)', { to: 2560 });
  assert.equal(r.rule, 'clamp-ratio');
  assert.equal(r.failing.length, 1);
  assert.ok(Math.abs(r.failing[0].from - 1050) < 25, `from ${r.failing[0].from}`);
  assert.ok(Math.abs(r.failing[0].to - 2100) < 25, `to ${r.failing[0].to}`);
  assert.equal(r.growth, 1.67);
});

test('a max of exactly 2.5x min passes, just above it fails', () => {
  assert.equal(one('clamp(1rem, 0.5rem + 2.5vw, 2.5rem)').status, 'pass');
  assert.equal(one('clamp(1rem, 0.5rem + 2.5vw, 2.6rem)').status, 'fail');
});

test('property: any clamp with max <= 2.5x min passes', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  for (let n = 0; n < 60; n++) {
    const min = 0.5 + random() * 3;
    const max = min * (1 + random() * 1.5);
    const value = `clamp(${min}rem, ${random() * 4 - 2}rem + ${random() * 12}vw, ${max}rem)`;
    assert.deepEqual(simulate(parseValue(value), [320, 1920], DEFAULTS).failing, [], value);
  }
});

test('calc with a small rem part fails, with a large one passes', () => {
  assert.equal(one('calc(0.25rem + 3vw)').rule, 'zoom-too-small');
  assert.equal(one('calc(1.375rem + 1.5vw)').status, 'pass');
});

test('warns when the middle value has no rem but 200% is reachable', () => {
  assert.equal(one('clamp(1rem, 4vw, 2rem)').rule, 'no-rem-term');
  assert.equal(one('clamp(16px, 1rem + 1vw, 32px)').status, 'pass');
});

test('warns when a wide ratio passes only because of the tested range', () => {
  const r = one('clamp(1rem, 0.9rem + 0.5vw, 4rem)');
  assert.deepEqual([r.status, r.rule, r.ratio], ['warn', 'ratio-not-guaranteed', 4]);
});

test('every suggestion passes the check', () => {
  const values = [
    '1vw', '5vw', '20vw', '3vh', '10vmin', 'calc(0.25rem + 3vw)', 'min(6vw, 5rem)', 'max(12px, 4vw)',
    'clamp(1rem, 6vw, 4rem)', 'clamp(2vw, 3vw, 4vw)', 'clamp(0.7rem, (1vw + 1px) * 5, 7rem)',
    'calc(5rem - 3vw)', 'clamp(1rem, 6vw, none)',
  ];
  for (const maxZoom of [5, 3, 2]) {
    for (const value of values) {
      const r = one(value, { maxZoom });
      if (r.status !== 'fail') continue;
      assert.ok(r.suggestion, `${value} has a suggestion at ${maxZoom}`);
      assert.notEqual(one(r.suggestion, { maxZoom }).status, 'fail', `${value} -> ${r.suggestion}`);
    }
  }
});

test('a lower max zoom is stricter', () => {
  const value = 'clamp(1rem, 0.5rem + 2vw, 2rem)';
  assert.equal(one(value).status, 'pass');
  assert.equal(one(value, { maxZoom: 2 }).status, 'fail');
});

test('var() resolves across files, through chains and fallbacks', () => {
  const files = [
    { file: 'use.css', css: 'h1 { font-size: var(--h1) } h2 { font-size: var(--none, 5vw) }' },
    { file: 'tokens.css', css: ':root { --h1: var(--big);\n --big: 6vw }' },
  ];
  const [h1, h2] = checkFiles(files);
  assert.equal(h1.status, 'fail');
  assert.equal(h1.resolved, '6vw');
  assert.deepEqual(h1.via.map((v) => `${v.name}@${v.file}:${v.line}`), ['--h1@tokens.css:1', '--big@tokens.css:2']);
  assert.equal(h2.status, 'fail');
});

test('var() with several definitions reports the worst one', () => {
  const css = ':root { --s: 1rem } .x { --s: 5vw } a { font-size: var(--s) }';
  assert.equal(checkCss(css)[0].resolved, '5vw');
});

test('undefined and circular var() are reported as not checked', () => {
  assert.equal(one('var(--missing)').status, 'skip');
  assert.equal(checkCss(':root { --a: var(--b); --b: var(--a) } a { font-size: var(--a) }')[0].status, 'skip');
});

test('font shorthand', () => {
  const rule = (font) => checkCss(`a { font: ${font} }`)[0].status;
  assert.equal(rule('italic 700 5vw/1.2 "A B", serif'), 'fail');
  assert.equal(rule('oblique 10deg clamp(1rem, 6vw, 4rem) serif'), 'fail');
  assert.equal(rule('1rem/5vw serif'), 'pass');
  assert.equal(rule('inherit'), 'pass');
  assert.equal(rule('small serif'), 'pass');
});

test('media queries limit the tested widths; print is ignored', () => {
  const css = `
    @media (max-width: 600px) { a { font-size: clamp(1rem, 6vw, 4rem) } }
    @media print { a { font-size: 5vw } }`;
  const results = checkCss(css);
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'warn');
  assert.deepEqual(results[0].range, { from: 320, to: 600 });
});

test('a later media query for the same selector takes over its widths', () => {
  // The pattern Bootstrap 5.3 uses for .display-1.
  const base = '.d { font-size: calc(1.625rem + 4.5vw) }';
  assert.equal(checkCss(base)[0].status, 'fail');
  const [r] = checkCss(`${base} @media (min-width: 1200px) { .d { font-size: 5rem } }`);
  assert.equal(r.status, 'pass');
  assert.deepEqual(r.range, { from: 320, to: 1199 });
});

test('an override that might not apply does not hide a failure', () => {
  const base = '.d { font-size: calc(1.625rem + 4.5vw) }';
  const others = [
    '@media (min-width: 1200px) and (orientation: portrait) { .d { font-size: 5rem } }',
    '@media (min-width: 1200px) { .other { font-size: 5rem } }',
    '@media (min-width: 1200px) { @supports (color: red) { .d { font-size: 5rem } } }',
    '@media print { .d { font-size: 12pt } }',
  ];
  for (const other of others) assert.equal(checkCss(`${base} ${other}`)[0].status, 'fail', other);
  const important = base.replace(' }', ' !important }');
  assert.equal(checkCss(`${important} @media (min-width: 1200px) { .d { font-size: 5rem } }`)[0].status, 'fail');
});
