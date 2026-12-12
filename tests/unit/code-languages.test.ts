import { describe, expect, it } from 'vitest';
import { PINNED_LANGUAGES, searchCodeLanguages } from '@nexus-note/nexus-engine';

describe('searchCodeLanguages', () => {
  it('returns pinned entries for an empty query', () => {
    const out = searchCodeLanguages('');
    for (const pinned of PINNED_LANGUAGES) {
      expect(out).toContain(pinned);
    }
    expect(out.length).toBeLessThanOrEqual(12);
  });

  it('matches by name prefix first (canonical casing)', () => {
    const out = searchCodeLanguages('py');
    expect(out[0]).toBe('Python');
  });

  it('matches aliases', () => {
    // 'js' is an alias of JavaScript in language-data
    expect(searchCodeLanguages('js')).toContain('JavaScript');
  });

  it('is case-insensitive and returns no duplicates', () => {
    const out = searchCodeLanguages('TYPESCRIPT');
    expect(out).toContain('TypeScript');
    expect(new Set(out).size).toBe(out.length);
  });

  it('respects the limit and unknown queries', () => {
    expect(searchCodeLanguages('py', 2).length).toBeLessThanOrEqual(2);
    expect(searchCodeLanguages('zzz-no-such-lang')).toEqual([]);
  });
});
