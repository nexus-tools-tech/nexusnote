import { describe, it, expect } from 'vitest';
import { buildOutlineFromText } from '@nexus-note/nexus-utils';

describe('Outline extraction', () => {
  it('should extract headings from Markdown', () => {
    const text = `# Heading 1
Some content.

## Heading 2
More content.

### Heading 3
Deep content.

## Another H2
Final content.
`;
    const outline = buildOutlineFromText(text);

    expect(outline.length).toBe(4);
    expect(outline[0].level).toBe(1);
    expect(outline[0].text).toBe('Heading 1');
    expect(outline[1].level).toBe(2);
    expect(outline[1].text).toBe('Heading 2');
    expect(outline[2].level).toBe(3);
    expect(outline[2].text).toBe('Heading 3');
    expect(outline[3].text).toBe('Another H2');
  });

  it('should return empty array for text with no headings', () => {
    const text = 'Just a paragraph with no headings at all.';
    const outline = buildOutlineFromText(text);
    expect(outline.length).toBe(0);
  });

  it('should handle empty text', () => {
    const outline = buildOutlineFromText('');
    expect(outline.length).toBe(0);
  });

  it('should assign unique IDs to headings', () => {
    const text = `# First
## Second
## Third
`;
    const outline = buildOutlineFromText(text);
    const ids = outline.map((o) => o.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('should handle headings with inline formatting', () => {
    const text = '# **Bold** and *Italic* Heading\n';
    const outline = buildOutlineFromText(text);
    expect(outline.length).toBeGreaterThanOrEqual(1);
  });

  it('should extract heading byte offsets', () => {
    const text = '# Hello\n\nWorld\n';
    const outline = buildOutlineFromText(text);
    expect(outline.length).toBe(1);
    expect(outline[0].offset).toBeGreaterThanOrEqual(0);
  });
});
