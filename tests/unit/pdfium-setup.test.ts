import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binaries = path.join(root, 'src-tauri', 'binaries');
const EXPECTED_API_VERSION = '6721';

describe('PDFium setup', () => {
  it('places dev and externalBin PDFium libraries for Windows x64', () => {
    const external = path.join(binaries, 'pdfium-x86_64-pc-windows-msvc.dll');
    const devRoot = path.join(binaries, 'pdfium.dll');
    const devBin = path.join(binaries, 'bin', 'pdfium.dll');
    expect(existsSync(external)).toBe(true);
    expect(existsSync(devRoot)).toBe(true);
    expect(existsSync(devBin)).toBe(true);
  });

  it('pins PDFium API version to match pdfium-render feature in Cargo.toml', () => {
    const versionFile = path.join(binaries, 'pdfium-api-version.txt');
    if (!existsSync(versionFile)) return;
    const version = readFileSync(versionFile, 'utf8').trim();
    expect(version).toBe(EXPECTED_API_VERSION);
  });
});
