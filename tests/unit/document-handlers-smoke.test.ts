import { describe, expect, it, beforeEach } from 'vitest';
import { clearHandlers, resolveHandler, registerHandler } from '@nexus-note/document-core';
import type { DocumentHandler } from '@nexus-note/document-core';

function stubHandler(id: string, match: DocumentHandler['match']): DocumentHandler {
  return {
    id,
    editable: id !== 'pdf' && id !== 'image',
    match,
    ViewerComponent: {} as DocumentHandler['ViewerComponent'],
  };
}

describe('document handler registry smoke', () => {
  beforeEach(() => {
    clearHandlers();
    registerHandler(
      stubHandler('markdown', (k) => k.family === 'text' && k.subtype === 'markdown'),
    );
    registerHandler(
      stubHandler('text', (k) => k.family === 'text' && k.subtype === 'plain'),
    );
    registerHandler(stubHandler('pdf', (k) => k.family === 'binary' && k.subtype === 'pdf'));
    registerHandler(stubHandler('image', (k) => k.family === 'binary' && k.subtype === 'image'));
  });

  it('resolves all MVP format handlers', () => {
    expect(resolveHandler({ family: 'text', subtype: 'markdown' })?.id).toBe('markdown');
    expect(resolveHandler({ family: 'text', subtype: 'plain' })?.id).toBe('text');
    expect(resolveHandler({ family: 'text', subtype: 'code', language: 'rust' })?.id).toBe('text');
    expect(
      resolveHandler({ family: 'binary', subtype: 'pdf', mime: 'application/pdf' })?.id,
    ).toBe('pdf');
    expect(resolveHandler({ family: 'binary', subtype: 'image', mime: 'image/png' })?.id).toBe(
      'image',
    );
  });
});
