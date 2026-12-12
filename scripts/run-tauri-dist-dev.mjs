/**
 * Dev mode: production dist + vite preview on 127.0.0.1:12826 (matches packaged UI).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDevOverlay = path.join(root, 'tauri.dist-dev.json');
const updaterOverlay = path.join(root, 'tauri.updater.conf.json');
const distIndex = path.join(root, 'apps/desktop/dist/index.html');

function run(cmd, args) {
  const result = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

if (!fs.existsSync(distDevOverlay)) {
  console.error('[run-tauri-dist-dev] Missing tauri.dist-dev.json');
  process.exit(1);
}

console.log('[run-tauri-dist-dev] Pre-building dist, then Tauri → http://127.0.0.1:12826');

run('node', ['scripts/prepare-updater-config.mjs', 'dist-dev']);
run('node', ['scripts/setup-pdfium.mjs']);
run('node', ['scripts/copy-mermaid-vendor.mjs']);

if (!fs.existsSync(distIndex)) {
  console.log('[run-tauri-dist-dev] dist/ missing or incomplete — running production vite build…');
  run('pnpm', ['--filter', '@nexus-note/desktop', 'build']);
} else {
  console.log('[run-tauri-dist-dev] Rebuilding frontend (pnpm dev always ships latest sources)…');
  run('pnpm', ['--filter', '@nexus-note/desktop', 'build']);
}

const tauriArgs = ['dev', '--config', distDevOverlay];
if (fs.existsSync(updaterOverlay)) {
  tauriArgs.push('--config', updaterOverlay);
}

tauriArgs.push(...process.argv.slice(2));

console.log('[run-tauri-dist-dev] Starting Tauri (Note: Cargo will compile Rust backend in background; for frontend fast HMR use "pnpm dev:hmr")…');
run('pnpm', ['exec', 'tauri', ...tauriArgs]);
