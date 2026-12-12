/**
 * Tests for the sanitize module.
 *
 * The sanitize module's getPurify() checks globalThis.DOMPurify first.
 * We set up a mock DOMPurify on globalThis before importing the module.
 */

import { describe, it, expect, beforeAll } from 'vitest';

// Create a mock DOMPurify that mimics DOMPurify's sanitize behavior
const mockSanitize = (html: string, config: any = {}): string => {
  if (!html) return '';

  let result = html;

  // Strip <script>...</script> and their content
  result = result.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');

  // Strip event handler attributes (onerror, onclick, etc.)
  result = result.replace(/\s+on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Strip javascript: URIs in href
  result = result.replace(/href="javascript:[^"]*"/gi, 'href=""');

  // If ALLOWED_TAGS is an empty array, strip all HTML tags (keep text)
  if (
    config.ALLOWED_TAGS &&
    Array.isArray(config.ALLOWED_TAGS) &&
    config.ALLOWED_TAGS.length === 0
  ) {
    result = result.replace(/<[^>]*>/g, '');
    return result;
  }

  // If ALLOWED_TAGS is specified but non-empty, remove unlisted tags (keep their inner content)
  if (config.ALLOWED_TAGS && Array.isArray(config.ALLOWED_TAGS) && config.ALLOWED_TAGS.length > 0) {
    result = result.replace(
      /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g,
      (match: string, tagName: string) => {
        if (config.ALLOWED_TAGS.includes(tagName)) return match;
        if (match.startsWith('</')) return '';
        return '';
      },
    );
  }

  return result;
};

// Set globalThis.DOMPurify before importing the sanitize module
beforeAll(() => {
  (globalThis as any).DOMPurify = {
    sanitize: mockSanitize,
  };
});

import { sanitize, sanitizeSvg, stripHtml, containsHtml, sanitizeExportDocument } from '../src/index';

describe('sanitize', () => {
  it('should remove script tags', () => {
    const result = sanitize('<script>alert(1)</script>');
    expect(result).not.toContain('<script>');
    expect(result).not.toContain('alert(1)');
  });

  it('should preserve safe HTML like paragraphs', () => {
    const result = sanitize('<p>Hello</p>');
    expect(result).toContain('<p>Hello</p>');
  });

  it('should remove event handler attributes from img tags', () => {
    const result = sanitize('<img src="x.png" onerror="alert(1)">');
    expect(result).toContain('src');
    expect(result).not.toContain('onerror');
    expect(result).not.toContain('alert');
  });

  it('should return empty string for empty input', () => {
    expect(sanitize('')).toBe('');
  });

  it('should preserve nested safe HTML', () => {
    const html = '<div><p>Hello <strong>World</strong></p></div>';
    const result = sanitize(html);
    expect(result).toContain('<strong>World</strong>');
  });

  it('should remove unsafe javascript: href attributes', () => {
    const result = sanitize('<a href="javascript:alert(1)">click</a>');
    expect(result).not.toContain('javascript:');
  });
});

describe('sanitizeSvg', () => {
  it('should sanitize SVG markup', () => {
    const svg = '<svg><circle cx="50" cy="50" r="40"/></svg>';
    const result = sanitizeSvg(svg);
    expect(result).toContain('<svg');
    expect(result).toContain('circle');
  });

  it('should remove script tags inside SVG', () => {
    const svg = '<svg><script>alert(1)</script><circle cx="50" cy="50" r="40"/></svg>';
    const result = sanitizeSvg(svg);
    expect(result).not.toContain('<script>');
    expect(result).not.toContain('alert');
  });
});

describe('stripHtml', () => {
  it('should strip all HTML tags leaving text content', () => {
    const result = stripHtml('<p>Hello <b>World</b></p>');
    expect(result).toContain('Hello');
    expect(result).toContain('World');
    expect(result).not.toMatch(/<\/?[a-zA-Z][^>]*>/);
  });

  it('should handle empty input in stripHtml', () => {
    expect(stripHtml('')).toBe('');
  });

  it('should handle text without HTML', () => {
    expect(stripHtml('Just plain text')).toContain('Just plain text');
  });
});

describe('containsHtml', () => {
  it('should return true for strings with HTML tags', () => {
    expect(containsHtml('<p>test</p>')).toBe(true);
  });

  it('should return false for plain text', () => {
    expect(containsHtml('plain text')).toBe(false);
  });

  it('should return false for empty string', () => {
    expect(containsHtml('')).toBe(false);
  });
});

describe('sanitizeExportDocument', () => {
  it('sanitizes the body but keeps trailing katex scripts', () => {
    const html = `<html><body class="export-body"><div>ok<script>alert(1)</script></div><!-- KaTeX JS --><script>katex.render();</script></body></html>`;
    const result = sanitizeExportDocument(html);
    expect(result).toContain('ok');
    expect(result).toContain('katex.render()');
    expect(result).not.toContain('alert(1)');
  });
});
