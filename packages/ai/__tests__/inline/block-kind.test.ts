import { describe, it, expect } from 'vitest';
import {
  classifyBlock,
  fenceStateAt,
  FENCE_SCAN_MAX_LINES,
  headingPathBeforeCursor,
  inFenceInText,
  inFrontmatterAtDocument,
  isBacktickTokenLine,
  maxTokensFor,
  openFenceLanguage,
  refineBlockKind,
} from '../../src/inline/block-kind';

describe('classifyBlock', () => {
  it('classifies list items', () => {
    expect(classifyBlock('- item ', '- item ', true, false, false)).toBe('ListItem');
  });

  it('classifies empty gaps', () => {
    expect(classifyBlock('', '', true, false, false)).toBe('EmptyGap');
  });

  it('classifies fence over empty line', () => {
    expect(classifyBlock('  ', '  ', true, true, false)).toBe('Fence');
  });

  it('classifies word mid vs sentence', () => {
    expect(classifyBlock('hel', 'hello world', false, false, false)).toBe('WordMid');
    expect(classifyBlock('hello ', 'hello world', false, false, false)).toBe('Sentence');
  });

  it('classifies backtick keyword lists and empty lines after them', () => {
    const line =
      '`sparse` `minimal` `dense` `lush` `full` `stripped-down` `layered` `building` `delicate`';
    expect(classifyBlock(line, line, true, false, false)).toBe('TokenList');
    expect(refineBlockKind('EmptyGap', line)).toBe('TokenList');
    expect(isBacktickTokenLine(line)).toBe(true);
    expect(isBacktickTokenLine('`sparse` `minimal` `delicate')).toBe(true);
  });
});

describe('headingPathBeforeCursor', () => {
  it('tracks heading levels', () => {
    const lines = ['# Doc', '## Intro', 'text', '### Detail'];
    const path = headingPathBeforeCursor(4, (i) => lines[i] ?? '');
    expect(path).toContain('Doc');
    expect(path).toContain('Intro');
    expect(path).toContain('Detail');
  });
});

describe('maxTokensFor', () => {
  it('scales with length tier', () => {
    const short = maxTokensFor('ParagraphEnd', 'short');
    const long = maxTokensFor('ParagraphEnd', 'long');
    expect(short).toBeLessThan(long);
    expect(maxTokensFor('EmptyGap', 'short')).toBeGreaterThanOrEqual(320);
    expect(maxTokensFor('EmptyGap', 'medium')).toBeGreaterThanOrEqual(400);
  });
});

describe('fence helpers', () => {
  it('detects open fence in prefix', () => {
    expect(inFenceInText('intro\n```rust\nfn main() {\n')).toBe(true);
    expect(inFenceInText('intro\n```\ncode\n```\n')).toBe(false);
    expect(openFenceLanguage('intro\n```ts\nconst x =\n')).toBe('ts');
  });

  it('detects a fence opened before a 1500-char window', () => {
    const open = '```ts\n';
    const pad = 'x'.repeat(2000);
    const doc = `${open}${pad}const `;
    const state = fenceStateAt(doc, doc.length);
    expect(state.inFence).toBe(true);
    expect(state.language).toBe('ts');
  });

  it('detects a fence opened thousands of lines above the cursor (within the line cap)', () => {
    const doc = `\`\`\`rust\n${'fn x() {}\n'.repeat(2500)}let `;
    const state = fenceStateAt(doc, doc.length);
    expect(state.inFence).toBe(true);
    expect(state.language).toBe('rust');
  });

  it(`does not walk more than ${FENCE_SCAN_MAX_LINES} lines before the cursor`, () => {
    const doc = `\`\`\`ts\n${'x\n'.repeat(FENCE_SCAN_MAX_LINES + 8)}const `;
    expect(fenceStateAt(doc, doc.length).inFence).toBe(false);
  });

  it('detects frontmatter from document start', () => {
    const lines = ['---', 'title: x', 'body'];
    expect(inFrontmatterAtDocument(2, (i) => lines[i] ?? '')).toBe(true);
    expect(inFrontmatterAtDocument(1, (i) => lines[i] ?? '')).toBe(true);
  });
});
