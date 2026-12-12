/**
 * Document handler registration — wires markdown/text/pdf/image viewers.
 */

import { invoke } from '@nexus-note/ipc';
import { open as openExternalUrl } from '@tauri-apps/plugin-shell';
import type { EditorHandle } from '@nexus-note/nexus-engine';
import {
  initHandlerRuntime,
  registerAllDocumentHandlers,
  wireEditorBridge,
  wireMarkdownDesktopBridge,
} from '@nexus-note/handlers';
import {
  updateText,
  updateViewerState,
  loadMoreContent,
  hasMoreContent,
  saveDocument,
  getText,
  openDocument,
  getActiveTab,
  getActiveTabId,
  getTabs,
  ensureInitialized,
  ensureDocumentContentReady,
  ensureTabContentLoaded,
  reconcileActiveTabId,
  flushSessionBackup,
  getPath,
  scheduleFtsUpdate,
  consumePendingEditorReveal,
} from '../stores/doc-model.svelte';
import { getI18nTick } from '../stores/i18n.svelte';
import { rebuildOutlineFromHandle } from '../stores/outline.svelte';
import { getSettings, editorWidthMap } from '../stores/settings.svelte';
import { getRootPath } from '../stores/file-system.svelte';
import { getEditorHandle, setEditorHandle } from '../stores/editor-view.svelte';
import {
  activateHandlerEditorView,
  getHandlerEditorView,
  saveEditorStateForTab,
  restoreEditorStateForTab,
  setHandlerEditorView,
} from '../stores/editor-handles.svelte';
import { getEditorSelectionInfo } from '../editor/selection-utils';
import { navigateWikiLink } from '../stores/wiki-link-navigator.svelte';
import Codicon from '../ui/Codicon.svelte';
import {
  consumeFindReplaceRequest,
  requestFindReplace,
  getFindReplaceTick,
  showUserError,
} from '../stores/ui.svelte';
import { getEffectiveScheme } from '../stores/theme.svelte';
import FindReplaceBar from '../components/FindReplaceBar.svelte';
import EditorSelectionContextMenu from '../components/EditorSelectionContextMenu.svelte';
import { clearE2eEditorHook, registerE2eEditorHook } from '../e2e-hook';
import { handleCopy, promptSaveDocumentAs } from '../commands/handlers';
import { addSelectionToChat } from '../stores/ai-chat.svelte';
import {
  openInlinePrompt,
  openInlineRewritePrompt,
  requestInlineComplete,
  wireInlineAiEditorHost,
} from '../ai/inline-completion';
import {
  buildRewritePack,
  streamRewriteChunks,
} from '@nexus-note/ai';
import { lineRangeOffsets } from '@nexus-note/nexus-utils';
import { getAiPreferences, getKeyPresence } from '../stores/ai.svelte';
import type { CreateMdEditorOptions } from '@nexus-note/nexus-engine';

function createCrepeAiProvider(): CreateMdEditorOptions['aiProvider'] {
  return async function* (context, signal) {
    const prefs = getAiPreferences();
    const modelId = prefs.selectedModelId;
    const presence = getKeyPresence();
    if (!presence) return;
    const doc = context.document ?? '';
    const selMd = context.selection ?? '';
    if (!selMd.trim()) return;
    // nexus-engine enriches the context with the selection's line range inside
    // `document` — use it for exact offsets instead of guessing via indexOf
    // (which lands on the wrong occurrence when text repeats).
    let from = 0;
    let to = 0;
    if (context.startLine != null && context.endLine != null) {
      ({ from, to } = lineRangeOffsets(doc, context.startLine, context.endLine));
    } else {
      const idx = doc.indexOf(selMd);
      if (idx >= 0) {
        from = idx;
        to = idx + selMd.length;
      }
    }
    const pack = buildRewritePack(doc, Math.max(0, from), to, {
      userInstruction: context.instruction ?? '',
    });
    // Stream tokens progressively into the Crepe AI feature.
    yield* streamRewriteChunks(pack, prefs, modelId, signal);
  };
}

export function initDocumentHandlerStack(): void {
  wireMarkdownDesktopBridge({
    updateText,
    saveDocument,
    getText,
    openFile: openDocument,
    openExternalUrl: (url) => openExternalUrl(url),
    getActiveTab,
    getActiveTabId,
    getTabs,
    ensureInitialized,
    ensureDocumentContentReady,
    ensureTabContentLoaded,
    reconcileActiveTabId,
    flushSessionBackup,
    getPath,
    scheduleFtsUpdate,
    loadMoreContent,
    hasMoreContent,
    getI18nTick,
    // Live PM outline first (handle.getOutline wraps Milkdown's outline()
    // macro); text regex is only the cold-start fallback when no handle is
    // mounted. This matches the plan: "无 handle 时允许用 tab.text 作冷启动".
    rebuildOutline: (text: string) => rebuildOutlineFromHandle(getEditorHandle(), text),
    getSettings: () => {
      const s = getSettings();
      return {
        typewriterMode: s.typewriterMode,
        focusMode: s.focusMode,
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        fontFamily: s.fontFamily,
        editorWidth: s.editorWidth,
        autoSave: s.autoSave,
        showLineNumbers: s.showLineNumbers,
        wordWrap: s.wordWrap,
        mathJaxCompatMode: s.mathJaxCompatMode,
        mathMacros: s.mathMacros,
        renderMath: s.renderMath,
        renderMermaid: s.renderMermaid,
      };
    },
    editorWidthMap,
    getRootPath,
    getEditorHandle,
    setEditorHandle,
    setHandlerEditorView: (tabId, view) =>
      setHandlerEditorView(tabId, view as EditorHandle | null),
    consumePendingEditorReveal,
    navigateWikiLink,
    consumeFindReplaceRequest,
    requestFindReplace,
    getFindReplaceTick,
    showUserError,
    promptSaveDocumentAs,
    getEffectiveScheme,
    clearE2eEditorHook,
    registerE2eEditorHook,
    getEditorSelectionInfo,
    handleCopy,
    addSelectionToChat,
    openInlineRewrite: openInlineRewritePrompt,
    triggerInlinePrompt: () => void openInlinePrompt(),
    triggerInlineComplete: () => void requestInlineComplete(),
    createAiProvider: createCrepeAiProvider,
    Codicon,
    FindReplaceBar,
    EditorSelectionContextMenu,
  });

  initHandlerRuntime({
    updateText,
    updateViewerState,
    loadMoreContent,
    hasMoreContent,
    invoke,
    setHandlerEditorView: (tabId, view) =>
      setHandlerEditorView(tabId, view as EditorHandle | null),
    getHandlerEditorView: (tabId) => getHandlerEditorView(tabId),
    saveEditorStateForTab,
    restoreEditorStateForTab,
  });

  wireEditorBridge({
    activateHandlerEditorView,
    getHandlerEditorView,
    saveEditorStateForTab,
    restoreEditorStateForTab,
  });

  registerAllDocumentHandlers();
  wireInlineAiEditorHost();
}
