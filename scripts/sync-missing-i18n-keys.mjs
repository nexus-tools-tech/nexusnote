#!/usr/bin/env node
/**
 * Copy missing keys from en.json into other locale files (English fallback).
 * Run: node scripts/sync-missing-i18n-keys.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const localesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'packages/i18n/src/locales');
const en = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8'));
const targets = ['de', 'es', 'fr', 'ja', 'ko', 'pt-BR', 'ru', 'zh-TW'];

let copied = 0;
for (const locale of targets) {
  const file = path.join(localesDir, `${locale}.json`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(en)) {
    if (!(key in data)) {
      data[key] = value;
      copied += 1;
    }
  }
  const sorted = Object.fromEntries(Object.keys(data).sort().map((k) => [k, data[k]]));
  fs.writeFileSync(file, `${JSON.stringify(sorted, null, 2)}\n`);
}

console.log(`[i18n] filled ${copied} missing keys across ${targets.length} locales`);
