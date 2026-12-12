<script lang="ts">
  /**
   * Full-text search panel — searches across all indexed Markdown files.
   * Connected to Rust FTS5 backend via Tauri IPC.
   *
   * Product doc §6.1, Technical doc §11.2
   * Uses --wb-* workbench tokens for VS Code-style chrome.
   */

  import { onMount } from 'svelte';
  import {
    doSearch,
    setQuery,
    closeSearchPanel,
    selectNext,
    selectPrev,
    getQuery,
    getResults,
    getIsSearching,
    getSelectedIndex,
    getHasResults,
    getHasQuery,
  } from '../stores/search.svelte';
  import { openFile } from '../stores/doc-model.svelte';
  import type { SearchHit } from '@nexus-note/ipc';
  import Codicon from '../ui/Codicon.svelte';
  import { t } from '@nexus-note/i18n';
  import { getLogger, errorFields } from '@nexus-note/logger';
  const log = getLogger('SearchPanel');

  let searchInput: HTMLInputElement | undefined = $state();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  const query = $derived(getQuery());
  const results = $derived(getResults());
  const isSearching = $derived(getIsSearching());
  const selectedIndex = $derived(getSelectedIndex());
  const hasResults = $derived(getHasResults());
  const hasQuery = $derived(getHasQuery());

  function handleInput(e: Event) {
    const value = (e.target as HTMLInputElement).value;
    setQuery(value);
    if (debounceTimer) clearTimeout(debounceTimer);
    if (value.trim()) {
      debounceTimer = setTimeout(() => doSearch(value), 300);
    } else {
      void doSearch('');
    }
  }

  async function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectNext();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectPrev();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
        await doSearch(query);
      }
      if (results[selectedIndex]) handleOpenFile(results[selectedIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeSearchPanel();
    }
  }

  async function handleOpenFile(hit: SearchHit) {
    try {
      await openFile(hit.path, { line: hit.line > 0 ? hit.line : undefined });
      closeSearchPanel();
    } catch (e) {
      log.error('Failed to open search result', {
        path: hit.path,
        ...errorFields(e),
        stack: (e as Error)?.stack ?? 'no stack',
      });
    }
  }

  function escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightSnippet(snippet: string, term: string): string {
    if (!snippet) return '';
    if (snippet.includes('<mark class="search-highlight">')) {
      const parts = snippet.split(/(<mark class="search-highlight">[\s\S]*?<\/mark>)/g);
      return parts
        .map((part) => {
          const match = part.match(/^<mark class="search-highlight">([\s\S]*?)<\/mark>$/);
          if (match) {
            return `<mark class="search-highlight">${escapeHtml(match[1])}</mark>`;
          }
          return escapeHtml(part);
        })
        .join('');
    }
    const escaped = escapeHtml(snippet);
    if (!term) return escaped;
    const escapedTerm = escapeHtml(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return escaped.replace(
      new RegExp(`(${escapedTerm})`, 'gi'),
      '<mark class="search-highlight">$1</mark>',
    );
  }

  onMount(() => {
    searchInput?.focus();
  });
</script>

<div
  class="search-panel"
  style="background: var(--wb-sidebar-background); border-top: 1px solid var(--wb-border);"
>
  <!-- Search header -->
  <div class="search-header" style="border-bottom: 1px solid var(--wb-border);">
    <div
      class="search-input-group"
      style="border: 1px solid var(--wb-input-border); background: var(--wb-input-background);"
    >
      <span class="search-icon"><Codicon name="search" size={14} /></span>
      <input
        bind:this={searchInput}
        value={query}
        oninput={handleInput}
        onkeydown={handleKeydown}
        placeholder={t('search.placeholder')}
        class="search-input"
        style="color: var(--wb-input-foreground); font-family: var(--font-latin);"
      />
      {#if isSearching}
        <span class="search-spinner"><Codicon name="refresh" size={12} class="spin" /></span>
      {/if}
    </div>
    <button class="close-btn" onclick={closeSearchPanel} aria-label={t('findReplace.close')}
      ><Codicon name="close" size={14} /></button
    >
  </div>

  <!-- Results -->
  <div class="search-results">
    {#if hasQuery && !hasResults && !isSearching}
      <div class="no-results" style="color: var(--wb-sidebar-foreground);">
        {t('search.noResults')}
      </div>
    {/if}

    {#if !hasQuery}
      <div class="search-hint" style="color: var(--wb-sidebar-foreground);">
        {t('search.typeToSearch')}
      </div>
    {/if}

    {#each results as hit, i}
      <button
        class="result-item"
        class:selected={i === selectedIndex}
        onclick={() => handleOpenFile(hit)}
        style="color: var(--wb-sidebar-foreground);"
      >
        <div class="result-header">
          <span class="result-path" style="color: var(--wb-accent);"
            ><Codicon name="file" size={12} /> {hit.path}</span
          >
          {#if hit.line > 0}
            <span class="result-line" style="color: var(--wb-sidebar-foreground);"
              >{t('search.lineNumber', { line: hit.line })}</span
            >
          {/if}
        </div>
        {#if hit.snippet}
          <div class="result-snippet" style="color: var(--wb-sidebar-foreground);">
            {@html highlightSnippet(hit.snippet, query)}
          </div>
        {:else}
          <div
            class="result-snippet result-snippet-empty"
            style="color: var(--wb-sidebar-foreground);"
          >
            {t('search.matchFound')}
          </div>
        {/if}
      </button>
    {/each}

    {#if hasResults}
      <div class="results-footer" style="color: var(--wb-sidebar-foreground);">
        {results.length}
        {t('search.results')}
      </div>
    {/if}
  </div>
</div>

<style>
  .search-panel {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

  .search-header {
    display: flex;
    align-items: center;
    padding: 8px 12px;
    gap: 8px;
    flex-shrink: 0;
  }

  .search-input-group {
    display: flex;
    align-items: center;
    flex: 1;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 6px;
  }

  .search-icon {
    font-size: 13px;
    opacity: 0.5;
  }

  .search-input {
    flex: 1;
    border: none;
    background: transparent;
    outline: none;
  }

  .search-input::placeholder {
    color: var(--wb-sidebar-foreground);
    opacity: 0.4;
  }

  .search-spinner {
    font-size: 12px;
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .close-btn {
    border: none;
    background: transparent;
    color: var(--wb-sidebar-foreground);
    font-size: 15px;
    cursor: pointer;
    opacity: 0.5;
    padding: 4px 8px;
    border-radius: 4px;
  }
  .close-btn:hover {
    opacity: 1;
    background: var(--wb-list-hover-background);
  }

  .search-results {
    flex: 1;
    overflow-y: auto;
    padding: 4px;
  }

  .search-hint {
    text-align: center;
    padding: 32px 16px;
    font-size: 12px;
    opacity: 0.5;
  }

  .no-results {
    text-align: center;
    padding: 32px 16px;
    font-size: 12px;
    opacity: 0.6;
  }

  .result-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 8px 12px;
    border: none;
    background: transparent;
    text-align: left;
    cursor: pointer;
    border-radius: 6px;
    transition: background 0.1s;
  }

  .result-item:hover,
  .result-item.selected {
    background: var(--wb-list-hover-background);
  }

  .result-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .result-path {
    font-size: 12px;
    font-weight: 500;
  }

  .result-line {
    font-size: 10px;
    opacity: 0.6;
    flex-shrink: 0;
  }

  .result-snippet {
    font-size: 11px;
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .result-snippet-empty {
    opacity: 0.4;
    font-style: italic;
  }

  :global(.search-highlight),
  :global(.result-snippet mark) {
    background: var(--wb-doc-selection, rgba(234, 179, 8, 0.35));
    color: var(--wb-editor-foreground, inherit);
    border-radius: 2px;
    padding: 0 1px;
  }

  .results-footer {
    text-align: center;
    padding: 8px;
    font-size: 11px;
    opacity: 0.5;
  }
</style>
