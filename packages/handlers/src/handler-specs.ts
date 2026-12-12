import type { DocumentHandler, OutlineItem } from '@nexus-note/document-core';
import { buildOutlineFromText } from '@nexus-note/nexus-utils';

type HandlerSpec = Pick<
  DocumentHandler,
  'id' | 'editable' | 'match' | 'getOutline' | 'getStatusBar' | 'onActivate' | 'onDeactivate'
>;

function markdownOutline(tab: Parameters<NonNullable<DocumentHandler['getOutline']>>[0]): OutlineItem[] {
  // Cold-start fallback (no mounted handle): light heading regex over
  // tab.text. The live path is outlineState driven by handle.getOutline()
  // (Milkdown outline() macro) — see OutlineView + init-handlers wiring.
  const text = tab.text ?? '';
  try {
    return buildOutlineFromText(text).map((item) => ({
      id: item.id,
      title: item.text,
      level: item.level,
    }));
  } catch {
    return [];
  }
}

function pdfOutline(tab: Parameters<NonNullable<DocumentHandler['getOutline']>>[0]): OutlineItem[] {
  return (tab.meta?.bookmarks ?? []).map((bm, i) => ({
    id: `pdf-bm-${i}`,
    title: bm.title,
    level: bm.level,
    page: bm.page,
  }));
}

/** Handler metadata without Svelte viewer components — safe for unit tests. */
export const HANDLER_SPECS: HandlerSpec[] = [
  {
    id: 'markdown',
    editable: true,
    match: (kind) => kind.family === 'text' && kind.subtype === 'markdown',
    getOutline: markdownOutline,
  },
  {
    id: 'text',
    editable: true,
    match: (kind) =>
      kind.family === 'text' && (kind.subtype === 'plain' || kind.subtype === 'code'),
  },
  {
    id: 'pdf',
    editable: false,
    match: (kind) => kind.family === 'binary' && kind.subtype === 'pdf',
    getOutline: pdfOutline,
    getStatusBar: (tab) => ({
      right: tab.meta?.pageCount
        ? `${(tab.viewerState?.page ?? 0) + 1} / ${tab.meta.pageCount}`
        : '',
    }),
  },
  {
    id: 'image',
    editable: false,
    match: (kind) => kind.family === 'binary' && kind.subtype === 'image',
    getStatusBar: (tab) => ({
      right:
        tab.meta?.width && tab.meta?.height ? `${tab.meta.width} × ${tab.meta.height}` : '',
    }),
  },
];
