/**
 * Unit tests for CSP module — production & dev policy validation.
 * P0-1: Single source of truth for Content Security Policy.
 */

import { describe, it, expect } from 'vitest';
import {
  PRODUCTION_CSP,
  DEV_CSP,
  isProductionCompliant,
  parseCsp,
  cspEquals,
} from '@nexus-note/ipc/csp';

describe('PRODUCTION_CSP', () => {
  it('should not allow script-src unsafe-inline', () => {
    const parsed = parseCsp(PRODUCTION_CSP);
    const scriptSrc = parsed.get('script-src');
    expect(scriptSrc).toBeDefined();
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });

  it('should allow style-src unsafe-inline for KaTeX/Mermaid', () => {
    const parsed = parseCsp(PRODUCTION_CSP);
    const styleSrc = parsed.get('style-src');
    expect(styleSrc).toContain("'unsafe-inline'");
  });

  it('should restrict connect-src to IPC', () => {
    expect(PRODUCTION_CSP).toContain("connect-src 'self' ipc:");
    expect(PRODUCTION_CSP).not.toContain('connect-src *');
  });

  it('should pass isProductionCompliant check', () => {
    expect(isProductionCompliant(PRODUCTION_CSP)).toBe(true);
  });

  it('should not contain unsafe-eval anywhere', () => {
    expect(PRODUCTION_CSP).not.toContain("'unsafe-eval'");
  });
});

describe('DEV_CSP', () => {
  it('should be more permissive than production', () => {
    expect(isProductionCompliant(DEV_CSP)).toBe(false);
  });

  it('should allow HMR via unsafe-inline and unsafe-eval', () => {
    const parsed = parseCsp(DEV_CSP);
    const scriptSrc = parsed.get('script-src');
    expect(scriptSrc).toContain("'unsafe-inline'");
    expect(scriptSrc).toContain("'unsafe-eval'");
  });

  it('should still restrict connect-src to IPC and localhost', () => {
    expect(DEV_CSP).toContain("connect-src 'self' ipc:");
    expect(DEV_CSP).not.toContain('connect-src *');
  });
});

describe('parseCsp', () => {
  it('should parse a valid CSP string', () => {
    const csp = "default-src 'self'; script-src 'self'";
    const parsed = parseCsp(csp);
    expect(parsed.size).toBe(2);
    expect(parsed.get('default-src')).toEqual(["'self'"]);
    expect(parsed.get('script-src')).toEqual(["'self'"]);
  });

  it('should handle empty CSP', () => {
    expect(parseCsp('').size).toBe(0);
    expect(parseCsp('  ').size).toBe(0);
  });

  it('should handle multiple values per directive', () => {
    const csp = "img-src 'self' data: blob:";
    const parsed = parseCsp(csp);
    const imgSrc = parsed.get('img-src');
    expect(imgSrc).toHaveLength(3);
  });
});

describe('isProductionCompliant', () => {
  it('should reject CSP with script-src unsafe-inline', () => {
    expect(isProductionCompliant("default-src 'self'; script-src 'self' 'unsafe-inline'")).toBe(
      false,
    );
  });

  it('should reject CSP with wildcard script-src', () => {
    expect(isProductionCompliant("default-src 'self'; script-src *")).toBe(false);
  });

  it('should reject CSP without default-src', () => {
    expect(isProductionCompliant("script-src 'self'")).toBe(false);
  });

  it('should accept valid strict CSP', () => {
    expect(isProductionCompliant("default-src 'self'; script-src 'self'")).toBe(true);
  });
});

describe('cspEquals', () => {
  it('should return true for identical CSP strings', () => {
    expect(cspEquals("default-src 'self'", "default-src 'self'")).toBe(true);
  });

  it('should return false for different CSP strings', () => {
    expect(cspEquals("default-src 'self'", "default-src 'none'")).toBe(false);
  });

  it('should handle empty CSP', () => {
    expect(cspEquals('', '')).toBe(true);
  });
});
