import { describe, expect, it } from 'vitest';
import {
  extensionFromPath,
  kindFromExtension,
  isSupportedExtension,
  handlerIdForKind,
  isEditableKind,
  supportsOutline,
  supportsFrontmatter,
  documentDialogFilters,
} from '@nexus-note/document-core';

describe('document-core', () => {
  it('detects extension from path', () => {
    expect(extensionFromPath('C:\\docs\\readme.md')).toBe('md');
    expect(extensionFromPath('/tmp/file.PDF')).toBe('pdf');
  });

  it('maps extensions to kinds', () => {
    expect(kindFromExtension('md')).toEqual({ family: 'text', subtype: 'markdown' });
    expect(kindFromExtension('pdf')).toEqual({
      family: 'binary',
      subtype: 'pdf',
      mime: 'application/pdf',
    });
    expect(kindFromExtension('png')?.family).toBe('binary');
  });

  it('supports whitelist extensions', () => {
    expect(isSupportedExtension('rs')).toBe(true);
    expect(isSupportedExtension('docx')).toBe(false);
  });

  it('resolves handler ids', () => {
    expect(handlerIdForKind({ family: 'text', subtype: 'markdown' })).toBe('markdown');
    expect(handlerIdForKind({ family: 'binary', subtype: 'pdf', mime: 'application/pdf' })).toBe(
      'pdf',
    );
  });

  it('marks only text as editable', () => {
    expect(isEditableKind({ family: 'text', subtype: 'plain' })).toBe(true);
    expect(isEditableKind({ family: 'binary', subtype: 'pdf', mime: 'application/pdf' })).toBe(
      false,
    );
  });

  it('gates sidebar panels by format', () => {
    expect(supportsOutline({ family: 'text', subtype: 'markdown' })).toBe(true);
    expect(supportsOutline({ family: 'binary', subtype: 'pdf', mime: 'application/pdf' })).toBe(
      true,
    );
    expect(supportsOutline({ family: 'text', subtype: 'plain' })).toBe(false);
    expect(supportsFrontmatter({ family: 'text', subtype: 'markdown' })).toBe(true);
    expect(supportsFrontmatter({ family: 'binary', subtype: 'image', mime: 'image/png' })).toBe(
      false,
    );
  });

  it('exposes grouped file dialog filters', () => {
    const filters = documentDialogFilters({
      allDocuments: 'All Documents',
      markdown: 'Markdown',
      plainText: 'Plain Text',
      code: 'Code',
      pdf: 'PDF',
      images: 'Images',
    });
    expect(filters.length).toBeGreaterThanOrEqual(5);
    expect(filters[0].extensions.length).toBeGreaterThan(10);
  });
});
