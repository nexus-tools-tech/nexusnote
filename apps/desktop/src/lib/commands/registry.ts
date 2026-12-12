/**
 * Command registry — the single source of truth for all application commands.
 *
 * Every command that appears in menus, command palette, and keyboard shortcuts
 * is defined here exactly once. No other file should define command lists.
 *
 * Consumed by:
 *  - MenuBar.svelte (generates menu structure)
 *  - CommandPalette.svelte (generates palette items)
 *  - keybindings.ts (registers global shortcuts)
 *  - execute.ts (programmatic invocation)
 */

import type { CommandDef, CommandCategory, MenuEntry } from './types';
import type { CodiconName } from '../ui/codicon-map';
import { isMenuSeparator } from './types';
import {
  handleNewDocument,
  handleOpenFile,
  handleOpenFolder,
  handleCloseWorkspace,
  handleSave,
  handleSaveAs,
  handleCloseTab,
  handleUndo,
  handleRedo,
  handleCut,
  handleCopy,
  handlePaste,
  handleSelectAll,
  handleFindReplace,
  handleToggleLineNumbers,
  handleToggleWordWrap,
  handleToggleSidebar,
  handleToggleTypewriter,
  handleToggleFocus,
  handleToggleAutoSave,
  handleToggleSearchPanel,
  handleToggleAiPanel,
  handleToggleFullScreen,
  handleOpenCommandPalette,
  handleOpenPreferences,
  handleOpenExport,
  handleOpenVersionHistory,
  handleToggleColorScheme,
  handleSetColorScheme,
  handleSetDocumentAccent,
  handleShowAbout,
  handleShowKeyboardShortcuts,
  handleShowExplorer,
  handleShowOutline,
  handleShowFrontmatter,
  handleInlineComplete,
  handleInlinePrompt,
} from './handlers';
import { getActiveTab } from '../stores/doc-model.svelte';
import { getSettings } from '../stores/settings.svelte';
import { getSidebarVisible } from '../stores/ui.svelte';
import { supportsOutline, supportsFrontmatter } from '@nexus-note/document-core';
import { getAiPanelOpen } from '../stores/ai-panel.svelte';
import { getColorScheme, getDocumentAccent } from '../stores/theme.svelte';
import { templateCommands } from '@nexus-note/nexus-engine';
import type { BlockTarget } from '@nexus-note/nexus-engine';
import { getEditorHandle } from '../stores/editor-view.svelte';

// ── Condition helpers ───────────────────────────────────────────────────

const sidebarVisible = () => getSidebarVisible();
const activeTabEditable = () => getActiveTab()?.editable ?? false;
const activeTabSupportsOutline = () => {
  const tab = getActiveTab();
  return tab ? supportsOutline(tab.kind) : false;
};
const activeTabSupportsFrontmatter = () => {
  const tab = getActiveTab();
  return tab ? supportsFrontmatter(tab.kind) : false;
};

// ── Complete command list ───────────────────────────────────────────────

export const ALL_COMMANDS: CommandDef[] = [
  // ── File ──────────────────────────────────────────────────────────
  {
    id: 'file.new',
    category: 'file',
    i18nKey: 'file.new',
    descriptionKey: 'command.newFileDesc',
    icon: 'new-file',
    shortcut: 'Ctrl+N',
    run: handleNewDocument,
  },
  {
    id: 'file.open',
    category: 'file',
    i18nKey: 'file.open',
    descriptionKey: 'command.openFileDesc',
    icon: 'open-folder',
    shortcut: 'Ctrl+O',
    run: handleOpenFile,
  },
  {
    id: 'file.openFolder',
    category: 'file',
    i18nKey: 'file.openFolder',
    descriptionKey: 'command.openFolderDesc',
    icon: 'folder-open',
    run: handleOpenFolder,
  },
  {
    id: 'file.save',
    category: 'file',
    i18nKey: 'file.save',
    descriptionKey: 'command.saveDesc',
    icon: 'save',
    shortcut: 'Ctrl+S',
    enabled: activeTabEditable,
    run: handleSave,
  },
  {
    id: 'file.saveAs',
    category: 'file',
    i18nKey: 'file.saveAs',
    descriptionKey: 'command.saveAsDesc',
    icon: 'save',
    shortcut: 'Ctrl+Shift+S',
    enabled: activeTabEditable,
    run: handleSaveAs,
  },
  {
    id: 'file.export',
    category: 'file',
    i18nKey: 'file.export',
    descriptionKey: 'command.exportDesc',
    icon: 'export',
    shortcut: 'Ctrl+E',
    run: handleOpenExport,
  },
  {
    id: 'file.versionHistory',
    category: 'file',
    i18nKey: 'file.versionHistory',
    icon: 'rewind',
    run: handleOpenVersionHistory,
  },
  {
    id: 'file.closeTab',
    category: 'file',
    i18nKey: 'file.close',
    icon: 'close',
    shortcut: 'Ctrl+W',
    run: handleCloseTab,
  },
  {
    id: 'file.closeWorkspace',
    category: 'file',
    i18nKey: 'workspace.close',
    icon: 'close',
    shortcut: 'Ctrl+Shift+W',
    run: () => void handleCloseWorkspace(),
  },

  // ── Edit ──────────────────────────────────────────────────────────
  {
    id: 'edit.undo',
    category: 'edit',
    i18nKey: 'edit.undo',
    icon: 'undo',
    shortcut: 'Ctrl+Z',
    run: handleUndo,
  },
  {
    id: 'edit.redo',
    category: 'edit',
    i18nKey: 'edit.redo',
    icon: 'redo',
    shortcut: 'Ctrl+Y',
    run: handleRedo,
  },
  {
    id: 'edit.cut',
    category: 'edit',
    i18nKey: 'edit.cut',
    icon: 'cut',
    shortcut: 'Ctrl+X',
    run: handleCut,
  },
  {
    id: 'edit.copy',
    category: 'edit',
    i18nKey: 'edit.copy',
    icon: 'copy',
    shortcut: 'Ctrl+C',
    run: handleCopy,
  },
  {
    id: 'edit.paste',
    category: 'edit',
    i18nKey: 'edit.paste',
    icon: 'paste',
    shortcut: 'Ctrl+V',
    run: handlePaste,
  },
  {
    id: 'edit.selectAll',
    category: 'edit',
    i18nKey: 'edit.selectAll',
    icon: 'selectAll',
    shortcut: 'Ctrl+A',
    run: handleSelectAll,
  },
  {
    id: 'edit.findReplace',
    category: 'edit',
    i18nKey: 'edit.findReplace',
    icon: 'find',
    shortcut: 'Ctrl+F',
    run: handleFindReplace,
  },
  {
    id: 'edit.replace',
    category: 'edit',
    i18nKey: 'edit.findReplace',
    icon: 'find',
    shortcut: 'Ctrl+H',
    run: handleFindReplace,
  },
  {
    id: 'edit.inlineComplete',
    category: 'edit',
    i18nKey: 'ai.inline.complete',
    descriptionKey: 'ai.inline.completeDesc',
    icon: 'sparkle',
    shortcut: 'Ctrl+Space',
    enabled: activeTabEditable,
    run: handleInlineComplete,
  },
  {
    id: 'edit.inlineCompleteAlias',
    category: 'edit',
    i18nKey: 'ai.inline.completeAlias',
    descriptionKey: 'ai.inline.completeAliasDesc',
    icon: 'sparkle',
    shortcut: 'Ctrl+.',
    enabled: activeTabEditable,
    run: handleInlineComplete,
  },
  {
    id: 'edit.inlineCompleteFallback',
    category: 'edit',
    i18nKey: 'ai.inline.completeFallback',
    descriptionKey: 'ai.inline.completeFallbackDesc',
    icon: 'sparkle',
    shortcut: 'Ctrl+J',
    enabled: activeTabEditable,
    run: handleInlineComplete,
  },
  {
    id: 'edit.inlinePrompt',
    category: 'edit',
    i18nKey: 'ai.inline.prompt',
    descriptionKey: 'ai.inline.promptDesc',
    icon: 'sparkle',
    shortcut: 'Ctrl+K',
    enabled: activeTabEditable,
    run: handleInlinePrompt,
  },
  {
    id: 'edit.preferences',
    category: 'edit',
    i18nKey: 'preferences.title',
    descriptionKey: 'command.preferencesDesc',
    icon: 'settings',
    shortcut: 'Ctrl+,',
    run: handleOpenPreferences,
  },
  ...Object.entries(templateCommands).map(([key, cmd]) => ({
    id: `insert.${key}`,
    category: 'edit' as const,
    i18nKey: `insert.${key}`,
    descriptionKey: `insert.${key}`,
    icon: 'edit' as const,
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      if (cmd.kind === 'toggleStrong') handle.toggleStrong();
      else if (cmd.kind === 'toggleEmphasis') handle.toggleEmphasis();
      else if (cmd.kind === 'toggleCode') handle.toggleInlineCode();
      else handle.insertMarkdown(cmd.template, false);
      handle.focus();
    },
  })),

  // ── Format (block action menu parity with MarkText) ──────────────
  // Turn-Into chords live under the Ctrl+Q leader so they never collide
  // with application shortcuts; duplicate/new mirror MarkText ⇧⌃P/N.
  ...(
    [
      { suffix: 'turnParagraph', target: 'paragraph', icon: 'pilcrow', shortcut: 'Ctrl+Q 0' },
      { suffix: 'turnH1', target: 'h1', icon: 'text-size', shortcut: 'Ctrl+Q 1' },
      { suffix: 'turnH2', target: 'h2', icon: 'text-size', shortcut: 'Ctrl+Q 2' },
      { suffix: 'turnH3', target: 'h3', icon: 'text-size', shortcut: 'Ctrl+Q 3' },
      { suffix: 'turnH4', target: 'h4', icon: 'text-size', shortcut: 'Ctrl+Q 4' },
      { suffix: 'turnH5', target: 'h5', icon: 'text-size', shortcut: 'Ctrl+Q 5' },
      { suffix: 'turnH6', target: 'h6', icon: 'text-size', shortcut: 'Ctrl+Q 6' },
      { suffix: 'turnQuote', target: 'quote', icon: 'quote', shortcut: 'Ctrl+Q Q' },
      { suffix: 'turnBullet', target: 'bullet', icon: 'list-unordered', shortcut: 'Ctrl+Q B' },
      { suffix: 'turnOrdered', target: 'ordered', icon: 'list-ordered', shortcut: 'Ctrl+Q O' },
      { suffix: 'turnTask', target: 'task', icon: 'checklist', shortcut: 'Ctrl+Q T' },
      { suffix: 'turnCode', target: 'code', icon: 'code', shortcut: 'Ctrl+Q C' },
      { suffix: 'turnTable', target: 'table', icon: 'table', shortcut: 'Ctrl+Q Shift+T' },
      { suffix: 'turnMath', target: 'math', icon: 'symbol-function', shortcut: 'Ctrl+Q M' },
      { suffix: 'turnDivider', target: 'divider', icon: 'dash', shortcut: 'Ctrl+Q H' },
      { suffix: 'turnImage', target: 'image', icon: 'file-media', shortcut: 'Ctrl+Q I' },
      // MarkText lists five diagram kinds; this kernel renders mermaid only
      // (palette/menu entry, no shortcut — like MarkText's diagram items).
      { suffix: 'turnMermaid', target: 'mermaid', icon: 'graph' },
    ] as Array<{ suffix: string; target: BlockTarget; icon: string; shortcut?: string }>
  ).map((entry) => ({
    id: `format.${entry.suffix}`,
    category: 'edit' as const,
    i18nKey: `format.${entry.suffix}`,
    descriptionKey: `format.${entry.suffix}`,
    icon: entry.icon as CodiconName,
    shortcut: entry.shortcut,
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.turnInto(entry.target);
      handle.focus();
    },
  })),
  {
    id: 'format.duplicate',
    category: 'edit',
    i18nKey: 'format.duplicate',
    descriptionKey: 'format.duplicate',
    icon: 'copy',
    shortcut: 'Ctrl+Shift+P',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.duplicateBlock();
      handle.focus();
    },
  },
  {
    id: 'format.insertAfter',
    category: 'edit',
    i18nKey: 'format.insertAfter',
    descriptionKey: 'format.insertAfter',
    icon: 'add',
    shortcut: 'Ctrl+Shift+N',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.insertParagraphAfter();
      handle.focus();
    },
  },
  {
    id: 'format.delete',
    category: 'edit',
    i18nKey: 'format.delete',
    descriptionKey: 'format.delete',
    icon: 'trash',
    shortcut: 'Ctrl+Q Ctrl+D',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.deleteBlock();
      handle.focus();
    },
  },
  {
    id: 'format.upgrade',
    category: 'edit',
    i18nKey: 'format.upgrade',
    descriptionKey: 'format.upgrade',
    icon: 'arrow-up',
    shortcut: 'Ctrl+Q ArrowUp',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.upgradeHeading();
      handle.focus();
    },
  },
  {
    id: 'format.degrade',
    category: 'edit',
    i18nKey: 'format.degrade',
    descriptionKey: 'format.degrade',
    icon: 'arrow-down',
    shortcut: 'Ctrl+Q ArrowDown',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.degradeHeading();
      handle.focus();
    },
  },
  {
    id: 'format.unwrap',
    category: 'edit',
    i18nKey: 'format.unwrap',
    descriptionKey: 'format.unwrap',
    icon: 'unfold',
    shortcut: 'Ctrl+Q U',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.unwrapToParagraph();
      handle.focus();
    },
  },
  {
    id: 'format.strike',
    category: 'edit',
    i18nKey: 'format.strike',
    descriptionKey: 'format.strike',
    icon: 'strikethrough',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.toggleStrikethrough();
      handle.focus();
    },
  },
  {
    id: 'format.link',
    category: 'edit',
    i18nKey: 'format.link',
    descriptionKey: 'format.link',
    icon: 'link',
    shortcut: 'Ctrl+L',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      const sel = handle.getSelection();
      const text = sel?.text.trim() ?? '';
      // Palette path has no URL prompt (the block menu does): a selected URL
      // links itself, other selections wrap as [text](https://) for editing.
      handle.insertLink(/^https?:\S+$/i.test(text) ? text : 'https://');
      handle.focus();
    },
  },
  {
    id: 'format.clear',
    category: 'edit',
    i18nKey: 'format.clear',
    descriptionKey: 'format.clear',
    icon: 'clear-all',
    shortcut: 'Ctrl+Shift+R',
    enabled: activeTabEditable,
    run: () => {
      const handle = getEditorHandle();
      if (!handle) return;
      handle.clearInlineFormat();
      handle.focus();
    },
  },
  {
    id: 'format.rowAbove',
    category: 'edit',
    i18nKey: 'format.rowAbove',
    descriptionKey: 'format.rowAbove',
    icon: 'add-row',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.insertTableRowAbove(),
  },
  {
    id: 'format.rowBelow',
    category: 'edit',
    i18nKey: 'format.rowBelow',
    descriptionKey: 'format.rowBelow',
    icon: 'add-row',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.insertTableRowBelow(),
  },
  {
    id: 'format.rowDelete',
    category: 'edit',
    i18nKey: 'format.rowDelete',
    descriptionKey: 'format.rowDelete',
    icon: 'delete-row',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.deleteTableRow(),
  },
  {
    id: 'format.colLeft',
    category: 'edit',
    i18nKey: 'format.colLeft',
    descriptionKey: 'format.colLeft',
    icon: 'add-column',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.insertTableColLeft(),
  },
  {
    id: 'format.colRight',
    category: 'edit',
    i18nKey: 'format.colRight',
    descriptionKey: 'format.colRight',
    icon: 'add-column',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.insertTableColRight(),
  },
  {
    id: 'format.colDelete',
    category: 'edit',
    i18nKey: 'format.colDelete',
    descriptionKey: 'format.colDelete',
    icon: 'delete-column',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.deleteTableCol(),
  },
  {
    id: 'format.alignLeft',
    category: 'edit',
    i18nKey: 'format.alignLeft',
    descriptionKey: 'format.alignLeft',
    icon: 'table',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.alignTableCol('left'),
  },
  {
    id: 'format.alignCenter',
    category: 'edit',
    i18nKey: 'format.alignCenter',
    descriptionKey: 'format.alignCenter',
    icon: 'table',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.alignTableCol('center'),
  },
  {
    id: 'format.alignRight',
    category: 'edit',
    i18nKey: 'format.alignRight',
    descriptionKey: 'format.alignRight',
    icon: 'table',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.alignTableCol('right'),
  },
  {
    id: 'format.exitTable',
    category: 'edit',
    i18nKey: 'format.exitTable',
    descriptionKey: 'format.exitTable',
    icon: 'add',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'table',
    run: () => getEditorHandle()?.exitTableBlock(),
  },
  {
    id: 'format.taskToggle',
    category: 'edit',
    i18nKey: 'format.taskToggle',
    descriptionKey: 'format.taskToggle',
    icon: 'checklist',
    enabled: activeTabEditable,
    when: () => getEditorHandle()?.getBlockInfo()?.kind === 'taskList',
    run: () => getEditorHandle()?.toggleTaskChecked(),
  },
  {
    id: 'format.loose',
    category: 'edit',
    i18nKey: 'format.loose',
    descriptionKey: 'format.loose',
    icon: 'list-tree',
    enabled: activeTabEditable,
    when: () => {
      const kind = getEditorHandle()?.getBlockInfo()?.kind;
      return kind === 'bulletList' || kind === 'orderedList' || kind === 'taskList';
    },
    run: () => getEditorHandle()?.toggleLooseList(),
  },
  {
    id: 'format.fenceEdit',
    category: 'edit',
    i18nKey: 'format.fenceEdit',
    descriptionKey: 'format.fenceEdit',
    icon: 'edit',
    enabled: activeTabEditable,
    when: () => {
      const kind = getEditorHandle()?.getBlockInfo()?.kind;
      return kind === 'codeBlock' || kind === 'mathBlock' || kind === 'htmlBlock';
    },
    run: () => getEditorHandle()?.editFencedBlock(),
  },
  {
    id: 'format.fenceDelete',
    category: 'edit',
    i18nKey: 'format.fenceDelete',
    descriptionKey: 'format.fenceDelete',
    icon: 'trash',
    enabled: activeTabEditable,
    when: () => {
      const kind = getEditorHandle()?.getBlockInfo()?.kind;
      return kind === 'codeBlock' || kind === 'mathBlock' || kind === 'htmlBlock';
    },
    run: () => getEditorHandle()?.removeFencedBlock(),
  },

  // ── View ──────────────────────────────────────────────────────────
  {
    id: 'view.commandPalette',
    category: 'view',
    i18nKey: 'commandPalette.title',
    descriptionKey: 'commandPalette.title',
    icon: 'command-palette',
    shortcut: 'Ctrl+P',
    run: handleOpenCommandPalette,
  },
  {
    id: 'view.toggleLineNumbers',
    category: 'view',
    i18nKey: 'view.toggleLineNumbers',
    icon: 'line-numbers',
    checked: () => getSettings().showLineNumbers,
    // Plan: line numbers are TextViewer/code-block only — hide for Markdown
    // WYSIWYG (Crepe has no whole-document line map).
    when: () => {
      const tab = getActiveTab();
      if (!tab) return false;
      return !(tab.kind.family === 'text' && tab.kind.subtype === 'markdown');
    },
    run: handleToggleLineNumbers,
  },
  {
    id: 'view.toggleWordWrap',
    category: 'view',
    i18nKey: 'view.toggleWordWrap',
    icon: 'word-wrap',
    shortcut: 'Alt+Z',
    checked: () => getSettings().wordWrap,
    when: () => {
      const tab = getActiveTab();
      if (!tab) return false;
      return !(tab.kind.family === 'text' && tab.kind.subtype === 'markdown');
    },
    run: handleToggleWordWrap,
  },
  {
    id: 'view.toggleSidebar',
    category: 'view',
    i18nKey: 'view.toggleSidebar',
    icon: 'sidebar',
    shortcut: 'Ctrl+\\',
    checked: sidebarVisible,
    run: handleToggleSidebar,
  },
  {
    id: 'view.toggleTypewriter',
    category: 'view',
    i18nKey: 'view.toggleTypewriter',
    descriptionKey: 'command.toggleTypewriterDesc',
    icon: 'typewriter',
    shortcut: 'Alt+Shift+T',
    checked: () => getSettings().typewriterMode,
    run: handleToggleTypewriter,
  },
  {
    id: 'view.toggleFocus',
    category: 'view',
    i18nKey: 'view.toggleFocus',
    descriptionKey: 'command.toggleFocusDesc',
    icon: 'focus',
    shortcut: 'Ctrl+Shift+D',
    checked: () => getSettings().focusMode,
    run: handleToggleFocus,
  },
  {
    id: 'view.toggleAutoSave',
    category: 'view',
    i18nKey: 'command.toggleAutoSave',
    descriptionKey: 'command.toggleAutoSaveDesc',
    icon: 'auto-save',
    checked: () => getSettings().autoSave,
    run: handleToggleAutoSave,
  },
  {
    id: 'view.searchPanel',
    category: 'view',
    i18nKey: 'command.searchDocs',
    descriptionKey: 'command.searchDocsDesc',
    icon: 'search',
    shortcut: 'Ctrl+Shift+F',
    run: handleToggleSearchPanel,
  },
  {
    id: 'view.aiPanel',
    category: 'view',
    i18nKey: 'command.aiPanel',
    descriptionKey: 'command.aiPanelDesc',
    icon: 'bot',
    shortcut: 'Ctrl+Shift+A',
    checked: () => getAiPanelOpen(),
    run: handleToggleAiPanel,
  },
  {
    id: 'view.fullScreen',
    category: 'view',
    i18nKey: 'view.fullScreen',
    icon: 'fullscreen',
    shortcut: 'F11',
    run: handleToggleFullScreen,
  },
  {
    id: 'view.explorer',
    category: 'view',
    i18nKey: 'sidebar.explorer',
    icon: 'files',
    shortcut: 'Ctrl+1',
    run: handleShowExplorer,
  },
  {
    id: 'view.outline',
    category: 'view',
    i18nKey: 'sidebar.outline',
    icon: 'outline',
    shortcut: 'Ctrl+2',
    when: activeTabSupportsOutline,
    run: handleShowOutline,
  },
  {
    id: 'view.frontmatter',
    category: 'view',
    i18nKey: 'sidebar.frontmatter',
    icon: 'frontmatter',
    shortcut: 'Ctrl+3',
    when: activeTabSupportsFrontmatter,
    run: handleShowFrontmatter,
  },

  // ── Appearance ────────────────────────────────────────────────────
  {
    id: 'appearance.toggleColorScheme',
    category: 'appearance',
    i18nKey: 'appearance.toggleColorScheme',
    descriptionKey: 'appearance.colorScheme',
    icon: 'palette',
    shortcut: 'Ctrl+Q Ctrl+T',
    run: handleToggleColorScheme,
  },
  {
    id: 'appearance.setColorSchemeLight',
    category: 'appearance',
    i18nKey: 'appearance.light',
    descriptionKey: 'appearance.colorScheme',
    icon: 'sun',
    checked: () => getColorScheme() === 'light',
    run: () => handleSetColorScheme('light'),
  },
  {
    id: 'appearance.setColorSchemeDark',
    category: 'appearance',
    i18nKey: 'appearance.dark',
    descriptionKey: 'appearance.colorScheme',
    icon: 'moon',
    checked: () => getColorScheme() === 'dark',
    run: () => handleSetColorScheme('dark'),
  },
  {
    id: 'appearance.setColorSchemeSystem',
    category: 'appearance',
    i18nKey: 'appearance.system',
    descriptionKey: 'appearance.colorScheme',
    icon: 'system',
    checked: () => getColorScheme() === 'system',
    run: () => handleSetColorScheme('system'),
  },
  {
    id: 'appearance.setAccentDefault',
    category: 'appearance',
    i18nKey: 'appearance.accentDefault',
    descriptionKey: 'appearance.documentAccent',
    icon: 'palette',
    checked: () => getDocumentAccent() === 'default',
    run: () => handleSetDocumentAccent('default'),
  },
  {
    id: 'appearance.setAccentWarm',
    category: 'appearance',
    i18nKey: 'appearance.accentWarm',
    descriptionKey: 'appearance.documentAccent',
    icon: 'sun',
    checked: () => getDocumentAccent() === 'warm',
    run: () => handleSetDocumentAccent('warm'),
  },
  {
    id: 'appearance.setAccentNord',
    category: 'appearance',
    i18nKey: 'appearance.accentNord',
    descriptionKey: 'appearance.documentAccent',
    icon: 'moon',
    checked: () => getDocumentAccent() === 'nord',
    run: () => handleSetDocumentAccent('nord'),
  },
  {
    id: 'appearance.setAccentSolarized',
    category: 'appearance',
    i18nKey: 'appearance.accentSolarized',
    descriptionKey: 'appearance.documentAccent',
    icon: 'type',
    checked: () => getDocumentAccent() === 'solarized',
    run: () => handleSetDocumentAccent('solarized'),
  },

  // ── Help ──────────────────────────────────────────────────────────
  {
    id: 'help.about',
    category: 'help',
    i18nKey: 'help.about',
    icon: 'about',
    run: handleShowAbout,
  },
  {
    id: 'help.keyboardShortcuts',
    category: 'help',
    i18nKey: 'help.keyboardShortcuts',
    icon: 'keyboard',
    run: handleShowKeyboardShortcuts,
  },
];

// ── Lookup helpers ──────────────────────────────────────────────────────

const registryMap = new Map<string, CommandDef>(ALL_COMMANDS.map((c) => [c.id, c]));

export function getCommand(id: string): CommandDef | undefined {
  return registryMap.get(id);
}

export function getCommandsByCategory(category: string): CommandDef[] {
  return ALL_COMMANDS.filter((c) => c.category === category);
}

/** Menu layout with separators — controls order and grouping in the menu bar. */
const MENU_LAYOUT: Record<CommandCategory, string[]> = {
  file: [
    'file.new',
    'file.open',
    'file.openFolder',
    '---',
    'file.save',
    'file.saveAs',
    '---',
    'file.export',
    'file.versionHistory',
    '---',
    'file.closeTab',
    'file.closeWorkspace',
  ],
  edit: [
    'edit.undo',
    'edit.redo',
    '---',
    'edit.cut',
    'edit.copy',
    'edit.paste',
    'edit.selectAll',
    '---',
    'edit.findReplace',
    'edit.inlineComplete',
    'edit.inlinePrompt',
    '---',
    'edit.preferences',
  ],
  view: [
    'view.commandPalette',
    '---',
    'view.toggleLineNumbers',
    '---',
    'view.toggleSidebar',
    'view.explorer',
    'view.outline',
    'view.frontmatter',
    '---',
    'view.searchPanel',
    '---',
    'view.toggleTypewriter',
    'view.toggleFocus',
    'view.toggleAutoSave',
    '---',
    'view.aiPanel',
    'view.fullScreen',
  ],
  appearance: [
    'appearance.setColorSchemeLight',
    'appearance.setColorSchemeDark',
    'appearance.setColorSchemeSystem',
    '---',
    'appearance.setAccentDefault',
    'appearance.setAccentWarm',
    'appearance.setAccentNord',
    'appearance.setAccentSolarized',
  ],
  help: ['help.about', 'help.keyboardShortcuts'],
};

/** Commands excluded from the menu bar but still available in the command palette. */
const MENU_EXCLUDED = new Set<string>(['appearance.toggleColorScheme']);

/**
 * Resolve menu entries for a category, respecting layout, separators, and visibility.
 */
export function getMenuItemsForCategory(category: CommandCategory): MenuEntry[] {
  const layout = MENU_LAYOUT[category];
  const entries: MenuEntry[] = [];

  for (const id of layout) {
    if (id === '---') {
      if (entries.length > 0 && !isMenuSeparator(entries[entries.length - 1]!)) {
        entries.push({ id: 'separator', type: 'separator' });
      }
      continue;
    }

    if (MENU_EXCLUDED.has(id)) continue;

    const cmd = getCommand(id);
    if (!cmd) continue;
    if (cmd.when && !cmd.when()) continue;

    entries.push(cmd);
  }

  // Trim trailing separator
  while (entries.length > 0 && isMenuSeparator(entries[entries.length - 1]!)) {
    entries.pop();
  }

  return entries;
}
