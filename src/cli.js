import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { checkFiles, DEFAULTS } from './check.js';

export const HELP = `clamp-zoom-check: find CSS font sizes that cannot reach 200% zoom (WCAG 1.4.4)

Usage: clamp-zoom-check [options] <file.css | folder | -> ...

  --from <px>      smallest viewport width to test (default ${DEFAULTS.from})
  --to <px>        largest viewport width to test (default ${DEFAULTS.to})
  --height <px>    viewport height used for vh, vmin and vmax (default ${DEFAULTS.height})
  --root <px>      size of 1rem, and of 1em (default ${DEFAULTS.root})
  --max-zoom <n>   largest browser zoom as a factor (default ${DEFAULTS.maxZoom}, meaning 500%)
  --strict         warnings also make the exit code 1
  --json           print results as JSON
  --verbose        also list declarations that pass
  --help, --version

Exit codes: 0 no failures, 1 failures found, 2 could not run.
Folders are searched for .css files; node_modules and dot folders are skipped.
`;

class UsageError extends Error {}

function collect(path) {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    throw new UsageError(`cannot read ${path}`);
  }
  if (!stat.isDirectory()) return [path];
  return readdirSync(path, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
      const full = join(path, entry.name);
      if (entry.isDirectory()) return collect(full);
      return entry.isFile() && entry.name.endsWith('.css') ? [full] : [];
    });
}

function numeric(values) {
  const options = {};
  const names = { from: 'from', to: 'to', height: 'height', root: 'root', 'max-zoom': 'maxZoom' };
  for (const [flag, key] of Object.entries(names)) {
    if (values[flag] === undefined) continue;
    const n = Number(values[flag]);
    if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--${flag} needs a positive number`);
    options[key] = n;
  }
  const merged = { ...DEFAULTS, ...options };
  if (merged.from > merged.to) throw new UsageError('--from must not be larger than --to');
  if (merged.to > 20000) throw new UsageError('--to must be 20000 or less');
  if (merged.maxZoom < 2) throw new UsageError('--max-zoom must be at least 2');
  return options;
}

const px = (n) => `${Number(n.toFixed(2))}px`;

function describe(r) {
  const lines = [`${r.status.toUpperCase().padEnd(4)}  ${r.file}:${r.line}:${r.column}  ${r.selector}`];
  const add = (label, text) => lines.push(`      ${label.padEnd(8)}${text}`);
  add('value', `${r.property}: ${r.value}`);
  if (r.resolved) {
    const via = r.via.map((v) => `${v.name} at ${v.file}:${v.line}`).join(', ');
    add('means', r.resolved + (via ? `  (${via})` : ''));
  }
  if (r.message) add('why', `${r.message} [${r.rule}]`);
  if (r.status === 'fail') {
    add('widths', r.failing.map((f) => `${px(f.from)} to ${px(f.to)}`).join(', '));
    add('worst', `grows to ${Math.floor(r.growth * 100 + 1e-6)}% at ${px(r.worstWidth)} wide`);
    if (r.suggestion) add('try', r.suggestion);
  }
  return lines.join('\n');
}

export function main(argv, io) {
  try {
    const flag = { type: 'boolean' };
    const text = { type: 'string' };
    let parsed;
    try {
      parsed = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
          from: text, to: text, height: text, root: text, 'max-zoom': text,
          strict: flag, json: flag, verbose: flag, help: flag, version: flag,
        },
      });
    } catch (error) {
      throw new UsageError(error.message);
    }
    const { values, positionals } = parsed;
    if (values.help) {
      io.out(HELP);
      return 0;
    }
    if (values.version) {
      const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
      io.out(`${pkg.version}\n`);
      return 0;
    }
    const options = numeric(values);
    if (!positionals.length) throw new UsageError('give at least one .css file or folder (see --help)');

    const paths = [...new Set(positionals.flatMap((p) => (p === '-' ? ['-'] : collect(p))))];
    if (!paths.length) throw new UsageError('no .css files found');
    const files = paths.map((path) =>
      path === '-'
        ? { file: '<stdin>', css: io.stdin() }
        : { file: path, css: readFileSync(path, 'utf8').replace(/^﻿/, '') },
    );

    const results = checkFiles(files, options);
    const count = (status) => results.filter((r) => r.status === status).length;
    const summary = { files: files.length, fail: count('fail'), warn: count('warn'), skip: count('skip'), pass: count('pass') };

    if (values.json) {
      io.out(`${JSON.stringify({ summary, results }, null, 2)}\n`);
    } else {
      const shown = results.filter((r) => values.verbose || r.status !== 'pass');
      if (shown.length) io.out(`${shown.map(describe).join('\n\n')}\n\n`);
      io.out(
        `${results.length} font sizes in ${files.length} file${files.length === 1 ? '' : 's'}: ` +
          `${summary.fail} fail, ${summary.warn} warn, ${summary.skip} not checked, ${summary.pass} pass\n`,
      );
    }
    return summary.fail || (values.strict && summary.warn) ? 1 : 0;
  } catch (error) {
    if (!(error instanceof UsageError) && !error.code) throw error;
    io.err(`clamp-zoom-check: ${error.message}\n`);
    return 2;
  }
}
