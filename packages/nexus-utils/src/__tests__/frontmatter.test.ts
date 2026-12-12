import { describe, it, expect } from 'vitest';
import { extractFrontmatter, stripFrontmatter } from '../frontmatter';

describe('frontmatter (nexus-utils)', () => {
  it('extracts title and tags from YAML frontmatter', () => {
    const text = `---
title: My Document
tags: [dev, testing]
---

# Content`;
    const fm = extractFrontmatter(text);
    expect(fm?.title).toBe('My Document');
    expect(fm?.tags).toEqual(['dev', 'testing']);
  });

  it('stripFrontmatter removes block and keeps body', () => {
    const text = `---
title: Test
---

# Body`;
    expect(stripFrontmatter(text)).toBe('\n# Body');
  });

  it('returns null when frontmatter is incomplete', () => {
    expect(extractFrontmatter('---\ntitle: Broken\n')).toBeNull();
  });
});
