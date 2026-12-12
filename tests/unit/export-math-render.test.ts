/**
 * Sprint 3.1: Verify export math post-processing produces rendered KaTeX DOM.
 *
 * comrak outputs placeholder spans (katex-inline / katex-display with raw LaTeX).
 * Exported HTML runs the same katex.render() pass as build_html_document in export.rs.
 * This test asserts the output contains `.katex` elements (acceptance #5).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { JSDOM } from 'jsdom';
import katex from 'katex';

const GOLDEN_DIR = resolve(__dirname, '..', 'golden');

/** Mirror of export.rs DOMContentLoaded KaTeX post-processing. */
function applyExportKatexPostProcess(document: Document): void {
  const mathSpans = document.querySelectorAll('[data-math-style]');
  mathSpans.forEach((span) => {
    const displayMode = span.getAttribute('data-math-style') === 'display';
    const latex = span.textContent || '';
    if (!latex.trim()) return;
    katex.render(latex, span as HTMLElement, {
      displayMode,
      throwOnError: false,
      output: 'html',
    });
  });
}

describe('Export math KaTeX post-processing', () => {
  it('export-math.expected.html renders .katex elements after post-process', () => {
    const bodyHtml = readFileSync(resolve(GOLDEN_DIR, 'export-math.expected.html'), 'utf-8');
    const dom = new JSDOM(`<!DOCTYPE html><html><body>${bodyHtml}</body></html>`);
    applyExportKatexPostProcess(dom.window.document);

    const katexEls = dom.window.document.querySelectorAll('.katex');
    expect(katexEls.length).toBeGreaterThan(3);

    const inline = dom.window.document.querySelectorAll('.katex-inline .katex');
    const display = dom.window.document.querySelectorAll('.katex-display .katex');
    expect(inline.length).toBeGreaterThan(0);
    expect(display.length).toBeGreaterThan(0);
  });

  it('footnotes section in export-math fixture is preserved', () => {
    const bodyHtml = readFileSync(resolve(GOLDEN_DIR, 'export-math.expected.html'), 'utf-8');
    expect(bodyHtml).toContain('footnotes');
    expect(bodyHtml).toContain('fnref');
  });
});
