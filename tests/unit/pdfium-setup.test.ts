import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binaries = path.join(root, 'src-tauri', 'binaries');
const EXPECTED_API_VERSION = '6721';

describe('PDFium setup', () => {
  it('places dev and externalBin PDFium libraries for the host platform', () => {
    // Mirror scripts/setup-pdfium.mjs TARGETS: after `pnpm prepare:pdfium` the
    // host library must exist as externalBin + dev lookup copies. On Windows
    // those are the .dll names asserted before; on Linux/macOS CI the host
    // .so/.dylib names apply instead (the old Windows-only assertion failed
    // every clean ubuntu CI checkout even after prepare:pdfium ran).
    const host =
      process.platform === 'win32'
        ? { file: 'pdfium.dll', out: 'pdfium-x86_64-pc-windows-msvc.dll' }
        : process.platform === 'darwin'
          ? process.arch === 'arm64'
            ? { file: 'libpdfium.dylib', out: 'pdfium-aarch64-apple-darwin.dylib' }
            : { file: 'libpdfium.dylib', out: 'pdfium-x86_64-apple-darwin.dylib' }
          : { file: 'libpdfium.so', out: 'pdfium-x86_64-unknown-linux-gnu.so' };
    expect(existsSync(path.join(binaries, host.out))).toBe(true);
    expect(existsSync(path.join(binaries, host.file))).toBe(true);
    expect(existsSync(path.join(binaries, 'bin', host.file))).toBe(true);
  });

  it('pins PDFium API version to match pdfium-render feature in Cargo.toml', () => {
    const versionFile = path.join(binaries, 'pdfium-api-version.txt');
    if (!existsSync(versionFile)) return;
    const version = readFileSync(versionFile, 'utf8').trim();
    expect(version).toBe(EXPECTED_API_VERSION);
  });
});