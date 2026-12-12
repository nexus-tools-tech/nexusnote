/**
 * Command handlers — implementations delegated to stores and EditorHandle.
 */

import { getLogger, errorFields } from '@nexus-note/logger';
import { t } from '@nexus-note/i18n';
import { UNTITLED_TAB_FILENAME } from '@nexus-note/document-core';
import { getMarkdownSaveDialogFilters } from '../i18n/dialog-labels';
import { showUserError } from '../stores/ui.svelte';
import { normalizeDocumentText } from '@nexus-note/nexus-utils';
import {
  newDocument,
  saveDocument,
  closeTabWithConfirm,
  getActiveTabId,
  getActiveTab,
} from '../stores/doc-model.svelte';
import { openFileDialog, openFolderDialog } from '../stores/file-system.svelte';
import { getEditorHandle } from '../stores/editor-view.svelte';
import {
  requestInlineComplete,
  openInlinePrompt,
  acceptInlineGhost,
} from '../ai/inline-completion';
import {
  requestFindReplace,
  toggleSidebar,
  openCommandPalette as openCommandPaletteSignal,
  openPreferences as openPreferencesSignal,
  openExport as openExportSignal,
  openSnapshots as openSnapshotsSignal,
  openKeyboardShortcuts as openKeyboardShortcutsSignal,
  setActiveSidebarView,
  setSidebarVisible,
} from '../stores/ui.svelte';
import { updateSettings, getSettings } from '../stores/settings.svelte';
import { openSearchPanel, closeSearchPanel, getIsPanelOpen } from '../stores/search.svelte';
import {
  toggleAiPanel,
  getAiPanelOpen,
  openAiPanel,
  closeAiPanel,
} from '../stores/ai-panel.svelte';
import { setColorScheme, setDocumentAccent, getColorScheme } from '../stores/theme.svelte';
import type { ColorScheme, DocumentAccent } from '@nexus-note/theme';

const log = getLogger('CommandHandlers');

// ── File commands ──────────────────────────────────────────────────────

export function handleNewDocument(): void {
  newDocument();
  log.debug('Command: new document');
}

export function handleOpenFile(): void {
  openFileDialog();
  log.debug('Command: open file');
}

export function handleOpenFolder(): void {
  openFolderDialog();
  log.debug('Command: open folder');
}

export function handleSave(): void {
  void saveDocument()
    .then((result) => {
      if (!result.ok && !result.conflict) {
        // Partial-content guard shows toast inside saveDocument; save-as cancel is silent.
      }
    })
    .catch((e) => {
      log.error('Failed to save file', { ...errorFields(e) });
      showUserError(e);
    });
  log.debug('Command: save');
}

export async function promptSaveDocumentAs(): Promise<string | null> {
  const activeTab = getActiveTab();
  if (!activeTab) return null;
  try {
    const { save: tauriSave } = await import('@tauri-apps/plugin-dialog');
    const filePath = await tauriSave({
      title: t('file.saveAs'),
      defaultPath:
        activeTab.fileName === UNTITLED_TAB_FILENAME ? 'untitled.md' : activeTab.fileName,
      filters: getMarkdownSaveDialogFilters(),
    });
    if (!filePath) return null;
    const result = await saveDocument({ targetPath: filePath });
    return result.ok ? filePath : null;
  } catch (e) {
    log.error('Save-as dialog failed', { ...errorFields(e) });
    showUserError(e);
    return null;
  }
}

export function handleSaveAs(): void {
  void promptSaveDocumentAs();
  log.debug('Command: save as');
}

export async function handleCloseTab(): Promise<void> {
  const id = getActiveTabId();
  if (id) await closeTabWithConfirm(id);
  log.debug('Command: close tab');
}

/** 单工作区：关闭当前工作区（脏守卫在 closeCurrentWorkspace 内），回到空态 */
export async function handleCloseWorkspace(): Promise<void> {
  const { closeCurrentWorkspace } = await import('../stores/file-system.svelte');
  await closeCurrentWorkspace();
  log.debug('Command: close workspace');
}

// ── Edit commands ──────────────────────────────────────────────────────

export function handleUndo(): void {
  getEditorHandle()?.undo();
}

export function handleRedo(): void {
  getEditorHandle()?.redo();
}

export function handleCut(): void {
  const h = getEditorHandle();
  if (!h) return;
  const sel = h.getSelection();
  if (!sel || sel.pmFrom === sel.pmTo) return;
  const text = sel.markdown || sel.text;
  navigator.clipboard.writeText(text).catch((e) =>
    log.debug('Clipboard write failed', { ...errorFields(e) }),
  );
  h.replaceRange(sel.pmFrom, sel.pmTo, '');
  log.debug('Command: cut');
}

export function handleCopy(): void {
  const h = getEditorHandle();
  if (!h) return;
  const sel = h.getSelection();
  if (!sel || sel.pmFrom === sel.pmTo) return;
  const text = sel.markdown || sel.text;
  navigator.clipboard.writeText(text).catch((e) =>
    log.debug('Clipboard write failed', { ...errorFields(e) }),
  );
  log.debug('Command: copy');
}

export function handlePaste(): void {
  const h = getEditorHandle();
  if (!h) return;

  void (async () => {
    let text: string | null = null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      text = await invoke<string | null>('read_clipboard_text');
    } catch {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = null;
      }
    }
    const handle = getEditorHandle();
    if (!handle || text == null || text === '') return;
    const insert = normalizeDocumentText(text);
    handle.insertMarkdown(insert, false);
    handle.focus();
  })();

  log.debug('Command: paste');
}

export function handleSelectAll(): void {
  const h = getEditorHandle();
  if (!h) return;
  h.selectAll();
  h.focus();
  log.debug('Command: select all');
}

export function handleFindReplace(): void {
  requestFindReplace();
  log.debug('Command: find and replace');
}

// ── View commands ──────────────────────────────────────────────────────

export function handleToggleLineNumbers(): void {
  const s = getSettings();
  const newVal = !s.showLineNumbers;
  updateSettings({ showLineNumbers: newVal });
  log.debug('Command: toggle line numbers', { showLineNumbers: newVal });
}

export function handleToggleWordWrap(): void {
  const s = getSettings();
  const newVal = !s.wordWrap;
  updateSettings({ wordWrap: newVal });
  log.debug('Command: toggle word wrap', { wordWrap: newVal });
}

export function handleToggleSidebar(): void {
  toggleSidebar();
  log.debug('Command: toggle sidebar');
}

export function handleToggleTypewriter(): void {
  const s = getSettings();
  const newVal = !s.typewriterMode;
  updateSettings({ typewriterMode: newVal });
  const h = getEditorHandle();
  h?.getRoot().classList.toggle('md-typewriter', newVal);
  log.debug('Command: toggle typewriter mode', { typewriterMode: newVal });
}

export function handleToggleFocus(): void {
  const s = getSettings();
  const newVal = !s.focusMode;
  updateSettings({ focusMode: newVal });
  const h = getEditorHandle();
  h?.getRoot().classList.toggle('md-focus-mode', newVal);
  log.debug('Command: toggle focus mode', { focusMode: newVal });
}

export function handleToggleAutoSave(): void {
  const s = getSettings();
  updateSettings({ autoSave: !s.autoSave });
  log.debug('Command: toggle auto-save', { autoSave: !s.autoSave });
}

export function handleOpenCommandPalette(): void {
  openCommandPaletteSignal();
  log.debug('Command: open command palette');
}

export function handleToggleSearchPanel(): void {
  if (getIsPanelOpen()) {
    closeSearchPanel();
  } else {
    openSearchPanel();
  }
  log.debug('Command: toggle search panel');
}

export function handleToggleAiPanel(): void {
  toggleAiPanel();
  log.debug('Command: toggle AI panel', { open: getAiPanelOpen() });
}

export function handleOpenAiPanel(): void {
  openAiPanel();
  log.debug('Command: open AI panel');
}

export function handleCloseAiPanel(): void {
  closeAiPanel();
}

export function handleToggleFullScreen(): void {
  void (async () => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      const isFs = await win.isFullscreen();
      await win.setFullscreen(!isFs);
    } catch (e) {
      log.debug('Fullscreen toggle failed', { ...errorFields(e) });
    }
  })();
}

export function handleOpenPreferences(): void {
  openPreferencesSignal();
}

export function handleOpenExport(): void {
  openExportSignal();
}

export function handleOpenVersionHistory(): void {
  openSnapshotsSignal();
}

export function handleShowKeyboardShortcuts(): void {
  openKeyboardShortcutsSignal();
}

export async function getAppVersion(): Promise<string> {
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    const v = await getVersion();
    if (v) return v;
  } catch {
    // fallback
  }
  return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.2';
}

export function handleShowAbout(): void {
  void (async () => {
    const version = await getAppVersion();
    const aboutText = t('help.aboutMessage', { version });
    const aboutTitle = `${t('help.about')} NexusNote`;
    try {
      const { message } = await import('@tauri-apps/plugin-dialog');
      await message(aboutText, {
        title: aboutTitle,
        kind: 'info',
      });
    } catch {
      alert(aboutText);
    }
  })();
  log.debug('Command: about');
}

export function handleShowExplorer(): void {
  setSidebarVisible(true);
  setActiveSidebarView('explorer');
}

export function handleShowOutline(): void {
  setSidebarVisible(true);
  setActiveSidebarView('outline');
}

export function handleShowFrontmatter(): void {
  setSidebarVisible(true);
  setActiveSidebarView('frontmatter');
}

export function handleShowSearch(): void {
  openSearchPanel();
  log.debug('Command: switch to search');
}

export function handleInlineComplete(): void {
  void requestInlineComplete();
}

export function handleInlinePrompt(): void {
  void openInlinePrompt();
}

/**
 * Tab accepts the visible ghost completion (Cursor-style). Returns whether
 * a ghost was consumed so the keybinding layer can decide to swallow Tab.
 * Never throws — safe to call from a global keydown steal.
 */
export function handleAcceptInlineGhost(): boolean {
  try {
    return acceptInlineGhost();
  } catch {
    return false;
  }
}

export function handleToggleColorScheme(): void {
  const cur = getColorScheme();
  const next: ColorScheme = cur === 'dark' ? 'light' : cur === 'light' ? 'system' : 'dark';
  setColorScheme(next);
}

export function handleSetColorScheme(scheme: ColorScheme): void {
  setColorScheme(scheme);
}

export function handleSetDocumentAccent(accent: DocumentAccent): void {
  setDocumentAccent(accent);
}
