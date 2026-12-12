import { describe, it, expect } from 'vitest';
import { buildOutlineFromText, findHeadingOffset } from '@nexus-note/nexus-utils';

describe('buildOutlineFromText', () => {
  it('deduplicates heading ids with numeric suffix', () => {
    const text = `# Title
## Title
### Title
`;
    const outline = buildOutlineFromText(text);
    expect(outline.map((h) => h.id)).toEqual(['title', 'title-2', 'title-3']);
  });

  it('findHeadingOffset returns byte offset for id', () => {
    const text = '# Alpha\n\n## Beta\n';
    const items = buildOutlineFromText(text);
    const beta = items.find((h) => h.text === 'Beta');
    expect(beta).toBeDefined();
    expect(findHeadingOffset(items, beta!.id)).toBe(beta!.offset);
  });

  it('ignores ATX-looking lines inside fenced code blocks', () => {
    const text = [
      '# Real',
      '',
      '```python',
      '# not a heading',
      '## neither',
      '```',
      '',
      '~~~',
      '# also hidden',
      '~~~',
      '',
      '## Also Real',
      '',
      '````',
      '# hidden too',
      '````',
      '',
      '# End',
      '',
    ].join('\n');
    const outline = buildOutlineFromText(text);
    expect(outline.map((h) => h.text)).toEqual(['Real', 'Also Real', 'End']);
  });
});
