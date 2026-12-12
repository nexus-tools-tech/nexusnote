<script lang="ts">
  /**
   * Pooled Markdown viewers — keeps recently used Markdown tabs mounted
   * (hidden) so switching tabs preserves undo history, caret and scroll.
   *
   * - Mounts lazily on first activation, evicts LRU beyond POOL_CAP.
   * - Eviction/unmount flushes pending edits first (see MarkdownViewer).
   * - Activation points the global EditorHandle / e2e hook / outline at
   *   the newly visible handle; caret+scroll restore runs through the
   *   existing DocumentPane onActivate path (register.ts).
   */
  import type { TabState } from '@nexus-note/document-core';
  import type { EditorHandle } from '@nexus-note/nexus-engine';
  import { getMarkdownDesktopBridge } from './bridge.js';
  import MarkdownViewer from './MarkdownViewer.svelte';
  import { updatePoolMembership } from './pool.js';

  interface Props {
    tabs: TabState[];
    activeTabId: string | null;
  }

  let { tabs, activeTabId }: Props = $props();
  const shell = () => getMarkdownDesktopBridge();

  // Keep up to 8 Markdown tabs mounted: switching within the pool is a
  // display:none/flex flip with zero parsing, while eviction costs a full
  // Crepe rebuild (remark parse + CodeMirror fences). 8 balances hit rate
  // against hidden-DOM memory for typical note sizes (<100KB).
  const POOL_CAP = 8;

  let visited = $state<string[]>([]);
  // Live handles by tab id (reported via MarkdownViewer onHandle).
  // Plain Map: only read inside effects keyed on activeTabId.
  const handles = new Map<string, EditorHandle>();

  const openIds = $derived(tabs.map((t) => t.id));

  $effect(() => {
    const ids = openIds;
    const active = activeTabId;
    const next = updatePoolMembership(visited, active, ids, POOL_CAP);
    if (next.length !== visited.length || next.some((v, i) => v !== visited[i])) {
      visited = next;
    }
  });

  const pooledTabs = $derived(tabs.filter((t) => visited.includes(t.id)));

  function onHandle(tabId: string, handle: EditorHandle | null) {
    if (handle) handles.set(tabId, handle);
    else handles.delete(tabId);
  }

  let prevActiveId: string | null = null;
  $effect(() => {
    const id = activeTabId;
    const prev = prevActiveId;
    prevActiveId = id;
    if (!id || prev === id) return;
    const handle = handles.get(id);
    if (!handle) {
      // First visit (mount in flight) or evicted: clear the global handle
      // so menus/AI never act on the previous tab's editor. The mount
      // path self-registers once it completes and the tab is still active.
      shell().setEditorHandle(null);
      shell().clearE2eEditorHook();
      return;
    }
    shell().setHandlerEditorView(id, handle);
    shell().setEditorHandle(handle);
    shell().registerE2eEditorHook({
      getMarkdown: () => handle.getMarkdown(),
      setMarkdown: (text: string) => handle.setMarkdown(text),
      focus: () => handle.focus(),
    });
    // Store text is already synced on switch (syncEditorTextToTab) — reuse
    // it instead of a full handle.getMarkdown() remark serialization.
    const tabText = tabs.find((t) => t.id === id)?.text;
    shell().rebuildOutline(tabText ?? handle.getMarkdown());
    // Re-run floating-ui positioning against the now-visible layout so a
    // handle measured while hidden (rapid tab-switch mount race) snaps back
    // to the left gutter instead of sticking wherever flip() parked it.
    // Deferred to the next frame: repositionBlockHandle forces a synchronous
    // layout of the whole freshly-revealed document, which would otherwise
    // land between the switch and its first paint.
    try {
      requestAnimationFrame(() => handle.repositionBlockHandle());
    } catch {
      /* best-effort — real mouse movement recomputes anyway */
    }
  });
</script>

<div class="markdown-pool">
  {#each pooledTabs as t (t.id)}
    {@const isActive = t.id === activeTabId}
    <div
      class="pool-slot"
      class:active={isActive}
      inert={!isActive || undefined}
      aria-hidden={!isActive || undefined}
    >
      <MarkdownViewer tab={t} onHandle={onHandle} active={isActive} />
    </div>
  {/each}
</div>

<style>
  .markdown-pool {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .pool-slot {
    position: absolute;
    inset: 0;
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    z-index: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  .pool-slot.active {
    position: relative;
    visibility: visible;
    opacity: 1;
    pointer-events: auto;
    z-index: 1;
    flex: 1;
  }
</style>
