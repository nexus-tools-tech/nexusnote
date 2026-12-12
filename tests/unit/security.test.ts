/**
 * Security tests — verify that:
 *   1. CSP strings are consistent across the codebase
 *   2. Sanitize module exports are correct
 *   3. Code doesn't regress on known safety patterns
 *
 * Per product doc §8 and technical doc §8.2 / §3.1:
 * "必须用 DOMPurify 净化所有渲染输出，并配置严格 CSP"
 *
 * CSP is sourced from packages/ipc/src/csp.ts — THE single source of truth.
 * DOMPurify runtime behavior is tested in packages/sanitize/__tests__/.
 */

import { describe, it, expect } from 'vitest';
import { PRODUCTION_CSP, DEV_CSP, isProductionCompliant, parseCsp } from '@nexus-note/ipc/csp';
import { sanitize, sanitizeSvg, stripHtml } from '@nexus-note/sanitize';

describe('Security — CSP Baseline', () => {
  it('PRODUCTION_CSP should NOT allow script-src unsafe-inline', () => {
    expect(PRODUCTION_CSP).toContain("script-src 'self'");
    expect(PRODUCTION_CSP).not.toContain('script-src *');
    const parsed = parseCsp(PRODUCTION_CSP);
    expect(parsed.get('script-src')).not.toContain("'unsafe-inline'");
    expect(parsed.get('script-src')).not.toContain("'unsafe-eval'");
  });

  it('PRODUCTION_CSP should be production-compliant', () => {
    expect(isProductionCompliant(PRODUCTION_CSP)).toBe(true);
  });

  it('DEV_CSP should be more permissive than production', () => {
    expect(isProductionCompliant(DEV_CSP)).toBe(false);
    const parsed = parseCsp(DEV_CSP);
    expect(parsed.get('script-src')).toContain("'unsafe-inline'");
    expect(parsed.get('script-src')).toContain("'unsafe-eval'");
  });

  it('DEV_CSP should still restrict connect-src', () => {
    expect(DEV_CSP).toContain("connect-src 'self' ipc:");
    expect(DEV_CSP).not.toContain('connect-src *');
  });

  it('PRODUCTION_CSP should restrict connect-src to IPC only', () => {
    expect(PRODUCTION_CSP).toContain("connect-src 'self' ipc:");
    expect(PRODUCTION_CSP).not.toContain('connect-src *');
  });

  it('PRODUCTION_CSP should NOT allow remote font loading', () => {
    expect(PRODUCTION_CSP).toContain("font-src 'self' data:");
    expect(PRODUCTION_CSP).not.toContain('font-src *');
    expect(PRODUCTION_CSP).not.toContain('https://fonts.googleapis.com');
  });

  it('CSP strings should be parseable and structurally valid', () => {
    const parsed = parseCsp(PRODUCTION_CSP);
    expect(parsed.get('default-src')).toContain("'self'");
    expect(parsed.get('script-src')).toContain("'self'");
    expect(parsed.get('style-src')).toContain("'unsafe-inline'");
  });

  it('PRODUCTION_CSP should allow style-src unsafe-inline (KaTeX/Mermaid)', () => {
    expect(PRODUCTION_CSP).toContain("style-src 'self' 'unsafe-inline'");
  });

  it('isProductionCompliant should reject CSP with wildcard script-src', () => {
    expect(isProductionCompliant("default-src 'self'; script-src *")).toBe(false);
  });

  it('parseCsp should handle empty and malformed CSP', () => {
    expect(parseCsp('').size).toBe(0);
    expect(parseCsp('  ').size).toBe(0);
  });
});

describe('Security — Sanitize Module API', () => {
  it('should export sanitize function', () => {
    expect(typeof sanitize).toBe('function');
  });

  it('should export sanitizeSvg function', () => {
    expect(typeof sanitizeSvg).toBe('function');
  });

  it('should export stripHtml function', () => {
    expect(typeof stripHtml).toBe('function');
  });

  it('sanitize should handle empty input', () => {
    expect(sanitize('')).toBe('');
    expect(sanitize('   ')).toBe('   ');
  });

  it('sanitize should not throw on regular HTML', () => {
    expect(() => sanitize('<p>Hello World</p>')).not.toThrow();
    expect(() => sanitize('<div><span>nested</span></div>')).not.toThrow();
  });

  it('sanitizeSvg should handle empty input', () => {
    expect(sanitizeSvg('')).toBe('');
  });

  it('stripHtml should handle plain text', () => {
    expect(stripHtml('plain text')).toBe('plain text');
    expect(stripHtml('')).toBe('');
  });
});

describe('Security — CSP Compliance Check', () => {
  it('should detect non-compliant CSP patterns', () => {
    expect(isProductionCompliant("default-src 'self'; script-src 'self' 'unsafe-inline'")).toBe(
      false,
    );
    expect(isProductionCompliant("default-src 'self'; script-src 'self'")).toBe(true);
  });

  it('should reject CSP without default-src', () => {
    expect(isProductionCompliant("script-src 'self'")).toBe(false);
  });
});
