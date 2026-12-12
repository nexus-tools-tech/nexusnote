/**
 * Document kind taxonomy — mirrors Rust `core/documents/kinds.rs` JSON shape.
 */

export type TextSubtype = 'markdown' | 'plain' | 'code';
export type BinarySubtype = 'pdf' | 'image';

export type DocumentKind =
  | { family: 'text'; subtype: TextSubtype; language?: string }
  | { family: 'binary'; subtype: BinarySubtype; mime: string };

export interface PdfBookmark {
  title: string;
  page: number;
  level: number;
}

export interface DocumentMeta {
  mime?: string;
  encoding?: string;
  pageCount?: number;
  width?: number;
  height?: number;
  bookmarks?: PdfBookmark[];
}

export interface ViewerState {
  page?: number;
  zoom?: number;
  scrollY?: number;
  scrollTop?: number;
  selectionAnchor?: number;
  selectionHead?: number;
  useOriginalImage?: boolean;
  svgSourceMode?: boolean;
}

export function isTextKind(kind: DocumentKind): boolean {
  return kind.family === 'text';
}

export function isBinaryKind(kind: DocumentKind): boolean {
  return kind.family === 'binary';
}

export function isEditableKind(kind: DocumentKind): boolean {
  return kind.family === 'text';
}

export function kindEquals(a: DocumentKind, b: DocumentKind): boolean {
  if (a.family !== b.family) return false;
  if (a.family === 'text' && b.family === 'text') {
    return a.subtype === b.subtype && (a.language ?? '') === (b.language ?? '');
  }
  if (a.family === 'binary' && b.family === 'binary') {
    return a.subtype === b.subtype;
  }
  return false;
}

export function handlerIdForKind(kind: DocumentKind): string {
  if (kind.family === 'text') {
    return kind.subtype === 'markdown' ? 'markdown' : 'text';
  }
  return kind.subtype;
}

/** Outline sidebar: Markdown headings or PDF bookmarks. */
export function isMdxKind(kind: DocumentKind): boolean {
  return kind.family === 'text' && kind.subtype === 'markdown' && kind.language === 'mdx';
}

export function supportsOutline(kind: DocumentKind): boolean {
  return (
    (kind.family === 'text' && kind.subtype === 'markdown') ||
    (kind.family === 'binary' && kind.subtype === 'pdf')
  );
}

/** Frontmatter panel: Markdown YAML only. */
export function supportsFrontmatter(kind: DocumentKind): boolean {
  return kind.family === 'text' && kind.subtype === 'markdown';
}
