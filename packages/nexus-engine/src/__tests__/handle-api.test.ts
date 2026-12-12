import { describe, it, expect } from 'vitest';
import { lineRangeInMarkdown } from '../line-range';

describe('lineRangeInMarkdown', () => {
  it('returns 1-based line range for a single-line snippet', () => {
    const md = '# Title\n\nBody line\n';
    expect(lineRangeInMarkdown(md, 'Body line')).toEqual({ startLine: 3, endLine: 3 });
  });

  it('returns multi-line range when snippet spans lines', () => {
    const md = 'a\nb\nc\nd\n';
    expect(lineRangeInMarkdown(md, 'b\nc')).toEqual({ startLine: 2, endLine: 3 });
  });

  it('falls back to line 1 when snippet is missing', () => {
    expect(lineRangeInMarkdown('hello', 'missing')).toEqual({ startLine: 1, endLine: 1 });
  });
});
