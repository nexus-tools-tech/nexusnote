<script lang="ts">
  /**
   * ExplorerView — 单工作区文件侧边栏。
   * 只显示 current：folder → 文件树；file → 单文件卡；null → 空态。
   * 支持右键上下文菜单（打开、显示所在文件夹、新建文件/文件夹、重命名、删除、复制副本、复制路径、添加到 AI 对话）。
   */

  import {
    getCurrentWorkspace,
    getFileTree,
    getIsLoading,
    toggleDirectory,
    openFolderDialog,
    openFileDialog,
    refreshDirectory,
  } from '../stores/file-system.svelte';
  import {
    openTreeFile,
    getActiveTab,
    handleFileRenamed,
    handleFileDeleted,
  } from '../stores/doc-model.svelte';
  import { addComposerAttachedContext } from '../stores/ai-chat.svelte';
  import { openAiPanel } from '../stores/ai-panel.svelte';
  import { invoke } from '@nexus-note/ipc';
  import { getLogger, errorFields } from '@nexus-note/logger';
  import { showUserError } from '../stores/ui.svelte';
  import type { FileTreeNode } from '../stores/file-system.svelte';
  import { t } from '@nexus-note/i18n';
  import Codicon from '../ui/Codicon.svelte';
  import FileContextMenu from './FileContextMenu.svelte';
  import type { FileContextMenuTarget } from './FileContextMenu.svelte';
  import FileActionDialog from './FileActionDialog.svelte';
  import type { FileActionMode } from './FileActionDialog.svelte';

  const current = $derived(getCurrentWorkspace());
  // 订阅 file-system runes：getFileTree/getIsLoading 内部读取 $state，derived 自动跟踪
  const flatNodes = $derived(getFileTree());
  const loading = $derived(getIsLoading());
  const activeTab = $derived(getActiveTab());
  const log = getLogger('ExplorerView');

  let selectedPath = $state<string | null>(null);
  let contextMenu = $state<{
    x: number;
    y: number;
    target: FileContextMenuTarget;
  } | null>(null);

  let actionDialog = $state<{
    mode: FileActionMode;
    targetName: string;
    targetPath: string;
    isDir: boolean;
  } | null>(null);

  /** Per-level indent (px). */
  const TREE_INDENT_PX = 16;
  const TREE_BASE_INDENT_PX = 14;

  function itemIndentPx(depth: number): number {
    return TREE_BASE_INDENT_PX + depth * TREE_INDENT_PX;
  }

  function normalizeDocPath(filePath?: string | null): string {
    if (!filePath) return '';
    const isWin =
      typeof navigator !== 'undefined' &&
      (navigator.platform?.toLowerCase().includes('win') ?? false);
    const normalized = isWin ? filePath.replace(/\//g, '\\') : filePath;
    return normalized.toLowerCase();
  }

  function parentDirOf(filePath: string): string {
    const idx = filePath.search(/[/\\][^/\\]+$/);
    return idx > 0 ? filePath.slice(0, idx) : filePath;
  }

  function getRelativePath(targetPath: string, rootPath: string): string {
    const normTarget = targetPath.replace(/\\/g, '/');
    const normRoot = rootPath.replace(/\\/g, '/').replace(/\/$/, '');
    if (normTarget.startsWith(`${normRoot}/`)) {
      return normTarget.slice(normRoot.length + 1);
    }
    return targetPath;
  }

  async function handleItemClick(node: FileTreeNode) {
    selectedPath = node.path;
    if (node.isDir) {
      void toggleDirectory(node.path);
      return;
    }
    log.info('Explorer file click', { path: node.path, name: node.name });
    try {
      await openTreeFile(node.path);
    } catch (e) {
      log.error('Explorer file click failed', { path: node.path });
      showUserError(e);
    }
  }

  let lastTreeActionKey = '';
  let lastTreeActionAt = 0;

  function requestItemActivate(node: FileTreeNode) {
    const key = node.path;
    const now = Date.now();
    if (lastTreeActionKey === key && now - lastTreeActionAt < 400) return;
    lastTreeActionKey = key;
    lastTreeActionAt = now;
    void handleItemClick(node);
  }

  function handleContextMenu(
    e: MouseEvent,
    target: FileContextMenuTarget,
  ) {
    e.preventDefault();
    e.stopPropagation();
    selectedPath = target.path;
    contextMenu = {
      x: e.clientX,
      y: e.clientY,
      target,
    };
  }

  async function handleReveal(path: string) {
    try {
      await invoke('show_in_folder', { path });
    } catch (e) {
      log.error('Reveal in folder failed', { path, ...errorFields(e) });
      showUserError(e);
    }
  }

  async function handleDuplicate(path: string) {
    try {
      const newPath = await invoke<string>('duplicate_file', { path });
      await refreshDirectory();
      if (newPath) {
        selectedPath = newPath;
        await openTreeFile(newPath);
      }
    } catch (e) {
      log.error('Duplicate file failed', { path, ...errorFields(e) });
      showUserError(e);
    }
  }

  async function handleCopyPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
    } catch (e) {
      log.warn('Clipboard writeText failed', { ...errorFields(e) });
    }
  }

  async function handleCopyRelativePath(path: string) {
    if (!current) return;
    const root = current.kind === 'folder' ? current.path : current.rootPath;
    const rel = getRelativePath(path, root);
    try {
      await navigator.clipboard.writeText(rel);
    } catch (e) {
      log.warn('Clipboard writeText failed', { ...errorFields(e) });
    }
  }

  function handleAddToChat(target: FileContextMenuTarget) {
    const root = current?.kind === 'folder' ? current.path : (current?.rootPath ?? '');
    addComposerAttachedContext({
      id: `ctx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: target.name,
      type: target.isDir ? 'folder' : 'file',
      path: target.path,
      relativePath: getRelativePath(target.path, root),
    });
    openAiPanel();
  }

  async function handleActionConfirm(newName?: string) {
    if (!actionDialog) return;
    const { mode, targetPath, isDir } = actionDialog;
    const isWin =
      typeof navigator !== 'undefined' &&
      (navigator.platform?.toLowerCase().includes('win') ?? false);
    const sep = isWin ? '\\' : '/';

    if (mode === 'delete') {
      await invoke('delete_path', { path: targetPath });
      handleFileDeleted(targetPath);
      if (selectedPath === targetPath) selectedPath = null;
      await refreshDirectory();
      return;
    }

    if (!newName) return;

    if (mode === 'rename') {
      const parent = parentDirOf(targetPath);
      const newPath = `${parent}${sep}${newName}`;
      await invoke('rename_path', { oldPath: targetPath, newPath });
      handleFileRenamed(targetPath, newPath);
      if (selectedPath === targetPath) selectedPath = newPath;
      await refreshDirectory();
      return;
    }

    if (mode === 'new-file') {
      const baseDir = isDir ? targetPath : parentDirOf(targetPath);
      const fileNameWithExt = newName.includes('.') ? newName : `${newName}.md`;
      const newFilePath = `${baseDir}${sep}${fileNameWithExt}`;
      await invoke('create_file', { path: newFilePath });
      await refreshDirectory();
      selectedPath = newFilePath;
      await openTreeFile(newFilePath);
      return;
    }

    if (mode === 'new-folder') {
      const baseDir = isDir ? targetPath : parentDirOf(targetPath);
      const newFolderPath = `${baseDir}${sep}${newName}`;
      await invoke('create_dir', { path: newFolderPath });
      await refreshDirectory();
      return;
    }
  }

  function computeIndentGuides(nodes: FileTreeNode[]): boolean[][] {
    const n = nodes.length;
    if (n === 0) return [];

    const maxDepth = nodes.reduce((m, node) => Math.max(m, node.depth), 0) + 1;
    const firstLeq: number[][] = Array.from({ length: maxDepth }, () => new Array(n).fill(n));

    for (let d = 0; d < maxDepth; d++) {
      const boundary = firstLeq[d];
      for (let i = n - 2; i >= 0; i--) {
        boundary[i] = nodes[i + 1].depth <= d ? i + 1 : boundary[i + 1];
      }
    }

    const guides: boolean[][] = [];
    for (let i = 0; i < n; i++) {
      const depth = nodes[i].depth;
      const levelLines: boolean[] = [];
      for (let d = 0; d < depth; d++) {
        levelLines.push(firstLeq[d][i] > i + 1);
      }
      guides.push(levelLines);
    }
    return guides;
  }

  const flatItems = $derived.by(() => {
    const guides = computeIndentGuides(flatNodes);
    return flatNodes.map((node, i) => ({ ...node, indentLevels: guides[i] }));
  });

  function fileBaseName(p: string): string {
    return p.split(/[/\\]/).filter(Boolean).pop() ?? p;
  }
</script>

<div class="explorer-view">
  {#if !current}
    <div class="empty-state">
      <p>{t('sidebar.noDirectory')}</p>
      <div class="empty-actions">
        <button type="button" class="open-folder-btn" onclick={() => openFolderDialog()}>
          <Codicon name="folder-open" size={14} />
          {t('sidebar.openFolder')}
        </button>
        <button type="button" class="open-folder-btn" onclick={() => openFileDialog()}>
          <Codicon name="file" size={14} />
          {t('sidebar.openFile')}
        </button>
      </div>
    </div>
  {:else if current.kind === 'file'}
    <section class="workspace-section">
      <div
        class="workspace-header"
        title={current.path}
        oncontextmenu={(e) =>
          current &&
          handleContextMenu(e, {
            name: fileBaseName(current.path),
            path: current.path,
            isDir: false,
          })}
      >
        <Codicon name="file" size={14} class="folder-icon" />
        <span class="workspace-name">{fileBaseName(current.path)}</span>
      </div>
      <div class="single-file-card" title={current.path}>
        <div class="single-file-path">{current.path}</div>
        <button
          type="button"
          class="file-item single-file-open"
          class:selected={selectedPath === current.path ||
            (activeTab?.path && normalizeDocPath(activeTab.path) === normalizeDocPath(current.path))}
          onclick={() => current && openTreeFile(current.path)}
          oncontextmenu={(e) =>
            current &&
            handleContextMenu(e, {
              name: fileBaseName(current.path),
              path: current.path,
              isDir: false,
            })}
        >
          <Codicon name="file" size={16} />
          <span class="file-name">{fileBaseName(current.path)}</span>
        </button>
        <p class="single-file-hint">{t('workspace.singleFileHint')}</p>
      </div>
    </section>
  {:else}
    <section class="workspace-section">
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="workspace-header"
        title={current.path}
        oncontextmenu={(e) =>
          current &&
          handleContextMenu(e, {
            name: current.label,
            path: current.path,
            isDir: true,
            depth: -1,
          })}
      >
        <Codicon name="folder" size={14} class="folder-icon" />
        <span class="workspace-name">{current.label}</span>
      </div>

      {#if loading}
        <div class="loading">{t('common.loading')}</div>
      {/if}

      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="file-list"
        oncontextmenu={(e) => {
          if (e.defaultPrevented || !current || current.kind !== 'folder') return;
          handleContextMenu(e, {
            name: current.label,
            path: current.path,
            isDir: true,
            depth: -1,
          });
        }}
      >
        {#each flatItems as item (item.path)}
          <button
            type="button"
            class="file-item"
            class:selected={selectedPath === item.path ||
              (activeTab?.path &&
                normalizeDocPath(activeTab.path) === normalizeDocPath(item.path))}
            onpointerdown={(e) => {
              if (e.button !== 0) return;
              selectedPath = item.path;
              requestItemActivate(item);
            }}
            onclick={() => {
              selectedPath = item.path;
              requestItemActivate(item);
            }}
            oncontextmenu={(e) => handleContextMenu(e, item)}
          >
            <span class="indent-guides" style="width: {itemIndentPx(item.depth)}px;">
              {#each item.indentLevels as hasLine, idx}
                <span
                  class="indent-unit"
                  class:has-line={hasLine}
                  style="left: {TREE_BASE_INDENT_PX + idx * TREE_INDENT_PX}px;"
                >
                  {#if hasLine}
                    <span class="guide-line"></span>
                  {/if}
                </span>
              {/each}
            </span>
            <span class="file-icon" style="margin-left: {itemIndentPx(item.depth)}px;">
              <Codicon
                name={item.isDir ? (item.expanded ? 'folder-open' : 'folder') : 'file'}
                size={16}
              />
            </span>
            <span class="file-name">{item.name}</span>
          </button>
        {/each}
      </div>

      {#if flatItems.length === 0 && !loading}
        <div class="workspace-empty">{t('sidebar.noMarkdownFiles')}</div>
      {/if}
    </section>
  {/if}
</div>

{#if contextMenu}
  {@const target = contextMenu.target}
  <FileContextMenu
    x={contextMenu.x}
    y={contextMenu.y}
    {target}
    workspaceRoot={current
      ? current.kind === 'folder'
        ? current.path
        : current.rootPath
      : ''}
    onClose={() => {
      contextMenu = null;
    }}
    onOpen={!target.isDir ? (t) => openTreeFile(t.path) : undefined}
    onRevealInExplorer={(t) => handleReveal(t.path)}
    onNewFile={(t) => {
      actionDialog = {
        mode: 'new-file',
        targetName: '',
        targetPath: t.path,
        isDir: t.isDir,
      };
    }}
    onNewFolder={(t) => {
      actionDialog = {
        mode: 'new-folder',
        targetName: '',
        targetPath: t.path,
        isDir: t.isDir,
      };
    }}
    onRename={(t) => {
      actionDialog = {
        mode: 'rename',
        targetName: t.name,
        targetPath: t.path,
        isDir: t.isDir,
      };
    }}
    onDuplicate={!target.isDir ? (t) => handleDuplicate(t.path) : undefined}
    onDelete={(t) => {
      actionDialog = {
        mode: 'delete',
        targetName: t.name,
        targetPath: t.path,
        isDir: t.isDir,
      };
    }}
    onCopyFullPath={(t) => handleCopyPath(t.path)}
    onCopyRelativePath={(t) => handleCopyRelativePath(t.path)}
    onAddToChat={(t) => handleAddToChat(t)}
  />
{/if}

{#if actionDialog}
  <FileActionDialog
    mode={actionDialog.mode}
    targetName={actionDialog.targetName}
    targetPath={actionDialog.targetPath}
    isDir={actionDialog.isDir}
    onClose={() => {
      actionDialog = null;
    }}
    onConfirm={handleActionConfirm}
  />
{/if}

<style>
  .explorer-view {
    padding: 4px 0;
  }

  .empty-state {
    text-align: center;
    padding: 24px 12px;
    font-size: 12px;
    opacity: 0.6;
  }

  .empty-actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
    margin-top: 10px;
  }

  .open-folder-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border: 1px solid var(--wb-border);
    border-radius: 4px;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 12px;
    cursor: pointer;
  }

  .open-folder-btn:hover {
    background: var(--wb-list-hover-background);
  }

  .workspace-section {
    margin-bottom: 2px;
  }

  .workspace-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    min-height: 26px;
    font-size: 12px;
    font-weight: 700;
    color: var(--wb-sidebar-foreground);
    cursor: default;
    user-select: none;
  }

  .workspace-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    opacity: 0.9;
  }

  .single-file-card {
    padding: 4px 10px 10px;
  }

  .single-file-path {
    font-size: 11px;
    font-family: var(--font-mono);
    opacity: 0.55;
    word-break: break-all;
    margin-bottom: 8px;
  }

  .file-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding: 0 4px 4px;
    min-height: 40px;
  }

  .file-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 8px;
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 13px;
    cursor: pointer;
    border-radius: 4px;
    text-align: left;
    width: 100%;
    transition: background 0.1s;
    position: relative;
    user-select: none;
  }

  .file-item:hover {
    background: var(--wb-list-hover-background);
  }

  .file-item.selected {
    background: var(
      --wb-list-active-selection-background,
      var(--wb-list-hover-background, rgba(0, 0, 0, 0.08))
    );
    color: var(--wb-list-active-selection-foreground, var(--wb-sidebar-foreground));
  }

  .single-file-open {
    border: 1px solid var(--wb-border);
  }

  .indent-guides {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    pointer-events: none;
    flex-shrink: 0;
  }

  .indent-unit {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 16px;
  }

  .guide-line {
    position: absolute;
    left: 50%;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--wb-border);
    opacity: 0.25;
    transform: translateX(-50%);
  }

  .file-icon {
    flex-shrink: 0;
    display: flex;
    opacity: 0.6;
  }

  .file-name {
    text-overflow: ellipsis;
    overflow: hidden;
    white-space: nowrap;
  }

  .workspace-empty,
  .loading {
    text-align: center;
    padding: 8px 12px;
    font-size: 11px;
    opacity: 0.45;
  }
</style>
