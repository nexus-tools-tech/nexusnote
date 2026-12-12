/**
 * Copy mermaid.min.js into the desktop public folder so the hidden iframe
 * can load it via <script src> — avoids Vite ESM pre-bundle breaking
 * mermaid v11's relative diagram chunk imports.
 */
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [
  resolve(root, 'packages/mermaid-host/node_modules/mermaid/dist/mermaid.min.js'),
  resolve(root, 'node_modules/.pnpm/mermaid@11.15.0/node_modules/mermaid/dist/mermaid.min.js'),
];

const src = candidates.find((p) => existsSync(p));
if (!src) {
  console.error('[copy-mermaid-vendor] mermaid.min.js not found — run pnpm install');
  process.exit(1);
}

const dest = resolve(root, 'apps/desktop/public/vendor/mermaid.min.js');
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log(`[copy-mermaid-vendor] ${dest}`);
