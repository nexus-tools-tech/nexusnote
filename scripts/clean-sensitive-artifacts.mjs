#!/usr/bin/env node
/**
 * Remove build artifacts that may embed local .env values.
 * Does NOT touch .env, signing/, or tauri.updater.conf.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const targets = [
  'apps/desktop/dist',
  'dist',
  'src-tauri/target',
  'target',
  'target-ci',
  'release-assets',
];

for (const rel of targets) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) continue;
  fs.rmSync(abs, { recursive: true, force: true });
  console.log(`[clean-sensitive] removed ${rel}/`);
}

console.log('[clean-sensitive] done (secrets in .env / signing/ were not modified)');
