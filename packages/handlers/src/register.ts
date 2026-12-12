import { registerHandler } from '@nexus-note/document-core';
import type { DocumentHandler } from '@nexus-note/document-core';
import { MarkdownViewer } from '../markdown/src/index.js';
import PdfViewer from './pdf/PdfViewer.svelte';
import TextViewer from './text/TextViewer.svelte';
import ImageViewer from './image/ImageViewer.svelte';
import { HANDLER_SPECS } from './handler-specs.js';
import {
  activateHandlerEditorView,
  getHandlerEditorView,
  restoreEditorStateForTab,
  saveEditorStateForTab,
} from './editor-bridge.js';

const VIEWER_BY_ID = {
  text: TextViewer,
  pdf: PdfViewer,
  image: ImageViewer,
} as const;

function makeTextActivate(tab: Parameters<NonNullable<DocumentHandler['onActivate']>>[0]) {
  activateHandlerEditorView(tab.id);
  const view = getHandlerEditorView(tab.id);
  if (view) restoreEditorStateForTab(tab, view);
}

function makeTextDeactivate(tab: Parameters<NonNullable<DocumentHandler['onDeactivate']>>[0]) {
  const view = getHandlerEditorView(tab.id);
  if (view) saveEditorStateForTab(tab, view);
}

export function registerAllDocumentHandlers(): void {
  for (const spec of HANDLER_SPECS) {
    const viewer =
      spec.id === 'markdown'
        ? MarkdownViewer
        : VIEWER_BY_ID[spec.id as keyof typeof VIEWER_BY_ID];
    const lifecycle =
      spec.id === 'markdown' || spec.id === 'text'
        ? { onActivate: makeTextActivate, onDeactivate: makeTextDeactivate }
        : {};
    registerHandler({
      ...spec,
      ...lifecycle,
      ViewerComponent: viewer,
    });
  }
}
