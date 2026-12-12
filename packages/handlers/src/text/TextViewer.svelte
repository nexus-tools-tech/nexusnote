<script lang="ts">
  import { onMount } from 'svelte';
  import { EditorState, Compartment } from '@codemirror/state';
  import { EditorView, keymap, lineNumbers } from '@codemirror/view';
  import { defaultKeymap, history, historyKeymap, indentMore, indentLess } from '@codemirror/commands';
  import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
  import { javascript } from '@codemirror/lang-javascript';
  import { python } from '@codemirror/lang-python';
  import { rust } from '@codemirror/lang-rust';
  import { html } from '@codemirror/lang-html';
  import { css } from '@codemirror/lang-css';
  import { json } from '@codemirror/lang-json';
  import { yaml } from '@codemirror/lang-yaml';
  import { xml } from '@codemirror/lang-xml';
  import { markdown } from '@codemirror/lang-markdown';
  import type { TabState } from '@nexus-note/document-core';
  import { languageFromExtension, extensionFromPath } from '@nexus-note/document-core';
  import {
    codeLanguages,
    cmChromeTheme,
    ghostTextExtension,
    imeCompositionGuard,
    inlineDiffExtension,
  } from '@nexus-note/cm-ghost';
  import { journalInfo, journalError, getLogger, errorFields } from '@nexus-note/logger';
  import { t } from '@nexus-note/i18n';
  import { getHandlerRuntime } from '../runtime.js';
  import {
    getMarkdownDesktopBridge,
    type EditorSelectionInfo,
  } from '../../markdown/src/bridge.js';

  import { createCmEditorHandle, searchMatchesField } from './cm-editor-handle.js';
  import type { EditorHandle } from '@nexus-note/nexus-engine';

  interface Props {
    tab: TabState | null;
    readOnly?: boolean;
  }

  let { tab, readOnly = false }: Props = $props();
  const log = getLogger('TextViewer');
  const rt = getHandlerRuntime();
  const shell = () => {
    try {
      return getMarkdownDesktopBridge();
    } catch (e) {
      log.debug('Markdown desktop bridge unavailable', { ...errorFields(e) });
      return null;
    }
  };
  const settings = $derived(shell()?.getSettings());
  const EditorSelectionContextMenu = $derived(shell()?.EditorSelectionContextMenu ?? null);
  const FindReplaceBar = $derived(shell()?.FindReplaceBar ?? null);

  interface ContextMenuState {
    x: number;
    y: number;
    selection: EditorSelectionInfo;
  }

  let selectionContextMenu = $state<ContextMenuState | null>(null);
  let showFindReplace = $state(false);

  /** Defer CM6 mount above this size. */
  const DEFERRED_MOUNT_THRESHOLD = 32_000;
  /** Disable syntax highlighting only for very large in-memory buffers. */
  const SYNTAX_HIGHLIGHT_MAX = 256_000;

  let container: HTMLDivElement;
  let view: EditorView | null = null;
  let handle = $state<EditorHandle | null>(null);
  let editorReady = $state(false);
  let chunkLoading = $state(false);
  let mountCancelled = false;
  let idleMountId: number | null = null;
  const langCompartment = new Compartment();
  const lineNumbersCompartment = new Compartment();
  const lineWrappingCompartment = new Compartment();

  function lineNumberExtensions(enabled: boolean) {
    return enabled ? lineNumbers() : [];
  }

  function syncLineNumbers(enabled: boolean): void {
    if (!view) return;
    view.dispatch({
      effects: lineNumbersCompartment.reconfigure(lineNumberExtensions(enabled)),
    });
  }

  function lineWrappingExtensions(enabled: boolean) {
    return enabled ? [EditorView.lineWrapping] : [];
  }

  function syncLineWrapping(enabled: boolean): void {
    if (!view) return;
    view.dispatch({
      effects: lineWrappingCompartment.reconfigure(lineWrappingExtensions(enabled)),
    });
  }

  function langExtensionForTab(t: TabState) {
    const raw =
      t.kind.family === 'text' && t.kind.subtype === 'code' && t.kind.language
        ? t.kind.language
        : languageFromExtension(extensionFromPath(t.path ?? '')) ?? 'plain';
    const lang = codeLanguages[raw] ?? raw;
    switch (lang) {
      case 'javascript':
      case 'typescript':
        return javascript({ typescript: lang === 'typescript' });
      case 'python':
        return python();
      case 'rust':
        return rust();
      case 'html':
        return html();
      case 'css':
        return css();
      case 'json':
        return json();
      case 'yaml':
        return yaml();
      case 'xml':
        return xml();
      case 'markdown':
        return markdown();
      default:
        return [];
    }
  }

  function cancelDeferredMount(): void {
    mountCancelled = true;
    if (idleMountId !== null) {
      const win = globalThis as unknown as Window & {
        cancelIdleCallback?: (id: number) => void;
      };
      if (win.cancelIdleCallback) {
        win.cancelIdleCallback(idleMountId);
      }
      idleMountId = null;
    }
  }

  function scheduleEditorMount(initial: string, mountStart: number, mountTabId: string): void {
    mountCancelled = false;

    const mount = () => {
      if (mountCancelled || !tab || tab.id !== mountTabId) return;
      try {
        createEditor(initial, mountTabId);
        journalInfo('handler.text.editor_ready', {
          path: tab.path ?? undefined,
          tabId: mountTabId,
          docLength: initial.length,
          durationMs: Math.round(performance.now() - mountStart),
        });
      } catch (e) {
        journalError('handler.text.editor_failed', {
          path: tab.path ?? undefined,
          tabId: mountTabId,
          docLength: initial.length,
          ...errorFields(e),
        });
        editorReady = true;
        throw e;
      }
    };

    if (initial.length < DEFERRED_MOUNT_THRESHOLD) {
      mount();
      return;
    }

    const win = globalThis as unknown as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (win.requestIdleCallback) {
      idleMountId = win.requestIdleCallback(() => {
        idleMountId = null;
        mount();
      }, { timeout: 500 });
    } else {
      requestAnimationFrame(() => setTimeout(mount, 0));
    }
  }

  function createEditor(initial: string, mountTabId: string): void {
    if (!tab || tab.id !== mountTabId) return;
    const useSyntax = initial.length <= SYNTAX_HIGHLIGHT_MAX;
    const showLn = settings?.showLineNumbers ?? true;
    const wordWrap = settings?.wordWrap ?? true;
    const boundTabId = mountTabId;
    const boundPath = tab.path;

    const state = EditorState.create({
      doc: initial,
      extensions: [
        history(),
        searchMatchesField,
        lineNumbersCompartment.of(lineNumberExtensions(showLn)),
        lineWrappingCompartment.of(lineWrappingExtensions(wordWrap)),
        cmChromeTheme,
        closeBrackets(),
        EditorView.editable.of(!readOnly),
        keymap.of([
          ...defaultKeymap,
          ...closeBracketsKeymap,
          ...historyKeymap,
          {
            key: 'Mod-f',
            run: () => {
              showFindReplace = true;
              shell()?.requestFindReplace?.();
              return true;
            },
          },
          {
            key: 'Mod-h',
            run: () => {
              showFindReplace = true;
              shell()?.requestFindReplace?.();
              return true;
            },
          },
          { key: 'Tab', run: indentMore },
          { key: 'Shift-Tab', run: indentLess },
        ]),
        ...imeCompositionGuard(),
        ...ghostTextExtension(),
        ...inlineDiffExtension(),
        langCompartment.of(useSyntax ? langExtensionForTab(tab) : []),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && !readOnly) {
            // Always target the tab that owns this editor — never the currently active tab.
            if (mountCancelled || tab?.id !== boundTabId) return;
            rt.updateText(u.state.doc.toString(), { userEdit: true, tabId: boundTabId });
          }
        }),
        EditorView.domEventHandlers({
          scroll(event) {
            const el = event.target as HTMLElement;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) {
              if (rt.hasMoreContent(boundPath, tab) && !chunkLoading) {
                chunkLoading = true;
                void rt.loadMoreContent(boundTabId).finally(() => {
                  chunkLoading = false;
                });
              }
            }
            return false;
          },
        }),
      ],
    });

    view = new EditorView({ state, parent: container });
    handle = createCmEditorHandle(view);
    rt.setHandlerEditorView(boundTabId, handle);
    rt.restoreEditorStateForTab(tab, handle);
    const revealLine = shell()?.consumePendingEditorReveal?.(boundTabId);
    if (revealLine != null && revealLine > 0 && view) {
      try {
        const lineObj = view.state.doc.line(Math.min(revealLine, view.state.doc.lines));
        view.dispatch({
          selection: { anchor: lineObj.from, head: lineObj.to },
          scrollIntoView: true,
        });
      } catch {
        /* best-effort line reveal */
      }
    }
    editorReady = true;
  }

  function syncTabTextToEditor(nextText: string): void {
    if (!view) return;
    const cur = view.state.doc.toString();
    if (cur === nextText) return;

    // Progressive chunk load: append suffix only (O(added) not O(total)).
    if (nextText.startsWith(cur) && nextText.length > cur.length) {
      view.dispatch({
        changes: { from: cur.length, insert: nextText.slice(cur.length) },
        scrollIntoView: false,
      });
      return;
    }

    // While the editor is focused, local CM state is authoritative �?never
    // replace the document (would reset cursor / scroll position).
    if (view.hasFocus) return;

    // Never wipe a non-empty buffer with empty store text (tab load races).
    if (cur.length > 0 && nextText.length === 0) return;

    view.dispatch({
      changes: { from: 0, to: cur.length, insert: nextText },
      scrollIntoView: false,
    });
  }

  onMount(() => {
    if (!tab) return;
    const mountTabId = tab.id;
    const initial = tab.text ?? '';
    const mountStart = performance.now();
    journalInfo('handler.text.mount', {
      path: tab.path ?? undefined,
      tabId: mountTabId,
      docLength: initial.length,
      isLargeFile: tab.loadedByteOffset !== undefined,
    });

    scheduleEditorMount(initial, mountStart, mountTabId);

    return () => {
      cancelDeferredMount();
      showFindReplace = false;
      const dying = view;
      const dyingHandle = handle;
      view = null;
      handle = null;
      if (dying) {
        try {
          if (dyingHandle) {
            rt.saveEditorStateForTab(tab, dyingHandle);
          } else {
            rt.saveEditorStateForTab(tab, dying);
          }
        } catch {
          /* tab may already be gone */
        }
        rt.setHandlerEditorView(mountTabId, null);
        dying.destroy();
      }
      editorReady = false;
    };
  });

  $effect(() => {
    if (shell()?.consumeFindReplaceRequest()) {
      showFindReplace = true;
    }
  });

  $effect(() => {
    if (!tab || !view || tab.text === undefined) return;
    syncTabTextToEditor(tab.text);
  });

  $effect(() => {
    const showLn = settings?.showLineNumbers;
    if (showLn === undefined || !view) return;
    syncLineNumbers(showLn);
  });

  $effect(() => {
    const wrap = settings?.wordWrap ?? true;
    if (!view) return;
    syncLineWrapping(wrap);
  });

  function closeSelectionContextMenu() {
    selectionContextMenu = null;
  }

  /**
   * Selection info for the CM6 plain-text view. String offsets are the
   * native coordinate space here, carried in the pmFrom/pmTo fields for
   * shape compatibility with EditorSelectionInfo.
   */
  function cmSelectionInfo(v: EditorView): EditorSelectionInfo | null {
    const sel = v.state.selection.main;
    if (sel.empty) return null;
    const from = Math.min(sel.anchor, sel.head);
    const to = Math.max(sel.anchor, sel.head);
    const text = v.state.doc.sliceString(from, to);
    if (!text.trim()) return null;
    return {
      pmFrom: from,
      pmTo: to,
      text,
      markdown: text,
      startLine: v.state.doc.lineAt(from).number,
      endLine: v.state.doc.lineAt(to).number,
    };
  }

  function handleEditorContextMenu(e: MouseEvent) {
    const s = shell();
    if (!s || !view || !container?.contains(e.target as Node)) return;

    // CM6 plain-text coordinates ARE string offsets (unlike Milkdown PM
    // positions), so build the selection info locally instead of routing a
    // CM6 view through the handle-based helper.
    const selection = cmSelectionInfo(view);
    if (!selection) return;

    e.preventDefault();
    e.stopPropagation();
    selectionContextMenu = { x: e.clientX, y: e.clientY, selection };
  }

  function handleContextMenuCopy() {
    shell()?.handleCopy();
  }

  function handleContextMenuAddToChat() {
    const menu = selectionContextMenu;
    const s = shell();
    if (!menu || !s) return;
    const fileName = tab?.fileName ?? 'Untitled';
    const sel = menu.selection;
    s.addSelectionToChat({
      text: sel.text,
      from: sel.pmFrom,
      to: sel.pmTo,
      startLine: sel.startLine,
      endLine: sel.endLine,
      fileName,
      markdown: sel.markdown,
    });
  }

  function handleContextMenuAiRewrite() {
    const menu = selectionContextMenu;
    const s = shell();
    if (!menu || !s) return;
    s.openInlineRewrite(menu.selection);
  }
</script>

{#if !tab}
  <div class="text-viewer empty"></div>
{:else}
<div
  class="text-viewer editor-container"
  oncontextmenu={handleEditorContextMenu}
>
  {#if showFindReplace && FindReplaceBar && handle}
    <FindReplaceBar
      editorHandle={handle}
      onClose={() => (showFindReplace = false)}
    />
  {/if}
  {#if !editorReady && (tab?.text?.length ?? 0) >= DEFERRED_MOUNT_THRESHOLD}
    <div class="loading">{t('common.loading')}</div>
  {/if}
  <div class="editor-host" bind:this={container}></div>
  {#if selectionContextMenu && EditorSelectionContextMenu}
    <EditorSelectionContextMenu
      x={selectionContextMenu.x}
      y={selectionContextMenu.y}
      onCopy={handleContextMenuCopy}
      onAddToChat={handleContextMenuAddToChat}
      onAiRewrite={handleContextMenuAiRewrite}
      onClose={closeSelectionContextMenu}
    />
  {/if}
</div>
{/if}

<style>
  .text-viewer.empty {
    flex: 1;
    min-height: 0;
  }

  .text-viewer {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    position: relative;
    background: var(--wb-editor-background, #1e1e1e);
    color: var(--wb-editor-foreground, #d4d4d4);
  }

  .loading {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.35);
    color: var(--text-muted, #aaa);
    z-index: 2;
    pointer-events: none;
  }

  .editor-host {
    flex: 1;
    overflow: hidden;
    min-height: 0;
  }

  .text-viewer :global(.cm-editor) {
    height: 100%;
    background: var(--wb-editor-background, #1e1e1e);
  }

  .text-viewer :global(.cm-scroller) {
    font-family: var(--font-mono, Consolas, 'Courier New', monospace);
    font-size: var(--scale-body, 14px);
    line-height: var(--line-height, 1.5);
  }

  /* Plain / code text: half the markdown preview padding */
  .text-viewer :global(.cm-editor .cm-content) {
    padding: calc(var(--layout-padding-y, 32px) / 2) calc(var(--layout-padding-x, 32px) / 2);
    max-width: none;
    margin: 0;
    box-sizing: border-box;
  }

  .text-viewer :global(.cm-line) {
    color: var(--wb-editor-foreground, #d4d4d4);
  }

  .text-viewer :global(.cm-gutters) {
    background-color: var(--wb-editor-background, #1e1e1e) !important;
    color: var(--wb-line-number-foreground, #858585);
    border-right: 1px solid var(--wb-border, #3c3c3c);
  }

  .text-viewer :global(.cm-activeLineGutter) {
    color: var(--wb-line-number-active-foreground, #c6c6c6);
    background-color: transparent;
  }

  .text-viewer :global(.cm-editor .search-match) {
    background: rgba(234, 179, 8, 0.35);
    border-radius: 2px;
  }

  .text-viewer :global(.cm-editor .search-match-active) {
    background: rgba(249, 115, 22, 0.7);
    outline: 1px solid rgba(249, 115, 22, 0.9);
    border-radius: 2px;
  }
</style>
