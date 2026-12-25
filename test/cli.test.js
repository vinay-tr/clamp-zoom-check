import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const run = (args, input) =>
  spawnSync(process.execPath, ['bin/clamp-zoom-check.js', ...args], { cwd, input, encoding: 'utf8' });

test('failing fixture exits 1 and names each rule', () => {
  const r = run(['fixtures/failing.css']);
  assert.equal(r.status, 1);
  for (const rule of ['viewport-only', 'clamp-ratio', 'zoom-too-small']) assert.match(r.stdout, new RegExp(rule));
  assert.match(r.stdout, /4 font sizes in 1 file: 4 fail, 0 warn, 0 not checked, 0 pass/);
});

test('passing fixture exits 0', () => {
  const r = run(['fixtures/passing.css']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '5 font sizes in 1 file: 0 fail, 0 warn, 0 not checked, 5 pass\n');
});

test('folders, JSON output', () => {
  const r = run(['--json', 'fixtures']);
  assert.equal(r.status, 1);
  const { summary, results } = JSON.parse(r.stdout);
  assert.deepEqual(summary, { files: 3, fail: 5, warn: 1, skip: 1, pass: 6 });
  assert.equal(results.length, 13);
});

test('stdin and --strict', () => {
  const css = 'a { font-size: clamp(1rem, 4vw, 2rem) }';
  assert.equal(run(['-'], css).status, 0);
  assert.equal(run(['--strict', '-'], css).status, 1);
});

test('bad usage exits 2 with one line on stderr', () => {
  const bad = [[], ['nope.css'], ['--from', 'x', 'fixtures'], ['--max-zoom', '1', 'fixtures'], ['--wat'], ['--from', '900', '--to', '400', 'fixtures'], ['test']];
  for (const args of bad) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /^clamp-zoom-check: .+\n$/);
  }
});

test('--help and --version', () => {
  assert.match(run(['--help']).stdout, /Usage:/);
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+\n$/);
});
