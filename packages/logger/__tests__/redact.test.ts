import { describe, it, expect } from 'vitest';
import { redactData, redactJsonString } from '../src/redact';
import { setLogPathContext } from '../src/path';

describe('redactData', () => {
  it('redacts sensitive keys and safe-paths absolute paths', () => {
    setLogPathContext({ homeDir: 'C:/Users/me' });
    const out = redactData({ apiKey: 'sk-secret', path: 'C:\\Users\\me\\doc.md' });
    expect(out?.apiKey).toBe('[REDACTED]');
    expect(out?.path).toBe('~/doc.md');
    expect(out?.fileName).toBe('doc.md');
  });

  it('keeps short relative paths', () => {
    const out = redactData({ path: 'doc.md' });
    expect(out?.path).toBe('doc.md');
  });

  it('redacts nested secrets', () => {
    const out = redactData({ nested: { password: 'x' } });
    expect((out?.nested as Record<string, unknown>).password).toBe('[REDACTED]');
  });
});

describe('redactJsonString', () => {
  it('parses and redacts JSON strings', () => {
    const out = redactJsonString('{"token":"abc","ok":true}');
    expect(out).toContain('[REDACTED]');
    expect(out).not.toContain('abc');
  });
});
