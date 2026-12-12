import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'tests', 'fixtures');

/** Minimal valid PDF (one empty page) for smoke tests. */
const MINIMAL_PDF = `%PDF-1.4
1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj
2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj
3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>endobj
xref
0 4
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
trailer<< /Size 4 /Root 1 0 R >>
startxref
190
%%EOF`;

describe('document format fixtures', () => {
  it('provides a minimal PDF fixture for integration smoke', () => {
    mkdirSync(fixtures, { recursive: true });
    const pdfPath = path.join(fixtures, 'smoke.pdf');
    if (!existsSync(pdfPath)) {
      writeFileSync(pdfPath, MINIMAL_PDF);
    }
    const buf = readFileSync(pdfPath);
    expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('provides a minimal PNG fixture for image smoke', () => {
    mkdirSync(fixtures, { recursive: true });
    const pngPath = path.join(fixtures, 'smoke.png');
    if (!existsSync(pngPath)) {
      // 1x1 transparent PNG
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      );
      writeFileSync(pngPath, png);
    }
    expect(existsSync(pngPath)).toBe(true);
  });
});
