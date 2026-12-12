/**
 * CI script: ensure placeholder tokens match across all locale files.
 *
 * Usage: npx tsx scripts/check-i18n-placeholders.ts
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const I18N_DIR = path.resolve(__dirname, '..', 'packages', 'i18n', 'src', 'locales');

const PLACEHOLDER_RE = /\{[a-zA-Z0-9_]+\}/g;

function extractPlaceholders(value: string): string[] {
  return (value.match(PLACEHOLDER_RE) ?? []).sort();
}

const enPath = path.join(I18N_DIR, 'en.json');
const en = JSON.parse(fs.readFileSync(enPath, 'utf-8')) as Record<string, string>;
const localeFiles = fs.readdirSync(I18N_DIR).filter((f) => f.endsWith('.json') && f !== 'registry.ts');

const errors: string[] = [];

for (const file of localeFiles) {
  const locale = file.replace(/\.json$/, '');
  const data = JSON.parse(fs.readFileSync(path.join(I18N_DIR, file), 'utf-8')) as Record<string, string>;

  for (const [key, enValue] of Object.entries(en)) {
    const value = data[key];
    if (value === undefined) continue;

    const enPh = extractPlaceholders(enValue).join(',');
    const locPh = extractPlaceholders(value).join(',');
    if (enPh !== locPh) {
      errors.push(`[${locale}] "${key}": expected {${enPh}} got {${locPh}}`);
    }
  }
}

if (errors.length === 0) {
  console.log(`✅ Placeholder tokens match across ${localeFiles.length} locale files.`);
  process.exit(0);
}

console.error(`❌ ${errors.length} placeholder mismatch(es):\n`);
for (const err of errors.slice(0, 30)) {
  console.error(`  ${err}`);
}
if (errors.length > 30) {
  console.error(`  ... and ${errors.length - 30} more`);
}
process.exit(1);
