#!/usr/bin/env node
/**
 * Downloads PDFium prebuilt binaries into src-tauri/binaries/ for Tauri resources bundling.
 * Produces:
 *   - pdfium-{target-triple}.{dll|so|dylib}  (bundled via tauri resources)
 *   - pdfium.dll / libpdfium.* at binaries/ and binaries/bin/ (dev + pdf_render lookup)
 * @see https://github.com/bblanchon/pdfium-binaries
 */
import { mkdir, writeFile, copyFile, rm, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../src-tauri/binaries');
/** Must match `pdfium_*` feature in src-tauri/Cargo.toml (pdfium-render crate). */
const RELEASE = 'chromium/6721';
const API_VERSION = '6721';

const TARGETS = {
  'x86_64-pc-windows-msvc': {
    url: 'pdfium-win-x64.tgz',
    file: 'pdfium.dll',
    out: 'pdfium-x86_64-pc-windows-msvc.dll',
  },
  'aarch64-apple-darwin': {
    url: 'pdfium-mac-arm64.tgz',
    file: 'libpdfium.dylib',
    out: 'pdfium-aarch64-apple-darwin.dylib',
  },
  'x86_64-apple-darwin': {
    url: 'pdfium-mac-x64.tgz',
    file: 'libpdfium.dylib',
    out: 'pdfium-x86_64-apple-darwin.dylib',
  },
  'x86_64-unknown-linux-gnu': {
    url: 'pdfium-linux-x64.tgz',
    file: 'libpdfium.so',
    out: 'pdfium-x86_64-unknown-linux-gnu.so',
  },
};

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function findLibraryFile(root, fileName) {
  const direct = path.join(root, fileName);
  if (existsSync(direct)) return direct;
  for (const sub of ['bin', 'lib']) {
    const nested = path.join(root, sub, fileName);
    if (existsSync(nested)) return nested;
  }
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        const hit = await walk(full);
        if (hit) return hit;
      } else if (entry.name === fileName) {
        return full;
      }
    }
    return null;
  }
  return walk(root);
}

async function installCopies(src, spec) {
  const externalBinPath = path.join(OUT_DIR, spec.out);
  const devRoot = path.join(OUT_DIR, spec.file);
  const devBin = path.join(OUT_DIR, 'bin', spec.file);

  await mkdir(path.dirname(devBin), { recursive: true });
  await copyFile(src, externalBinPath);
  await copyFile(src, devRoot);
  await copyFile(src, devBin);
  console.log('Installed PDFium:');
  console.log('  externalBin:', externalBinPath);
  console.log('  dev lookup :', devRoot);
  console.log('  dev lookup :', devBin);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const host =
    process.arch === 'arm64' && process.platform === 'darwin'
      ? 'aarch64-apple-darwin'
      : process.platform === 'darwin'
        ? 'x86_64-apple-darwin'
        : process.platform === 'win32'
          ? 'x86_64-pc-windows-msvc'
          : 'x86_64-unknown-linux-gnu';

  const spec = TARGETS[host];
  if (!spec) {
    console.warn('Unsupported host for auto PDFium download:', host);
    process.exit(0);
  }

  const externalBinPath = path.join(OUT_DIR, spec.out);
  const devRoot = path.join(OUT_DIR, spec.file);
  if (existsSync(externalBinPath) && existsSync(devRoot)) {
    console.log('PDFium already present:', externalBinPath);
    return;
  }

  // Reuse a previously extracted library without re-downloading.
  const existing = await findLibraryFile(OUT_DIR, spec.file);
  if (existing) {
    await installCopies(existing, spec);
    return;
  }

  const base = `https://github.com/bblanchon/pdfium-binaries/releases/download/${RELEASE}/${spec.url}`;
  console.log('Downloading', base);
  const buf = await download(base);

  const tmpArchive = path.join(OUT_DIR, '_pdfium-dl.tgz');
  const tmpExtract = path.join(OUT_DIR, '_pdfium-extract');
  await writeFile(tmpArchive, buf);
  await rm(tmpExtract, { recursive: true, force: true });
  await mkdir(tmpExtract, { recursive: true });

  try {
    const { execSync } = await import('node:child_process');
    execSync(`tar -xzf "${tmpArchive}" -C "${tmpExtract}"`, { stdio: 'inherit' });
    const extracted = await findLibraryFile(tmpExtract, spec.file);
    if (!extracted) {
      throw new Error(`Could not find ${spec.file} inside ${spec.url}`);
    }
    await installCopies(extracted, spec);
    await writeFile(path.join(OUT_DIR, 'pdfium-api-version.txt'), `${API_VERSION}\n`, 'utf8');
  } finally {
    await rm(tmpArchive, { force: true });
    await rm(tmpExtract, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
