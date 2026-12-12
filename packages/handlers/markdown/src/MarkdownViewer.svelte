<script lang="ts">
  /**
   * Markdown viewer — Milkdown Crepe host.
   */
  import { onMount } from 'svelte';
  import {
    createMdEditor,
    buildCrepeLocaleStrings,
    type EditorHandle,
    type MdSelection,
    type BlockInfo,
  } from '@nexus-note/nexus-engine';
  import { AutosaveManager, mermaidExportContentHash } from '@nexus-note/nexus-utils';
  import { invoke } from '@nexus-note/ipc';
  import { t, getLocale } from '@nexus-note/i18n';
  import { convertFileSrc } from '@tauri-apps/api/core';
  import type { TabState } from '@nexus-note/document-core';
  import { extensionFromPath } from '@nexus-note/document-core/extensions';
  import { getMarkdownDesktopBridge } from './bridge.js';
  import {
    getLogger,
    errorFields,
    journalInfo,
    journalWarn,
  } from '@nexus-note/logger';
  import { initMermaidHost, scheduleRender, setMermaidTheme } from '@nexus-note/mermaid-host';
  import TextViewer from '../../src/text/TextViewer.svelte';
  import BlockActionMenu from './BlockActionMenu.svelte';
  import '@nexus-note/nexus-engine/crepe-host.css';

  const log = getLogger('MarkdownViewer');

  interface Props {
    tab: TabState;
    /**
     * Tab-pool hook: reported after a successful mount (handle) and on
     * teardown (null) so a pool can keep per-tab handles alive across tab
     * switches. Omitted → single-viewer behavior, unchanged.
     */
    onHandle?: (tabId: string, handle: EditorHandle | null) => void;
    /**
     * Whether this viewer is currently visible. Inside a tab pool,
     * background viewers defer locale rebuilds until they become visible
     * (rebuilding all pooled editors on every language switch would freeze
     * the UI). Defaults to true for single-viewer usage.
     */
    active?: boolean;
  }

  let { tab, onHandle, active = true }: Props = $props();
  const shell = () => getMarkdownDesktopBridge();
  const Codicon = $derived(shell().Codicon);
  const FindReplaceBar = $derived(shell().FindReplaceBar);
  const EditorSelectionContextMenu = $derived(shell().EditorSelectionContextMenu);

  let container: HTMLDivElement;
  let autosave: AutosaveManager | null = null;
  let showFindReplace = $state(false);
  let showLoadingOverlay = $state(false);
  let ownedHandle: EditorHandle | null = null;
  let mountGeneration = 0;
  let syncingExternal = false;
  // Last markdown string this viewer pushed to the store via onDocChange.
  // syncExternalText fires on every store write — including the echo of our
  // own keystroke — so without this guard each keystroke pays an extra full
  // handle.getMarkdown() serialization just to discover nothing changed.
  let lastPushedMarkdown: string | null = null;
  // Last `tab.text` value this viewer has already accounted for. The store
  // replaces the whole tab array on EVERY revision bump (any tab edit, any
  // switch, any load), so this effect re-runs constantly even though this
  // tab's own text is unchanged. Without this guard each re-run paid a full
  // remark serialization, and — because remark's serialization is never
  // byte-identical to the on-disk text we mounted from — a spurious
  // setMarkdown(programmatic) full re-parse that also wipes undo history.
  let lastSyncedStoreText: string | null = null;
  // Locale captured at mount — Crepe feature labels are construction-time
  // only, so a UI language switch rebuilds the editor (caret/scroll kept).
  let mountedLocale: string | null = null;

  interface ContextMenuState {
    x: number;
    y: number;
    selection: MdSelection;
  }
  let selectionContextMenu = $state<ContextMenuState | null>(null);

  interface BlockMenuState {
    x: number;
    y: number;
    info: BlockInfo;
    handle: EditorHandle;
  }
  let blockActionMenu = $state<BlockMenuState | null>(null);

  // Grip-menu breadcrumb build tag (in every journal line of this flow so a
  // stale build is recognizable in logs).
  const GRIP_BUILD_TAG = 'grip-06';

  const settings = $derived(shell().getSettings());
  const i18nTick = $derived(shell().getI18nTick());
  void i18nTick;

  const isMdxDocument = $derived(
    extensionFromPath(tab?.path ?? '')?.toLowerCase() === 'mdx',
  );

  const LARGE_DOC_FALLBACK = 512 * 1024;
  const isLargeDoc = $derived(
    (tab?.text ?? '').length >= LARGE_DOC_FALLBACK || tab?.loadedByteOffset !== undefined,
  );
  // Late large content (e.g. a background pool tab finishing load after an
  // empty mount): fall back to TextViewer instead of force-feeding Crepe.
  // One-way until the tab is remounted — same as the mount-time fallback.
  let forceTextFallback = $state(false);

  function isUnmountStale(gen: number): boolean {
    return gen !== mountGeneration;
  }

  function inferImageExtension(file: File): string {
    if (file.name && file.name.includes('.')) {
      const ext = file.name.split('.').pop()?.trim().toLowerCase();
      if (ext && ext.length <= 5 && !/\s/.test(ext)) {
        return ext;
      }
    }
    if (file.type) {
      const m = file.type.match(/^image\/(png|jpe?g|gif|webp|svg\+xml|bmp|avif)/i);
      if (m) {
        const sub = m[1].toLowerCase();
        if (sub === 'jpeg') return 'jpg';
        if (sub === 'svg+xml') return 'svg';
        return sub;
      }
    }
    return 'png';
  }

  function resolveRelativePath(baseDir: string, relativePath: string): string {
    const normBase = baseDir.replace(/\\/g, '/').replace(/\/+$/, '');
    const normRel = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
    const baseParts = normBase.split('/');
    const relParts = normRel.split('/');
    for (const part of relParts) {
      if (part === '.' || part === '') {
        continue;
      } else if (part === '..') {
        if (baseParts.length > 0) baseParts.pop();
      } else {
        baseParts.push(part);
      }
    }
    return baseParts.join('/');
  }

  async function uploadImage(file: File): Promise<string | null> {
    try {
      const docPath = tab?.path || shell().getPath() || shell().getRootPath() || '';
      const ext = inferImageExtension(file);
      const buf = new Uint8Array(await file.arrayBuffer());
      const relPath = await invoke<string>('import_asset', {
        docPath,
        bytes: Array.from(buf),
        ext,
      });
      // Return relative path (e.g. `_assets/<hash>.png`) for clean Markdown reference.
      // Do NOT wrap in convertFileSrc here: Crepe writes this value directly into the
      // document text (`![...](relPath)`), and resolveImageSrc below transforms it for
      // the DOM image preview.
      return relPath || null;
    } catch (e) {
      log.warn('Image upload failed', { ...errorFields(e) });
      shell().showUserError(String(e));
      return null;
    }
  }

  async function renderMermaid(code: string): Promise<string | null> {
    try {
      initMermaidHost();
      const svg = await scheduleRender(code, mermaidExportContentHash(code));
      return typeof svg === 'string' ? svg : null;
    } catch (e) {
      log.debug('Mermaid preview failed', { ...errorFields(e) });
      return null;
    }
  }

  async function createEditorInstance() {
    const gen = ++mountGeneration;
    const mountTabId = tab?.id ?? null;
    if (!container || !mountTabId) return;

    // Preserve the caret across remounts (e.g. locale rebuilds the editor
    // so Crepe feature labels follow the UI language).
    // Same document → same PM coordinates, so restore is exact.
    const prevSel = ownedHandle?.getSelection() ?? null;
    const prevMarkdown = ownedHandle ? ownedHandle.getMarkdown() : null;

    const prevScrollTop = ownedHandle ? ownedHandle.getRoot().scrollTop : 0;

    // Tear down previous
    if (ownedHandle) {
      try {
        ownedHandle.destroy();
      } catch {
        /* ignore */
      }
      ownedHandle = null;
    }
    container.replaceChildren();
    showLoadingOverlay = true;

    await shell().ensureInitialized();
    // Fast path: only THIS tab's content blocks the mount. Awaiting the old
    // ensureDocumentContentReady() here reloaded EVERY unloaded tab
    // (Promise.all + up to 12 retry rounds) inside the mount critical path,
    // turning one tab switch into N file reads. Late content still syncs via
    // syncExternalText when the load lands.
    try {
      await shell().ensureTabContentLoaded(mountTabId);
    } catch {
      /* mount with whatever text we have; syncExternalText fills in late content */
    }
    if (isUnmountStale(gen)) {
      showLoadingOverlay = false;
      return;
    }

    const active = shell().getActiveTab();
    const storedText = active?.id === mountTabId ? (active.text ?? '') : (tab.text ?? '');
    // Remount (e.g. scheme switch): the live editor is fresher than the
    // store when a debounced markdownUpdated hasn't flushed yet.
    const initialText = prevMarkdown ?? storedText;

    if (initialText.length >= LARGE_DOC_FALLBACK) {
      journalWarn('handler.markdown.large_doc_text_fallback', {
        length: initialText.length,
        tabId: mountTabId,
      });
      showLoadingOverlay = false;
      return;
    }

    autosave?.dispose();
    autosave = new AutosaveManager({
      delay: 1500,
      onSave: async () => {
        await shell().saveDocument({ tabId: mountTabId, skipSnapshot: true });
      },
    });

    const dark = shell().getEffectiveScheme() === 'dark';
    try {
      setMermaidTheme(dark ? 'dark' : 'default');
    } catch {
      /* mermaid host optional at first paint */
    }

    if (active) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      });
      if (isUnmountStale(gen)) {
        showLoadingOverlay = false;
        return;
      }
    }

    let handle: EditorHandle;
    try {
      handle = await createMdEditor({
        parent: container,
        doc: initialText,
        dark,
        strings: buildCrepeLocaleStrings((key) => t(key)),
        enableLatex: settings.renderMath,
        katexOptions: {
          throwOnError: !settings.mathJaxCompatMode,
          macros: settings.mathMacros ?? {},
        },
        uploadImage,
        resolveImageSrc: (src) => {
          if (!src) return src;
          if (/^(https?:|data:|asset:|blob:|file:)/i.test(src)) return src;
          // Absolute filesystem path (Windows "C:/..." or POSIX "/...")
          if (/^[a-zA-Z]:[/\\]/.test(src)) {
            try {
              return convertFileSrc(src);
            } catch {
              return src;
            }
          }
          // Relative path: if starting with '/', resolve against workspace root;
          // otherwise resolve against document directory (falling back to workspace root).
          let baseDir = '';
          if (src.startsWith('/')) {
            baseDir = shell().getRootPath() || '';
          } else {
            const currentDoc = tab?.path || shell().getPath();
            if (currentDoc) {
              baseDir = currentDoc.replace(/[/\\][^/\\]+$/, '');
            }
            if (!baseDir) {
              baseDir = shell().getRootPath() || '';
            }
          }
          if (!baseDir) return src;

          try {
            const absolutePath = resolveRelativePath(baseDir, src);
            return convertFileSrc(absolutePath);
          } catch {
            return src;
          }
        },
        renderMermaid: settings.renderMermaid ? renderMermaid : undefined,
        onWikiLink: (target) => {
          void shell().navigateWikiLink(target, shell().getRootPath());
        },
        aiProvider: shell().createAiProvider?.() ?? undefined,
        onSlashAiAction: (action) => {
          if (action === 'prompt') {
            shell().triggerInlinePrompt?.();
          } else if (action === 'complete') {
            shell().triggerInlineComplete?.();
          }
        },
        onDocChange: (markdown, meta) => {
          if (isUnmountStale(gen) || syncingExternal) return;
          lastPushedMarkdown = markdown;
          shell().updateText(markdown, {
            userEdit: meta.userEdit,
            reason: meta.userEdit ? 'editor_change' : 'editor_programmatic',
            source: 'onDocChange',
            tabId: mountTabId,
          });
          shell().rebuildOutline(markdown);
          if (meta.userEdit && settings.autoSave) autosave?.schedule(markdown);
          if (meta.userEdit) shell().scheduleFtsUpdate();
        },
      });
    } catch (e) {
      log.warn('Crepe mount failed', { ...errorFields(e) });
      shell().showUserError(String(e));
      if (!isUnmountStale(gen)) showLoadingOverlay = false;
      return;
    }

    if (isUnmountStale(gen)) {
      handle.destroy();
      showLoadingOverlay = false;
      return;
    }

    ownedHandle = handle;
    mountedLocale = getLocale();
    // The editor now holds `initialText`; treat that store value as already
    // applied so the sync effect doesn't re-parse the document we just built.
    // A remount seeded from `prevMarkdown` deliberately keeps the store value
    // unaccounted so syncExternalText still reconciles it.
    lastSyncedStoreText = prevMarkdown ?? storedText;
    // Pool race: a rapid tab switch can let a background tab's async mount
    // finish after it is no longer active — only the active tab owns the
    // global handle / e2e hook. Per-tab registration always happens (the
    // pool activates it later via the onHandle report).
    const isActiveTab = shell().getActiveTabId() === mountTabId;
    shell().setHandlerEditorView(mountTabId, isActiveTab ? handle : null);
    if (isActiveTab) {
      shell().setEditorHandle(handle);
      shell().registerE2eEditorHook({
        getMarkdown: () => handle.getMarkdown(),
        setMarkdown: (text: string) => handle.setMarkdown(text),
        focus: () => handle.focus(),
      });
    }
    onHandle?.(mountTabId, handle);

    applyChromeClasses(handle);
    // Handle content === initialText here — reuse the string instead of
    // paying a full handle.getMarkdown() remark serialization.
    shell().rebuildOutline(initialText);

    // Remount continuity: restore caret (scrolls it into view), else keep
    // the previous scroll offset so a locale rebuild doesn't jump to top.
    if (prevSel && (prevSel.pmFrom !== prevSel.pmTo || prevSel.text)) {
      try {
        handle.setSelection(prevSel.pmFrom, prevSel.pmTo);
      } catch {
        handle.getRoot().scrollTop = prevScrollTop;
      }
    } else if (prevMarkdown !== null) {
      handle.getRoot().scrollTop = prevScrollTop;
    } else if (isActiveTab) {
      // Fresh mount of the active tab (e.g. pool revisit after eviction):
      // restore the persisted caret/scroll without stealing focus. Search
      // reveals below take precedence.
      restorePersistedViewState(handle);
    }

    const revealLine = shell().consumePendingEditorReveal(mountTabId);
    if (revealLine != null && revealLine > 0) {
      // Precise first (PM position via the line's text), approximate
      // line-height scroll as fallback — mirrors revealEditorLineForTab.
      if (!revealMarkdownLine(handle, revealLine)) {
        handle.getRoot().scrollTop = Math.max(0, (revealLine - 1) * 24);
      }
    }

    journalInfo('handler.markdown.crepe_ready', {
      tabId: mountTabId,
      docLength: initialText.length,
    });
    if (!isUnmountStale(gen)) showLoadingOverlay = false;
  }

  /**
   * Resolve a 1-based markdown line to a PM position and select it
   * (selection scrolls into view). False → caller falls back to approx scroll.
   */
  function revealMarkdownLine(handle: EditorHandle, line: number): boolean {
    try {
      const lines = handle.getMarkdown().split('\n');
      if (line < 1 || line > lines.length) return false;
      const raw = (lines[line - 1] ?? '').trim();
      if (!raw) return false;
      const probe = raw
        .replace(/^#{1,6}\s+/, '')
        .replace(/^([-*+]|\d+[.)])\s+/, '')
        .replace(/^>\s?/, '')
        .replace(/[*_`~#[\]()!|<>]/g, '')
        .trim()
        .slice(0, 48);
      if (!probe) return false;
      const escaped = probe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matches = handle.findMatchesInText(new RegExp(escaped));
      if (matches.length === 0) return false;
      const m = matches[0]!;
      handle.setSelection(m.pmFrom, m.pmTo);
      return true;
    } catch {
      return false;
    }
  }

  function applyChromeClasses(handle: EditorHandle) {    const root = handle.getRoot();
    root.classList.toggle('md-typewriter', settings.typewriterMode);
    root.classList.toggle('md-focus-mode', settings.focusMode);
    root.style.setProperty('--editor-font-size', `${settings.fontSize}px`);
    root.style.setProperty('--editor-line-height', String(settings.lineHeight));
    // NOTE: --font-sans/--font-serif do not exist in the token files —
    // always resolve to defined stacks (tokens.css: --font-cjk/--font-mono)
    // plus the fontsource-bundled faces, otherwise the setting silently
    // falls back to body inheritance.
    const fam =
      settings.fontFamily === 'mono'
        ? `'JetBrains Mono', var(--font-mono)`
        : settings.fontFamily === 'serif'
          ? `Georgia, Cambria, 'Noto Serif SC', 'Songti SC', serif`
          : `var(--font-cjk)`;
    root.style.setProperty('--editor-font-family', fam);
    const width = shell().editorWidthMap[settings.editorWidth] ?? '48rem';
    root.style.setProperty('--editor-max-width', width);
  }

  function syncExternalText() {
    const handle = ownedHandle;
    if (!handle || !tab) return;
    const external = tab.text ?? '';
    // Fast path: this exact store value was already applied (our own mount,
    // our own keystroke echo, or an earlier sync). The store bumps `revision`
    // for unrelated tabs too, so this is the common case on every switch.
    if (external === lastSyncedStoreText) return;
    lastSyncedStoreText = external;
    // Echo of our own keystroke (onDocChange → updateText → tab.text):
    // skip the full getMarkdown() serialization, we know we're in sync.
    if (lastPushedMarkdown !== null && external === lastPushedMarkdown) return;
    // Late large content (background pool tab finishing load after an empty
    // mount): stop feeding Crepe and fall back to the plain-text viewer.
    if (external.length >= LARGE_DOC_FALLBACK && !forceTextFallback) {
      forceTextFallback = true;
      tearDownHandle('large_doc_late_fallback');
      return;
    }
    const current = handle.getMarkdown();
    if (external === current) return;
    syncingExternal = true;
    try {
      handle.setMarkdown(external, { programmatic: true });
      lastPushedMarkdown = external;
      shell().rebuildOutline(external);
    } finally {
      queueMicrotask(() => {
        syncingExternal = false;
      });
    }
  }

  /**
   * Restore the persisted caret + scroll offset (tab.viewerState, written by
   * onDeactivate) without stealing focus. Search-result reveals take
   * precedence and run separately.
   */
  function restorePersistedViewState(handle: EditorHandle) {
    try {
      const vs = tab?.viewerState;
      if (vs?.selectionAnchor != null && vs.selectionHead != null) {
        handle.setSelection(vs.selectionAnchor, vs.selectionHead, { focus: false });
      }
      if (vs?.scrollTop != null) {
        handle.getRoot().scrollTop = vs.scrollTop;
      }
    } catch {
      /* Stale viewerState — safe to ignore. */
    }
  }

  /** Shared teardown for unmount + late-fallback (flush, unregister). */
  function tearDownHandle(reason: string) {
    const dying = ownedHandle;
    ownedHandle = null;
    if (dying) {
      // Flush edits newer than Milkdown's debounced (200ms) markdownUpdated
      // so pool eviction / tab close never drops the last keystrokes.
      try {
        const pending = dying.getMarkdown();
        if (tab?.id && pending !== tab.text) {
          shell().updateText(pending, {
            userEdit: true,
            reason: `editor_flush_${reason}`,
            source: 'onUnmount',
            tabId: tab.id,
          });
        }
      } catch {
        /* readback failed — keep the stored text */
      }
      try {
        dying.destroy();
      } catch {
        /* ignore */
      }
      onHandle?.(tab?.id ?? '', null);
    }
    if (tab?.id) shell().setHandlerEditorView(tab.id, null);
    if (dying && shell().getEditorHandle() === dying) {
      shell().setEditorHandle(null);
      shell().clearE2eEditorHook();
    }
  }

  function onContextMenu(e: MouseEvent) {
    const handle = ownedHandle;
    if (!handle) return;
    const sel = handle.getSelection();
    if (sel && sel.text.trim()) {
      e.preventDefault();
      blockActionMenu = null;
      selectionContextMenu = { x: e.clientX, y: e.clientY, selection: sel };
      return;
    }
    // Block right-click (empty selection): retarget the caret into the
    // clicked block and open the block action menu. Unresolved clicks keep
    // the previous behavior (no menu).
    try {
      const probed = handle.getBlockInfoAtCoords(e.clientX, e.clientY);
      if (probed && handle.selectBlockAtCoords(e.clientX, e.clientY)) {
        e.preventDefault();
        const info = handle.getBlockInfo() ?? probed;
        selectionContextMenu = null;
        blockActionMenu = { x: e.clientX, y: e.clientY, info, handle };
      }
    } catch {
      /* probe failed — no menu, same as before */
    }
  }

  /**
   * Probe rightward from the handle into the text column. The handle floats
   * in the gutter (its width varies with editorWidth/zoom), so a single
   * fixed offset can land outside the document where posAtCoords resolves
   * nothing — which silently fell back to the upstream menu. Blocks are
   * full-width rows, so the first hit scanning right is the handle's row.
   */
  function probeHandleBlock(
    handle: EditorHandle,
    rect: Pick<DOMRect, 'top' | 'right' | 'height'>,
  ): { info: BlockInfo; x: number; y: number } | null {
    const py = rect.top + rect.height / 2;
    for (const dx of [12, 28, 48, 80, 128, 200, 320]) {
      const px = rect.right + dx;
      try {
        const info = handle.getBlockInfoAtCoords(px, py);
        if (info) return { info, x: px, y: py };
      } catch {
        /* try the next offset */
      }
    }
    return null;
  }

  /**
   * Click (press + release without moving) on the six-dot drag grip opens
   * the block action menu; a real drag (>6px) is left fully untouched.
   * The `+` button keeps its native behavior (insert a block + slash menu).
   * Safe by construction: HTML5 DnD only starts after a movement threshold,
   * and pointerdown is never intercepted, so drag initiation is unaffected.
   */
  // Grip click-vs-drag tracking. Everything below keys off the pointerDOWN
  // snapshot: native HTML5 drag can retarget (or swallow) the pointerup, so
  // consulting e.target on release misfires after any micro-jitter.
  interface GripPress {
    x: number;
    y: number;
    top: number;
    right: number;
    height: number;
    time: number;
  }
  let gripPress: GripPress | null = null;

  function clearGripPress() {
    gripPress = null;
  }

  function gripItemFromEvent(e: Event): HTMLElement | null {
    const target = e.target as HTMLElement | null;
    const item = target?.closest?.('.milkdown-block-handle .operation-item');
    if (!(item instanceof HTMLElement)) return null;
    const siblings = item.parentElement
      ? Array.from(item.parentElement.querySelectorAll(':scope > .operation-item'))
      : [];
    // Second operation-item is the drag grip; the first is the `+` button.
    return siblings[1] === item ? item : null;
  }

  function onGripPointerDownCapture(e: PointerEvent) {
    const handle = ownedHandle;
    if (!handle) {
      gripPress = null;
      return;
    }
    const item = gripItemFromEvent(e);
    if (!item) {
      gripPress = null;
      return;
    }
    const rect = item.getBoundingClientRect();
    gripPress = {
      x: e.clientX,
      y: e.clientY,
      top: rect.top,
      right: rect.right,
      height: rect.height,
      time: Date.now(),
    };
    journalInfo('handler.markdown.block_menu.press', {
      build: GRIP_BUILD_TAG,
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      button: e.button,
    });
  }

  function onGripPointerMoveCapture(e: PointerEvent) {
    const press = gripPress;
    if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
      gripPress = null;
      journalInfo('handler.markdown.block_menu.press_discard', {
        build: GRIP_BUILD_TAG,
        reason: 'moved',
      });
    }
  }

  function onGripPointerUpCapture(e: PointerEvent) {
    const press = gripPress;
    gripPress = null;
    if (!press) return;
    // Touch/pen releases don't reliably report button 0 (often -1); only
    // filter the button for real mice so taps are never eaten silently.
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const handle = ownedHandle;
    if (!handle) {
      journalInfo('handler.markdown.block_menu.press_orphaned', {
        build: GRIP_BUILD_TAG,
        reason: 'no_handle',
      });
      return;
    }
    if ((settings as { advancedBlockMenu?: boolean }).advancedBlockMenu === false) {
      journalInfo('handler.markdown.block_menu.press_discard', {
        build: GRIP_BUILD_TAG,
        reason: 'suppressed_by_setting',
      });
      return;
    }
    try {
      // Probe from the DOWN-time geometry: after native-drag interference
      // the release event's target is unreliable, the press point isn't.
      const probe = probeHandleBlock(handle, press);
      if (!probe) {
        journalWarn('handler.markdown.block_menu_probe_miss', { build: GRIP_BUILD_TAG });
        return;
      }
      if (!handle.selectBlockAtCoords(probe.x, probe.y)) {
        journalWarn('handler.markdown.block_menu_retarget_miss', {
          build: GRIP_BUILD_TAG,
          kind: probe.info.kind,
        });
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const info = handle.getBlockInfo() ?? probe.info;
      selectionContextMenu = null;
      blockActionMenu = { x: press.x, y: press.y, info, handle };
      journalInfo('handler.markdown.block_menu_open', { build: GRIP_BUILD_TAG, kind: info.kind });
    } catch (err) {
      journalWarn('handler.markdown.block_menu_probe_threw', {
        build: GRIP_BUILD_TAG,
        ...errorFields(err),
      });
    }
  }

  $effect(() => {
    void settings.typewriterMode;
    void settings.focusMode;
    void settings.fontSize;
    void settings.lineHeight;
    void settings.fontFamily;
    void settings.editorWidth;
    if (ownedHandle) applyChromeClasses(ownedHandle);
  });

  // Dark theme follows the workbench color scheme reactively. Crepe's
  // classic/classic-dark stylesheets are scoped to `.milkdown` at equal
  // specificity, so the dark palette is applied via the `md-crepe-dark`
  // host class instead of importing both stylesheets globally.
  // No rebuild is needed on scheme flip: the palette is pure CSS variables
  // and the CodeMirror block theme is unconditionally oneDark (upstream
  // library default), so the class toggle is sufficient and undo survives.
  const scheme = $derived(shell().getEffectiveScheme());
  $effect(() => {
    const dark = scheme === 'dark';
    const handle = ownedHandle;
    if (handle) {
      handle.getRoot().classList.toggle('md-crepe-dark', dark);
    }
    try {
      setMermaidTheme(dark ? 'dark' : 'default');
    } catch {
      /* mermaid host optional at first paint */
    }
  });

  $effect(() => {
    void tab?.text;
    void tab?.id;
    syncExternalText();
  });

  $effect(() => {
    if (isLargeDoc || forceTextFallback) return;
    if (shell().consumeFindReplaceRequest()) {
      showFindReplace = true;
    }
  });

  // Crepe chrome labels are fixed at construction — rebuild on UI language
  // switch so slash menu / tooltips / picker follow. Content, caret and
  // scroll offset survive via createEditorInstance preservation. Pooled
  // background viewers skip the rebuild until visible (see `active`).
  $effect(() => {
    void i18nTick;
    const loc = getLocale();
    if (mountedLocale !== null && mountedLocale !== loc && ownedHandle && active) {
      void createEditorInstance();
    }
  });

  onMount(() => {
    if ((tab?.text ?? '').length >= LARGE_DOC_FALLBACK) {
      journalWarn('handler.markdown.large_doc_text_fallback', {
        length: tab?.text?.length ?? 0,
        tabId: tab?.id,
      });
      return;
    }
    void createEditorInstance();
    window.addEventListener('pointerdown', onGripPointerDownCapture, true);
    window.addEventListener('pointermove', onGripPointerMoveCapture, true);
    window.addEventListener('pointerup', onGripPointerUpCapture, true);
    window.addEventListener('pointercancel', clearGripPress, true);
    return () => {
      window.removeEventListener('pointerdown', onGripPointerDownCapture, true);
      window.removeEventListener('pointermove', onGripPointerMoveCapture, true);
      window.removeEventListener('pointerup', onGripPointerUpCapture, true);
      window.removeEventListener('pointercancel', clearGripPress, true);
      mountGeneration += 1;
      autosave?.dispose();
      autosave = null;
      // tearDownHandle flushes pending edits, unregisters the per-tab view
      // and clears the global handle / e2e hook only when they belong to
      // the dying instance (pool eviction of a background tab must not
      // disturb the active tab's hook).
      tearDownHandle('unmount');
    };
  });
</script>

<div class="markdown-viewer" class:mdx={isMdxDocument}>
  {#if isMdxDocument}
    <div class="mdx-banner" role="status">
      <Codicon name="warning" size={14} />
      <span>{t('editor.mdxWarning')}</span>
    </div>
  {/if}

  {#if isLargeDoc || forceTextFallback}
    <div class="mdx-banner" role="status">
      <Codicon name="warning" size={14} />
      <span>{t('editor.largeFilePlain')}</span>
    </div>
    <div class="crepe-mount">
      <TextViewer {tab} />
    </div>
  {:else}
    {#if showFindReplace}
      <FindReplaceBar
        editorHandle={ownedHandle ?? shell().getEditorHandle()}
        onClose={() => (showFindReplace = false)}
      />
    {/if}

    <div class="crepe-mount">
      <div
        class="crepe-scroll"
        bind:this={container}
        oncontextmenu={onContextMenu}
        role="textbox"
        tabindex="-1"
        aria-label={t('editor.ariaLabel')}
      ></div>
    </div>

    {#if showLoadingOverlay}
      <div class="loading-overlay">{t('editor.loading')}</div>
    {/if}

    {#if selectionContextMenu && EditorSelectionContextMenu}
      <EditorSelectionContextMenu
        x={selectionContextMenu.x}
        y={selectionContextMenu.y}
        onCopy={() => {
          const s = selectionContextMenu?.selection;
          if (s?.markdown || s?.text) {
            void navigator.clipboard.writeText(s.markdown || s.text);
          }
          selectionContextMenu = null;
        }}
        onAddToChat={() => {
          const s = selectionContextMenu?.selection;
          const active = shell().getActiveTab();
          if (s && active) {
            shell().addSelectionToChat({
              text: s.text,
              from: s.pmFrom,
              to: s.pmTo,
              startLine: s.startLine,
              endLine: s.endLine,
              fileName: active.fileName,
              markdown: s.markdown,
            });
          }
          selectionContextMenu = null;
        }}
        onAiRewrite={() => {
          const s = selectionContextMenu?.selection;
          if (s) shell().openInlineRewrite(s);
          selectionContextMenu = null;
        }}
        onClose={() => (selectionContextMenu = null)}
      />
    {/if}

    {#if blockActionMenu && Boolean(Codicon)}
      <BlockActionMenu
        x={blockActionMenu.x}
        y={blockActionMenu.y}
        handle={blockActionMenu.handle}
        info={blockActionMenu.info}
        {Codicon}
        onClose={() => (blockActionMenu = null)}
      />
    {/if}
  {/if}
</div>

<style>
  .markdown-viewer {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    min-height: 0;
  }
  .crepe-mount {
    flex: 1;
    min-height: 0;
    /* Outer frame only flexes + clips. The inner .crepe-scroll (which also
       carries .md-crepe-host from nexus-engine) owns `overflow-y: auto`.
       Never put `overflow` on both layers of the same element again — the
       `hidden` would win the cascade and pin long docs to one viewport. */
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .crepe-scroll {
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .mdx-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.75rem;
    background: color-mix(in srgb, #e2a03f 18%, transparent);
    font-size: 12px;
    color: var(--wb-editor-foreground, #ccc);
  }
  .loading-overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--wb-editor-background, #1e1e1e) 70%, transparent);
  }
</style>
