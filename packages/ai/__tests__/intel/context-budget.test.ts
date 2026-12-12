import { describe, it, expect } from 'vitest';
import { budgetDocumentContext, estimateTokens } from '../../src/intel/context-budget';
import type { WorkbenchSnapshot } from '../../src/intel/types';

const cjk = '中文'.repeat(500);

function makeSnapshot(overrides: Partial<WorkbenchSnapshot> = {}): WorkbenchSnapshot {
  return {
    document: {
      path: '/docs/large.md',
      fileName: 'large.md',
      text: cjk,
      loadedBytes: cjk.length,
      totalBytes: cjk.length * 2,
      truncated: true,
    },
    outline: '- Heading A\n  - Heading B',
    ...overrides,
  };
}

describe('estimateTokens', () => {
  it('estimates CJK text with length/3 heuristic', () => {
    expect(estimateTokens('中文测试')).toBe(Math.ceil(4 / 3));
  });
});

describe('budgetDocumentContext', () => {
  it('returns empty context when document is excluded and no selection', () => {
    const result = budgetDocumentContext(makeSnapshot(), 'gpt-4o', {
      includeDocument: false,
      lightDocumentContext: false,
      selectionFocused: false,
      historyTokenEstimate: 0,
      systemTokenEstimate: 0,
    });
    expect(result.contextBlock).toBe('');
    expect(result.truncated).toBe(false);
  });

  it('includes selection even when document is excluded', () => {
    const result = budgetDocumentContext(
      makeSnapshot({
        selection: { text: '选中片段', from: 0, to: 4, startLine: 2, endLine: 3 },
      }),
      'gpt-4o',
      {
        includeDocument: false,
        lightDocumentContext: false,
        selectionFocused: false,
        historyTokenEstimate: 0,
        systemTokenEstimate: 0,
      },
    );
    expect(result.contextBlock).toContain('## Selection');
    expect(result.contextBlock).toContain('选中片段');
    expect(result.contextBlock).toContain('lines 2-3');
    expect(result.contextBlock).not.toContain('## Document');
  });

  it('selection-focused mode omits document body', () => {
    const result = budgetDocumentContext(
      makeSnapshot({
        selection: { text: '| broken | table |', from: 100, to: 120, startLine: 13, endLine: 19 },
      }),
      'gpt-4o',
      {
        includeDocument: true,
        lightDocumentContext: false,
        selectionFocused: true,
        historyTokenEstimate: 0,
        systemTokenEstimate: 0,
      },
    );
    expect(result.contextBlock).toContain('PRIMARY');
    expect(result.contextBlock).toContain('| broken | table |');
    expect(result.contextBlock).not.toContain(cjk);
    expect(result.contextBlock).toContain('metadata only');
  });

  it('includes selection and outline before body', () => {
    const snapshot = makeSnapshot({
      selection: { text: '选中片段', from: 0, to: 4 },
    });
    const result = budgetDocumentContext(snapshot, 'gpt-4o', {
      includeDocument: true,
      lightDocumentContext: false,
      selectionFocused: false,
      historyTokenEstimate: 100,
      systemTokenEstimate: 100,
    });
    expect(result.contextBlock).toContain('## Selection');
    expect(result.contextBlock).toContain('选中片段');
    expect(result.contextBlock).toContain('## Outline');
    expect(result.contextBlock).toContain('## Document');
    expect(result.contextBlock.indexOf('## Selection')).toBeLessThan(
      result.contextBlock.indexOf('## Outline'),
    );
  });

  it('truncates large body with head and tail for CJK content', () => {
    const huge = '段落'.repeat(80_000);
    const snapshot = makeSnapshot({
      document: {
        path: '/huge.md',
        fileName: 'huge.md',
        text: huge,
        loadedBytes: huge.length,
        totalBytes: huge.length,
        truncated: false,
      },
      outline: undefined,
      selection: undefined,
    });
    const result = budgetDocumentContext(snapshot, 'gpt-4o-mini', {
      includeDocument: true,
      lightDocumentContext: false,
      selectionFocused: false,
      historyTokenEstimate: 50_000,
      systemTokenEstimate: 10_000,
    });
    expect(result.truncated).toBe(true);
    expect(result.contextBlock).toContain('中间内容已省略');
    expect(result.contextBlock).toContain(huge.slice(0, 20));
    expect(result.contextBlock).toContain(huge.slice(-20));
  });

  it('applies light document context cap', () => {
    const longBody = 'x'.repeat(10_000);
    const snapshot = makeSnapshot({
      document: {
        path: '/light.md',
        fileName: 'light.md',
        text: longBody,
        loadedBytes: longBody.length,
        totalBytes: longBody.length,
        truncated: false,
      },
      outline: undefined,
      selection: undefined,
    });
    const result = budgetDocumentContext(snapshot, 'gpt-4o', {
      includeDocument: true,
      lightDocumentContext: true,
      selectionFocused: false,
      historyTokenEstimate: 0,
      systemTokenEstimate: 0,
    });
    expect(result.lightDocumentContext).toBe(true);
    expect(result.contextBlock).not.toContain(longBody);
    expect(result.contextBlock).toContain('x'.repeat(100));
  });

  it('marks truncated when loaded bytes are less than total', () => {
    const result = budgetDocumentContext(makeSnapshot(), 'gpt-4o', {
      includeDocument: true,
      lightDocumentContext: false,
      selectionFocused: false,
      historyTokenEstimate: 0,
      systemTokenEstimate: 0,
    });
    expect(result.contextBlock).toContain('- truncated: true');
  });
});
