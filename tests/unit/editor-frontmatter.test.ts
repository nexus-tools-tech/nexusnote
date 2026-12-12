import { describe, it, expect } from 'vitest';
import { extractFrontmatter, stripFrontmatter } from '@nexus-note/nexus-utils';

describe('extractFrontmatter', () => {
  it('should extract YAML frontmatter with title and tags', () => {
    const text = `---
title: My Document
tags: [dev, testing]
---

# Content here`;
    const fm = extractFrontmatter(text);

    expect(fm).not.toBeNull();
    expect(fm!.title).toBe('My Document');
    expect(fm!.tags).toEqual(['dev', 'testing']);
  });

  it('should parse tags as comma-separated string', () => {
    const text = `---
tags: dev, testing, docs
---

Body`;
    const fm = extractFrontmatter(text);

    expect(fm).not.toBeNull();
    expect(fm!.tags).toEqual(['dev', 'testing', 'docs']);
  });

  it('should extract date field', () => {
    const text = `---
date: 2024-01-15
---

Body`;
    const fm = extractFrontmatter(text);

    expect(fm).not.toBeNull();
    expect(fm!.date).toBe('2024-01-15');
  });

  it('should extract author field', () => {
    const text = `---
author: John Doe
---

Body`;
    const fm = extractFrontmatter(text);

    expect(fm).not.toBeNull();
    expect(fm!.author).toBe('John Doe');
  });

  it('should handle custom key-value pairs beyond the known fields', () => {
    const text = `---
status: draft
version: 2
---

Body`;
    const fm = extractFrontmatter(text);

    expect(fm).not.toBeNull();
    expect(fm!.status).toBe('draft');
    expect(fm!.version).toBe('2');
  });

  it('should return null for content without frontmatter', () => {
    const text = '# Just a heading\n\nNo frontmatter here.';
    const fm = extractFrontmatter(text);
    expect(fm).toBeNull();
  });

  it('should return null for empty string', () => {
    const fm = extractFrontmatter('');
    expect(fm).toBeNull();
  });

  it('should return null when --- delimiter is incomplete', () => {
    const text = '---\ntitle: Broken\n';
    const fm = extractFrontmatter(text);
    // No closing ---, so should be null
    expect(fm).toBeNull();
  });

  it('should handle frontmatter with no body', () => {
    const text = `---
title: Only Frontmatter
---`;
    const fm = extractFrontmatter(text);
    expect(fm).not.toBeNull();
    expect(fm!.title).toBe('Only Frontmatter');
  });

  it('should strip quotes from values', () => {
    const text = `---
title: "Quoted Title"
author: 'Single Quoted'
---

Body`;
    const fm = extractFrontmatter(text);
    expect(fm).not.toBeNull();
    expect(fm!.title).toBe('Quoted Title');
    expect(fm!.author).toBe('Single Quoted');
  });

  it('parses nested author map after empty value', () => {
    const text = `---
author:
  name: Jane
---

Body`;
    const fm = extractFrontmatter(text);
    expect(fm).not.toBeNull();
    expect(fm!.author).toEqual({ name: 'Jane' });
    expect((fm!.author as { name: string }).name).toBe('Jane');
  });
});

describe('stripFrontmatter', () => {
  it('should remove frontmatter block and return body', () => {
    const text = `---
title: Test
---

# Body Content`;
    const body = stripFrontmatter(text);
    // The regex leaves a leading newline since \n? only eats one newline after ---
    expect(body).toBe('\n# Body Content');
  });

  it('should return original text when no frontmatter exists', () => {
    const text = 'Just content without frontmatter.';
    const body = stripFrontmatter(text);
    expect(body).toBe(text);
  });

  it('should handle frontmatter with Windows-style line endings', () => {
    const text = '---\r\ntitle: Test\r\n---\r\n\r\nBody';
    const body = stripFrontmatter(text);
    // The regex matches ---\r\n...\r\n---\r\n leaving \r\nBody
    expect(body).toBe('\r\nBody');
  });

  it('should return empty string for document with only frontmatter', () => {
    const text = `---
title: Empty
---`;
    const body = stripFrontmatter(text);
    expect(body).toBe('');
  });
});
