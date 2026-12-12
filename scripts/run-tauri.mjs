import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const overlayPath = path.join(root, 'tauri.updater.conf.json');

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error('[run-tauri] Usage: node scripts/run-tauri.mjs <dev|build|...> [extra tauri args...]');
  process.exit(1);
}

const tauriMode = args[0] === 'dev' ? 'dev' : 'production';

const prepare = spawnSync('node', ['scripts/prepare-updater-config.mjs', tauriMode], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (prepare.status !== 0) {
  process.exit(prepare.status ?? 1);
}

const pdfium = spawnSync('node', ['scripts/setup-pdfium.mjs'], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (pdfium.status !== 0) {
  process.exit(pdfium.status ?? 1);
}

const tauriArgs = [...args];
const hmrOverlay = path.join(root, 'tauri.hmr-dev.json');
if (tauriMode === 'dev' && fs.existsSync(hmrOverlay)) {
  tauriArgs.push('--config', hmrOverlay);
}
if (fs.existsSync(overlayPath)) {
  tauriArgs.push('--config', 'tauri.updater.conf.json');
}

const result = spawnSync('pnpm', ['exec', 'tauri', ...tauriArgs], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

process.exit(result.status ?? 1);
