import { describe, expect, it } from 'vitest';
import { clearHandlers, registerHandler, resolveHandler } from '@nexus-note/document-core';
import { HANDLER_SPECS } from '@nexus-note/handlers/handler-specs';

const StubViewer = {} as never;

function registerSmokeHandlers(): void {
  for (const spec of HANDLER_SPECS) {
    registerHandler({ ...spec, ViewerComponent: StubViewer });
  }
}

describe('document format handlers (smoke)', () => {
  it('registers markdown, text, pdf, image handlers', () => {
    clearHandlers();
    registerSmokeHandlers();

    expect(resolveHandler({ family: 'text', subtype: 'markdown' })?.id).toBe('markdown');
    expect(resolveHandler({ family: 'text', subtype: 'plain' })?.id).toBe('text');
    expect(resolveHandler({ family: 'text', subtype: 'code', language: 'rs' })?.id).toBe('text');
    expect(
      resolveHandler({ family: 'binary', subtype: 'pdf', mime: 'application/pdf' })?.id,
    ).toBe('pdf');
    expect(resolveHandler({ family: 'binary', subtype: 'image', mime: 'image/png' })?.id).toBe(
      'image',
    );
  });

  it('pdf handler exposes outline from bookmarks', () => {
    clearHandlers();
    registerSmokeHandlers();
    const handler = resolveHandler({
      family: 'binary',
      subtype: 'pdf',
      mime: 'application/pdf',
    });
    const outline = handler?.getOutline?.({
      id: 't1',
      path: '/a.pdf',
      fileName: 'a.pdf',
      kind: { family: 'binary', subtype: 'pdf', mime: 'application/pdf' },
      editable: false,
      dirty: false,
      baseHash: '',
      meta: { pageCount: 2, bookmarks: [{ title: 'Intro', page: 1, level: 1 }] },
    });
    expect(outline?.[0]?.title).toBe('Intro');
    expect(outline?.[0]?.page).toBe(1);
  });
});
