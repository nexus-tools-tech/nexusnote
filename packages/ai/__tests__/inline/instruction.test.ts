import { describe, it, expect } from 'vitest';
import { hasUserInstruction, isDocumentTaskInstruction } from '../../src/inline/instruction';

describe('isDocumentTaskInstruction', () => {
  it('detects Chinese and English document-level asks', () => {
    expect(isDocumentTaskInstruction('总结这篇文章')).toBe(true);
    expect(isDocumentTaskInstruction('概括全文要点')).toBe(true);
    expect(isDocumentTaskInstruction('summarize this note')).toBe(true);
    expect(isDocumentTaskInstruction('TL;DR')).toBe(true);
  });

  it('ignores local continue-style instructions', () => {
    expect(isDocumentTaskInstruction('写三句原因')).toBe(false);
    expect(isDocumentTaskInstruction('')).toBe(false);
    expect(isDocumentTaskInstruction(undefined)).toBe(false);
  });
});

describe('hasUserInstruction', () => {
  it('is true only for non-empty text', () => {
    expect(hasUserInstruction('  总结这篇文章  ')).toBe(true);
    expect(hasUserInstruction('   ')).toBe(false);
    expect(hasUserInstruction(undefined)).toBe(false);
  });
});
