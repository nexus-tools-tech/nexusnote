/**
 * CI script: validate that all locale files have identical key sets.
 *
 * Usage: npx tsx scripts/check-i18n-keys.ts
 * Exit code 0 = OK, 1 = mismatch detected.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.resolve(__dirname, '..', 'packages', 'i18n', 'src', 'locales');

interface ValidationError {
  locale: string;
  type: 'missing_key' | 'extra_key' | 'file_missing';
  key?: string;
  detail?: string;
}

const errors: ValidationError[] = [];
const localeData = new Map<string, Record<string, string>>();

const localeFiles = fs
  .readdirSync(I18N_DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));

if (!localeFiles.includes('en')) {
  console.error('❌ Missing reference locale: en.json');
  process.exit(1);
}

const LOCALES = localeFiles.sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));

// ── Load all locale files ──────────────────────────────────────

for (const lc of LOCALES) {
  const filePath = path.join(I18N_DIR, `${lc}.json`);
  if (!fs.existsSync(filePath)) {
    errors.push({ locale: lc, type: 'file_missing', detail: filePath });
    continue;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const data = JSON.parse(raw);
    localeData.set(lc, data);
  } catch (e) {
    errors.push({
      locale: lc,
      type: 'file_missing',
      detail: `Failed to parse ${filePath}: ${e instanceof Error ? e.message : String(e)}`,
    });
  }
}

if (errors.length > 0) {
  console.error('❌ Failed to load locale files:');
  for (const err of errors) {
    console.error(`  - ${err.locale}: ${err.type} — ${err.detail ?? err.key}`);
  }
  process.exit(1);
}

// ── Build reference key set ────────────────────────────────────

const reference = localeData.get('en')!;
const referenceKeys = new Set(Object.keys(reference));

// ── Validate each locale against reference ─────────────────────

for (const lc of LOCALES) {
  const data = localeData.get(lc)!;
  const localeKeys = new Set(Object.keys(data));

  for (const key of referenceKeys) {
    if (!localeKeys.has(key)) {
      errors.push({ locale: lc, type: 'missing_key', key });
    }
  }

  for (const key of localeKeys) {
    if (!referenceKeys.has(key)) {
      errors.push({ locale: lc, type: 'extra_key', key });
    }
  }
}

// ── Report ─────────────────────────────────────────────────────

if (errors.length === 0) {
  const keyCount = referenceKeys.size;
  console.log(`✅ All ${LOCALES.length} locale files are consistent (${keyCount} keys each).`);
  process.exit(0);
} else {
  console.error(`❌ ${errors.length} inconsistencies found across locale files:\n`);

  const missing = errors.filter((e) => e.type === 'missing_key');
  const extra = errors.filter((e) => e.type === 'extra_key');

  if (missing.length > 0) {
    console.error('Missing keys (present in en but not in other locales):');
    for (const err of missing) {
      console.error(`  [${err.locale}] missing: "${err.key}"`);
    }
  }

  if (extra.length > 0) {
    console.error('\nExtra keys (present in other locales but not in en):');
    for (const err of extra) {
      console.error(`  [${err.locale}] extra: "${err.key}"`);
    }
  }

  console.error(`\nHint: run "npx tsx scripts/check-i18n-keys.ts" locally to verify.`);
  process.exit(1);
}
