import { describe, it, expect } from 'vitest';
import { sanitizeForFile, MAX_ERROR_STRING_LEN, MAX_STACK_LEN } from '../src/sanitize';

describe('sanitizeForFile', () => {
  it('omits content-heavy fields', () => {
    const out = sanitizeForFile({
      preview: '| a | b |\n|---|---|',
      path: 'doc.md',
      count: 3,
    });
    expect(out?.preview).toMatch(/^\[omitted \d+ chars\]$/);
    expect(out?.path).toBe('doc.md');
    expect(out?.count).toBe(3);
  });

  it('truncates long generic strings', () => {
    const long = 'x'.repeat(600);
    const out = sanitizeForFile({ label: long });
    expect(String(out?.label)).toMatch(/…\[\+88 chars\]$/);
  });

  it('preserves stack traces up to limit', () => {
    const stack = 'at foo\n'.repeat(50);
    const out = sanitizeForFile({ stack });
    expect(String(out?.stack)).toContain('at foo');
    expect(String(out?.stack)).not.toMatch(/^\[omitted/);
  });

  it('redacts secrets before sanitizing', () => {
    const out = sanitizeForFile({ apiKey: 'sk-secret-key', path: 'a.md' });
    expect(out?.apiKey).toBe('[REDACTED]');
    expect(out?.path).toBe('a.md');
  });

  it('summarizes large arrays on content keys', () => {
    const out = sanitizeForFile({ headers: ['a', 'b', 'c'] });
    expect(out?.headers).toBe('[array len=3]');
  });

  it('truncates error strings at MAX_ERROR_STRING_LEN', () => {
    const longError = 'e'.repeat(MAX_ERROR_STRING_LEN + 50);
    const out = sanitizeForFile({ error: longError });
    const value = String(out?.error);
    expect(value.length).toBeLessThan(longError.length);
    expect(value).toMatch(/…\[\+50 chars\]$/);
  });

  it('truncates stack at MAX_STACK_LEN', () => {
    const longStack = 'at fn\n'.repeat(500);
    const out = sanitizeForFile({ stack: longStack });
    const value = String(out?.stack);
    expect(value.length).toBeLessThanOrEqual(MAX_STACK_LEN + 32);
    expect(value).toContain('at fn');
  });

  it('attaches fileName when path key is present', () => {
    const out = sanitizeForFile({ path: 'C:/Users/me/projects/ws/docs/note.md' });
    expect(out?.fileName).toBe('note.md');
  });
});
