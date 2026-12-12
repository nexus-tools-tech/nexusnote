#!/usr/bin/env node
/**
 * Fail if apps/ or packages/ source adds bare console.log (excluding tests and logger core).
 * Also flags empty catch blocks in production source.
 * Run: node scripts/check-console-log.mjs
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const SCAN_DIRS = ['apps/desktop/src', 'packages'];
const SKIP_DIR = new Set(['node_modules', 'dist', '__tests__', 'target']);
const ALLOW_FILES = new Set([
  'packages/logger/src/core.ts',
  'packages/logger/src/perf.ts',
  'packages/i18n/src/index.ts',
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    const st = statSync(full);
    if (st.isDirectory()) {
      if (SKIP_DIR.has(name)) continue;
      walk(full, out);
    } else if (/\.(ts|svelte)$/.test(name) && !ALLOW_FILES.has(rel)) {
      out.push(full);
    }
  }
  return out;
}

const consolePattern = /\bconsole\.(log|debug|info)\s*\(/;
const emptyCatchPattern = /catch\s*(\([^)]*\))?\s*\{\s*\}/;
const silentCatchReturnPattern = /catch\s*(\([^)]*\))?\s*\{\s*return\s+(?:null|undefined)\s*;?\s*\}/;
const silentCatchArrowPattern = /\.catch\s*\(\s*(?:\([^)]*\))?\s*=>\s*\{\s*\}\s*\)/;
const stringErrorPattern = /error:\s*String\(\w+\)/;
let consoleViolations = 0;
let emptyCatchViolations = 0;
let stringErrorViolations = 0;

for (const base of SCAN_DIRS) {
  const abs = join(ROOT, base);
  for (const file of walk(abs)) {
    const rel = relative(ROOT, file).replace(/\\/g, '/');
    const text = readFileSync(file, 'utf8');
    if (consolePattern.test(text)) {
      console.error(`[console-log] ${rel}`);
      consoleViolations++;
    }
    if (
      emptyCatchPattern.test(text) ||
      silentCatchReturnPattern.test(text) ||
      silentCatchArrowPattern.test(text)
    ) {
      console.error(`[empty-catch] ${rel}`);
      emptyCatchViolations++;
    }
    if (stringErrorPattern.test(text)) {
      console.error(`[string-error] ${rel}`);
      stringErrorViolations++;
    }
  }
}

const violations = consoleViolations + emptyCatchViolations + stringErrorViolations;
if (violations > 0) {
  console.error(
    `\nFound ${consoleViolations} console.log/debug/info, ${emptyCatchViolations} silent catch, ${stringErrorViolations} String(*) error log(s). Use @nexus-note/logger and errorFields(e).`,
  );
  process.exit(1);
}

console.log('No bare console.log/debug/info or silent catch blocks in scanned source.');
