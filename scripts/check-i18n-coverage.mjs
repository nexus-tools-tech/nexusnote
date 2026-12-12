#!/usr/bin/env node
/**
 * CI script: ensure locale files are actually translated, not just key-parity copies.
 *
 * - en.json is the reference.
 * - A key counts as "untranslated" when its value === en value AND key NOT in allowlist.
 * - Coverage = (total - untranslated) / total. Threshold 95% for all shipped locales.
 * - Allowlist governance (scripts/i18n-allowlist.json): every entry carries a
 *   reason and lives in one of two buckets — `invariants` (symbols, product
 *   terms, identifiers: never translated) or `cognates` (identical spelling
 *   in ≥2 shipped languages: translation accepted but not required).
 *   New entries require PR review with a reason; "translate it instead" is
 *   always the preferred alternative to widening the allowlist.
 *
 * Usage: node scripts/check-i18n-coverage.mjs
 * Exit 0 = OK, 1 = coverage below threshold.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(root, 'packages', 'i18n', 'src', 'locales');
const allowlistPath = path.join(root, 'scripts', 'i18n-allowlist.json');

const THRESHOLD = 0.95;

function readJson(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

const en = readJson(path.join(localesDir, 'en.json'));
const enKeys = Object.keys(en);
const total = enKeys.length;

let allowed = new Set();
let invariantCount = 0;
let cognateCount = 0;
try {
  const raw = readJson(allowlistPath);
  // Governed format: { invariants: {key: reason}, cognates: {key: reason} }.
  // Legacy bare-array format is still accepted (treated as invariants).
  const table = Array.isArray(raw)
    ? { invariants: Object.fromEntries(raw.map((k) => [k, 'legacy'])) }
    : raw;
  for (const [bucket, entries] of Object.entries(table)) {
    if (!entries || typeof entries !== 'object') continue;
    for (const key of Object.keys(entries)) {
      allowed.add(key);
      if (bucket === 'invariants') invariantCount += 1;
      else if (bucket === 'cognates') cognateCount += 1;
    }
  }
} catch {
  allowed = new Set();
}

const localeFiles = fs
  .readdirSync(localesDir)
  .filter((f) => f.endsWith('.json') && f !== 'en.json')
  .sort();

let failed = false;
console.log(
  `i18n coverage (threshold ${(THRESHOLD * 100).toFixed(0)}%, allowlist ${allowed.size} keys: ${invariantCount} invariants + ${cognateCount} cognates):`,
);
console.log(`en reference: ${total} keys\n`);

for (const file of localeFiles) {
  const locale = file.replace(/\.json$/, '');
  const data = readJson(path.join(localesDir, file));
  const sameAll = enKeys.filter((k) => data[k] === en[k]);
  const untranslated = sameAll.filter((k) => !allowed.has(k));
  const coverage = (total - untranslated.length) / total;
  const ok = coverage >= THRESHOLD;
  const mark = ok ? '✅' : '❌';
  console.log(
    `  ${mark} ${locale.padEnd(8)} ${(coverage * 100).toFixed(1).padStart(5)}%  untranslated ${String(untranslated.length).padStart(3)} (same ${sameAll.length}, allowlisted ${sameAll.length - untranslated.length})`,
  );
  if (!ok) {
    failed = true;
    for (const k of untranslated.slice(0, 15)) {
      console.log(`      - ${k}: "${String(en[k]).slice(0, 60)}"`);
    }
    if (untranslated.length > 15) console.log(`      ... and ${untranslated.length - 15} more`);
  }
}

if (failed) {
  console.error(`\n❌ i18n coverage below ${(THRESHOLD * 100).toFixed(0)}%.`);
  console.error(
    `Hint: translate listed keys, or add legitimately-untranslatable keys to scripts/i18n-allowlist.json.`,
  );
  process.exit(1);
} else {
  console.log(`\n✅ All ${localeFiles.length} locales meet coverage threshold.`);
}
